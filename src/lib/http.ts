import { NextResponse, type NextRequest } from "next/server";
import { loadSession, SESSION_COOKIE, type Session } from "@/lib/auth/session";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import { ZodError, type ZodTypeAny, type infer as zInfer } from "zod";

/** Uniform error envelope for /api/v1. */
export function apiError(status: number, code: string, message: string, details?: unknown) {
  return NextResponse.json({ error: { code, message, details } }, { status });
}

/**
 * CSRF defence for cookie-authenticated mutations (K-06):
 * 1) Sec-Fetch-Site, when the browser sends it, must be "same-origin";
 * 2) Origin must be present and match Host.
 * Together with SameSite=Lax, httpOnly cookies. Trusted proxy / host config is a deployment item.
 */
export function sameOrigin(req: NextRequest): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export const MAX_JSON_BYTES = 256 * 1024;
export async function readJson<S extends ZodTypeAny>(req: NextRequest, schema: S): Promise<{ data: zInfer<S> } | { error: NextResponse }> {
  let body: unknown;
  try {
    // review 27.11.2026: no form sends more than a few KB; a huge body is refused before validation
    // (zod 3 advisory GHSA-mrhx-c7xc-m3w5: oversized arrays could exhaust memory while being checked)
    const text = await req.text();
    if (text.length > MAX_JSON_BYTES) return { error: apiError(413, "too_large", "So‘rov juda katta") };
    body = JSON.parse(text);
  } catch {
    return { error: apiError(400, "bad_json", "So‘rov formati noto‘g‘ri") };
  }
  try {
    return { data: schema.parse(body) };
  } catch (e) {
    if (e instanceof ZodError) {
      return { error: apiError(422, "validation", "Maydonlar noto‘g‘ri to‘ldirilgan", e.flatten().fieldErrors) };
    }
    throw e;
  }
}

/** API guard for internal endpoints: session + permission + same-origin. */
/** `perm` may be a list: any one of them is enough. `null`: any PRINTORA staff member. */
export async function internalApi(req: NextRequest, perm: Permission | Permission[] | null): Promise<{ session: Session } | { error: NextResponse }> {
  if (!sameOrigin(req)) return { error: apiError(403, "bad_origin", "Ruxsat etilmagan manba") };
  const session = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return { error: apiError(401, "unauthenticated", "Tizimga kiring") };
  const allowed = perm === null ? !!session.internalRole : (Array.isArray(perm) ? perm : [perm]).some((p) => hasPermission(session, p));
  if (!allowed) return { error: apiError(403, "forbidden", "Bu amal uchun ruxsat yo‘q") };
  return { session };
}

/**
 * Request source for OTP / signup rate limits (K-04). Behind ONE trusted reverse proxy set TRUST_PROXY=1;
 * otherwise all requests share "direct" (and so share one limit — never run the real site like that).
 * Review 5 (05.12.2026): the LAST X-Forwarded-For address is used — the one our own proxy added. A visitor can
 * put any addresses in front of it (nginx with $proxy_add_x_forwarded_for appends), so the first one is not trusted.
 */
export function requestSource(req: NextRequest): string {
  if (process.env.TRUST_PROXY === "1") {
    const ip = req.headers.get("x-forwarded-for")?.split(",").map((x) => x.trim()).filter(Boolean).pop();
    if (ip) return "ip:" + ip.slice(0, 64);
  }
  return "direct";
}

/** API guard for workspace endpoints: session + active organisation + same-origin. */
export async function workspaceApi(req: NextRequest): Promise<{ session: Session & { activeOrgId: string } } | { error: NextResponse }> {
  if (!sameOrigin(req)) return { error: apiError(403, "bad_origin", "Ruxsat etilmagan manba") };
  const session = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return { error: apiError(401, "unauthenticated", "Tizimga kiring") };
  if (!session.activeOrgId) return { error: apiError(403, "no_org", "Tashkilot tanlanmagan") };
  return { session: session as Session & { activeOrgId: string } };
}
