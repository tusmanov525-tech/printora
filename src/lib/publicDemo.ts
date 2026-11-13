import { withContext } from "@/lib/db";
export { publicDemoActive } from "@/lib/testMode";

/**
 * Public DEMO site (PO 13.11.2026: "Vercel'ga chiqar"). A hosted copy that anyone with the link can try,
 * with DEMO data only — never real customers.
 *
 * Switched on by PRINTORA_PUBLIC_DEMO=1, but it becomes active ONLY after the server has checked at start-up
 * that it is connected to a database marked PRINTORA_DEMO_DATABASE (the comment is set only by
 * scripts/neon-setup.mjs on the dedicated demo database). A real database never carries that marker, so on a
 * real database the flag makes the server refuse to start instead of opening anything.
 *
 * While active it behaves like local test mode: new organisations/books are test data, the login code is
 * shown on screen (no SMS), and "Delivered" is allowed without D-55 evidence.
 */
export const DEMO_DB_MARKER = "PRINTORA_DEMO_DATABASE";
type Env = Record<string, string | undefined>;
const g = globalThis as unknown as { __printoraPublicDemo?: boolean };

export function publicDemoRequested(env: Env = process.env): boolean {
  return env.PRINTORA_PUBLIC_DEMO === "1";
}

/** Start-up check (src/instrumentation.ts). Throws — so the server refuses to start — if the database is not the demo one. */
export async function verifyPublicDemoDatabase(env: Env = process.env): Promise<void> {
  g.__printoraPublicDemo = false;
  if (!publicDemoRequested(env)) return;
  // A hosted database that scales to zero may drop the first connection while it wakes up: retry the
  // connection a few times. A wrong marker is never retried — it refuses at once.
  let marker: string | null = null;
  for (let attempt = 1; ; attempt++) {
    try {
      marker = await withContext({ zone: "auth" }, async (db) =>
        (await db.query("select shobj_description(oid, 'pg_database') as c from pg_database where datname = current_database()")).rows[0]?.c ?? null);
      break;
    } catch (e) {
      if (attempt >= 6) throw e;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  if (marker !== DEMO_DB_MARKER) {
    throw new Error(`PRINTORA: refusing to start — PRINTORA_PUBLIC_DEMO=1 but the database is not marked ${DEMO_DB_MARKER}`);
  }
  g.__printoraPublicDemo = true;
}
