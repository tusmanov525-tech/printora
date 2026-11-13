/**
 * Next.js calls register() once when the server starts (dev and `next start`).
 * PO decision 2026-11-09: if local test mode is switched on in production, refuse to start.
 * PO 13.11.2026: the public DEMO site mode is allowed only on the marked demo database (src/lib/publicDemo.ts).
 * The checks use the database driver, so they are compiled for the Node.js runtime only (this exact
 * NEXT_RUNTIME test lets the bundler drop them from the edge build).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertSafeStartup } = await import("@/lib/testMode");
    assertSafeStartup();
    const { verifyPublicDemoDatabase } = await import("@/lib/publicDemo");
    await verifyPublicDemoDatabase();
  }
}
