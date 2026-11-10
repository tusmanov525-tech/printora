import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loadSession, SESSION_COOKIE, type Session } from "@/lib/auth/session";
import { hasPermission, type Permission } from "@/lib/auth/permissions";

export async function currentSession(): Promise<Session | null> {
  const jar = await cookies();
  return loadSession(jar.get(SESSION_COOKIE)?.value);
}

/** Page guard for /internal (PRINTORA staff only). */
export async function requireInternal(perm?: Permission): Promise<Session> {
  const s = await currentSession();
  if (!s) redirect("/login");
  if (!s.internalRole) redirect("/workspace/catalog");
  if (perm && !hasPermission(s.internalRole, perm)) redirect("/internal/books?denied=1");
  return s;
}

/** Page guard for /workspace (customer organisation members). */
export async function requireWorkspace(): Promise<Session & { activeOrgId: string }> {
  const s = await currentSession();
  if (!s) redirect("/login");
  if (!s.activeOrgId) redirect(s.internalRole ? "/internal/books" : "/login?no_access=1");
  return s as Session & { activeOrgId: string };
}
