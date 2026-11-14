import { createHash, randomBytes } from "node:crypto";
import { withContext } from "@/lib/db";
import { permissionsOf, staffHome, type InternalRole, type Permission } from "@/lib/auth/permissions";

export const SESSION_COOKIE = "printora_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // PROPOSED DEFAULT

export interface Membership { orgId: string; orgName: string; role: "OWNER" | "ADMIN" }
export interface Session {
  sessionId: string;
  userId: string;
  fullName: string;
  phone: string;
  internalRole: InternalRole | null;
  /** 018: the staff member's position and what it may do (empty for customers) */
  positionName: string | null;
  isOwner: boolean;
  permissions: Permission[];
  memberships: Membership[];
  activeOrgId: string | null;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await withContext({ zone: "auth", userId }, (db) =>
    db.query("insert into sessions(token_hash, user_id, expires_at) values ($1,$2,$3)", [sha256(token), userId, expiresAt]),
  );
  return { token, expiresAt };
}

export async function revokeSession(token: string) {
  await withContext({ zone: "auth" }, (db) =>
    db.query("update sessions set revoked_at = now() where token_hash = $1 and revoked_at is null", [sha256(token)]),
  );
}

export async function loadSession(token: string | undefined | null): Promise<Session | null> {
  if (!token || token.length > 200) return null;
  // Step 1: token -> user id (sessions table is server-only, no tenant data).
  const sess = await withContext({ zone: "auth" }, async (db) => {
    const r = await db.query(
      "select id, user_id, active_org_id from sessions where token_hash = $1 and revoked_at is null and expires_at > now()",
      [sha256(token)],
    );
    return r.rows[0] ?? null;
  });
  if (!sess) return null;
  // Step 2: read only this user's row and role (K-01: auth context sees one user, not all).
  const base = await withContext({ zone: "auth", userId: sess.user_id }, async (db) => {
    const r = await db.query(
      `select u.id as user_id, u.full_name, u.phone, ir.role, sp.name as position_name, sp.is_owner, sp.permissions
         from users u left join internal_roles ir on ir.user_id = u.id left join staff_positions sp on sp.id = ir.position_id
        where u.id = $1 and u.status = 'ACTIVE'`,
      [sess.user_id],
    );
    return r.rows[0] ? { ...r.rows[0], id: sess.id, active_org_id: sess.active_org_id } : null;
  });
  if (!base) return null;
  const memberships = await withContext({ zone: "auth", userId: base.user_id }, async (db) => {
    const r = await db.query(
      `select m.org_id, o.name, m.role from memberships m
         join organizations o on o.id = m.org_id and o.status = 'ACTIVE'
        where m.user_id = $1 order by o.name`,
      [base.user_id],
    );
    return r.rows.map((x) => ({ orgId: x.org_id, orgName: x.name, role: x.role })) as Membership[];
  });
  const active = memberships.find((m) => m.orgId === base.active_org_id) ?? memberships[0] ?? null;
  return {
    sessionId: base.id,
    userId: base.user_id,
    fullName: base.full_name,
    phone: base.phone,
    internalRole: (base.role as InternalRole) ?? null,
    positionName: (base.position_name as string) ?? null,
    isOwner: base.is_owner === true,
    permissions: base.role ? permissionsOf({ isOwner: base.is_owner === true, permissions: (base.permissions as string[]) ?? [] }) : [],
    memberships,
    activeOrgId: active?.orgId ?? null,
  };
}

/** Where a user lands after login. */
export function homeFor(s: Session): string {
  if (s.internalRole) return staffHome(s);
  if (s.activeOrgId) return "/workspace";
  return "/login?no_access=1";
}
