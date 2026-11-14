import { Pool, type PoolClient } from "pg";

/**
 * The only way to talk to the database (SEC-04).
 * Every call runs in one transaction; tenant context is set with set_config(..., true),
 * i.e. transaction-local, so nothing leaks to the next user of a pooled connection (SEC-05).
 * Connects as printora_app: not superuser, not owner, no BYPASSRLS (SEC-01).
 */
/** "cron": the daily scheduler job (no user session) — only the telegram_cron_* functions answer in this zone (017). */
export type Zone = "auth" | "workspace" | "internal" | "cron";
export interface Ctx {
  zone: Zone;
  userId?: string | null;
  orgId?: string | null;
  /** Only for zone "auth": the phone number being authenticated (limits user lookups, K-01). */
  authPhone?: string | null;
}

const g = globalThis as unknown as { __printoraPool?: Pool };

function pool(): Pool {
  if (!g.__printoraPool) {
    g.__printoraPool = new Pool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT ?? 5432),
      database: process.env.DB_NAME,
      user: "printora_app",
      password: process.env.DB_APP_PASSWORD,
      max: 10,
      // hosted demo database (Neon, PO 13.11.2026): TLS with certificate check; local PostgreSQL: none
      ssl: process.env.DB_SSL === "1" ? { rejectUnauthorized: true } : undefined,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
    });
  }
  return g.__printoraPool;
}

export async function withContext<T>(ctx: Ctx, fn: (db: PoolClient) => Promise<T>): Promise<T> {
  if (ctx.zone === "workspace" && !ctx.orgId) throw new Error("workspace context requires orgId");
  const client = await pool().connect();
  try {
    await client.query("begin");
    await client.query(
      "select set_config('app.zone', $1, true), set_config('app.user_id', $2, true), set_config('app.org_id', $3, true), set_config('app.auth_phone', $4, true)",
      [ctx.zone, ctx.userId ?? "", ctx.orgId ?? "", ctx.zone === "auth" ? ctx.authPhone ?? "" : ""],
    );
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (g.__printoraPool) {
    await g.__printoraPool.end();
    g.__printoraPool = undefined;
  }
}
