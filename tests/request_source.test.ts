/** Review 5 (05.12.2026): who a request comes from, for the rate limits. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { requestSource } from "@/lib/http";

const req = (xff?: string) => new NextRequest("https://printora.uz/api/v1/auth/signup", { method: "POST", headers: xff ? { "x-forwarded-for": xff } : {} });
afterEach(() => { vi.unstubAllEnvs(); });

describe("request source", () => {
  it("without a trusted proxy everything is one source", () => {
    vi.stubEnv("TRUST_PROXY", "0");
    expect(requestSource(req("1.2.3.4"))).toBe("direct");
  });
  it("behind the proxy: the address our proxy added (the last one), not what the visitor wrote in front", () => {
    vi.stubEnv("TRUST_PROXY", "1");
    expect(requestSource(req("1.2.3.4"))).toBe("ip:1.2.3.4");
    expect(requestSource(req("9.9.9.9, 1.2.3.4"))).toBe("ip:1.2.3.4");
    expect(requestSource(req("9.9.9.9,  1.2.3.4 , "))).toBe("ip:1.2.3.4");
    expect(requestSource(req())).toBe("direct");
  });
});
