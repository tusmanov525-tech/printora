/**
 * Public DEMO site (PO 13.11.2026): PRINTORA_PUBLIC_DEMO=1 switches demo behaviour on ONLY on a database
 * marked PRINTORA_DEMO_DATABASE; anywhere else the server refuses to start and nothing is opened.
 */
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { closePool } from "@/lib/db";
import { publicDemoActive, publicDemoRequested, verifyPublicDemoDatabase } from "@/lib/publicDemo";
import { localTestMode } from "@/lib/testMode";
import { devEchoEnabled } from "@/lib/auth/otp";
import { unverifiedDeliveryAllowed } from "@/lib/services/orders";

afterEach(() => { vi.unstubAllEnvs(); (globalThis as { __printoraPublicDemo?: boolean }).__printoraPublicDemo = false; });
afterAll(async () => { await closePool(); });

describe("public DEMO site mode", () => {
  it("is off unless requested", async () => {
    await verifyPublicDemoDatabase({});
    expect(publicDemoRequested({})).toBe(false);
    expect(publicDemoActive()).toBe(false);
  });

  it("refuses to start on a database that is not the marked demo database (here: the test database)", async () => {
    await expect(verifyPublicDemoDatabase({ PRINTORA_PUBLIC_DEMO: "1" })).rejects.toThrow(/refusing to start/);
    expect(publicDemoActive()).toBe(false);
  });

  it("in production nothing demo-like is on while the mode is not active", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_OTP_ECHO", "1");
    vi.stubEnv("ALLOW_UNVERIFIED_DELIVERY", "1");
    expect(localTestMode({ NODE_ENV: "production", PRINTORA_LOCAL_TEST_MODE: "1" })).toBe(false);
    expect(devEchoEnabled()).toBe(false);
    expect(unverifiedDeliveryAllowed()).toBe(false);
  });

  it("once the start-up check has passed, demo behaviour is on (test data, code on screen, delivery without evidence)", () => {
    vi.stubEnv("NODE_ENV", "production");
    (globalThis as { __printoraPublicDemo?: boolean }).__printoraPublicDemo = true;
    expect(localTestMode({ NODE_ENV: "production" })).toBe(true);
    expect(devEchoEnabled()).toBe(true);
    expect(unverifiedDeliveryAllowed()).toBe(true);
  });
});
