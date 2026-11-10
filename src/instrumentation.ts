/**
 * Next.js calls register() once when the server starts (dev and `next start`).
 * PO decision 2026-11-09: if local test mode is switched on in production, refuse to start.
 */
export async function register() {
  const { assertSafeStartup } = await import("@/lib/testMode");
  assertSafeStartup();
}
