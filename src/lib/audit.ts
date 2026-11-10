import type { PoolClient } from "pg";
import type { Zone } from "@/lib/db";

export interface AuditEntry {
  zone: Zone;
  actorUserId?: string | null;
  orgId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

/** Append-only audit (D-15). The runtime role has no UPDATE/DELETE on audit_log. */
export async function audit(db: PoolClient, e: AuditEntry) {
  await db.query(
    "insert into audit_log(actor_user_id, org_id, zone, action, entity, entity_id, details) values ($1,$2,$3,$4,$5,$6,$7)",
    [e.actorUserId ?? null, e.orgId ?? null, e.zone, e.action, e.entity, e.entityId ?? null, JSON.stringify(e.details ?? {})],
  );
}
