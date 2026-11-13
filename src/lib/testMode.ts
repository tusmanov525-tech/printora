/**
 * Local test mode (PO decision 2026-11-09). Controlled ONLY on the server by the environment —
 * never by a form field or API input.
 *
 * - PRINTORA_LOCAL_TEST_MODE=1 and NODE_ENV is not "production": organisations, their new owner
 *   accounts and books created through the interface are stored as TEST data (is_test = true).
 * - Otherwise (normal local mode, production): is_test = false.
 * - In production the setting is refused outright: the server does not start (see src/instrumentation.ts),
 *   and even if it did, localTestMode() still returns false.
 */
type Env = Record<string, string | undefined>;

export function localTestMode(env: Env = process.env): boolean {
  return (env.PRINTORA_LOCAL_TEST_MODE === "1" && env.NODE_ENV !== "production") || publicDemoActive();
}

/**
 * Public DEMO site (PO 13.11.2026), see src/lib/publicDemo.ts: true only after the start-up check confirmed
 * this server is connected to the marked demo database. Read from a process-wide flag set by that check.
 */
export function publicDemoActive(): boolean {
  return (globalThis as unknown as { __printoraPublicDemo?: boolean }).__printoraPublicDemo === true;
}

/** Settings that must never be active in production. Any value other than empty or "0" counts as set. */
export function startupProblems(env: Env = process.env): string[] {
  if (env.NODE_ENV !== "production") return [];
  const v = env.PRINTORA_LOCAL_TEST_MODE;
  return v !== undefined && v !== "" && v !== "0"
    ? ["PRINTORA_LOCAL_TEST_MODE is set in production — local test mode is not allowed there"]
    : [];
}

/** Called once when the server starts (src/instrumentation.ts). Throws, so the server refuses to start. */
export function assertSafeStartup(env: Env = process.env): void {
  const problems = startupProblems(env);
  if (problems.length) throw new Error("PRINTORA: refusing to start — " + problems.join("; "));
}
