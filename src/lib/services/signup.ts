import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { normalizePhone } from "@/lib/phone";
import { ORDER_PREFIX_RE } from "@/lib/orderNumber";
import { registerCustomer } from "@/lib/services/customers";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";

/**
 * PO 29.11.2026 (040): a new customer signs up on the site — «B variant»: the request waits for PRINTORA's approval
 * («Mijozlar» → «Arizalar»); approving creates the organisation and its account exactly as «Yangi mijoz» does.
 */
const ORG_TYPES = ["CENTER", "SCHOOL", "TUTOR"] as const;
export const signupInput = z.object({
  phone: z.string().max(30).transform((s, c) => { const p = normalizePhone(s); if (!p) { c.addIssue({ code: "custom", message: "Telefon raqami noto‘g‘ri" }); return z.NEVER; } return p; }),
  fullName: z.string().trim().min(2, "Ism-familiyani yozing").max(120),
  orgName: z.string().trim().min(2, "Tashkilot nomini yozing").max(200),
  orgType: z.enum(ORG_TYPES, { errorMap: () => ({ message: "Turini tanlang" }) }),
  address: z.string().trim().max(300).optional().transform((s) => s || null),
  note: z.string().trim().max(500).optional().transform((s) => s || null),
});
export type SignupResult = "ok" | "exists" | "pending" | "rate_limited";

export async function submitSignup(input: z.infer<typeof signupInput>, source: string): Promise<SignupResult> {
  const r = await withContext({ zone: "auth" }, async (db) => (await db.query(
    "select signup_submit($1, $2, $3, $4, $5, $6, $7, $8) as r",
    [input.phone, input.fullName, input.orgName, input.orgType, input.address, input.note, source, localTestMode()])).rows[0].r as SignupResult);
  if (r === "ok" && telegramConfigured()) {
    // best effort: the staff who register customers hear about it
    try {
      const chats = await withContext({ zone: "auth" }, async (db) => (await db.query("select signup_staff_chats() as c")).rows.map((x) => String(x.c)));
      const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
      const text = t("signup.tgStaff", { org: input.orgName, type: t(`admin.customers.types.${input.orgType}`), name: input.fullName, phone: input.phone, url: `${base}/internal/customers` });
      await Promise.all(chats.map((c) => sendMessage(c, text)));
    } catch (e) { console.warn("signup notify failed:", (e as Error).message); }
  }
  return r;
}

export interface SignupRequest {
  id: string; phone: string; fullName: string; orgName: string; orgType: (typeof ORG_TYPES)[number]; address: string | null; note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string; decidedBy: string | null; decidedAt: string | null; rejectReason: string | null; orgId: string | null;
}
export async function listSignupRequests(ctx: Ctx): Promise<SignupRequest[]> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => (await db.query(
    `select r.*, u.full_name as decided_name from signup_requests r left join users u on u.id = r.decided_by
      where r.is_test = $1 and (r.status = 'PENDING' or r.decided_at > now() - interval '30 days')
      order by r.status <> 'PENDING', r.created_at desc limit 200`, [localTestMode()])).rows.map((r) => ({
    id: r.id, phone: r.phone, fullName: r.full_name, orgName: r.org_name, orgType: r.org_type, address: r.address ?? null, note: r.note ?? null,
    status: r.status, createdAt: new Date(r.created_at).toISOString(), decidedBy: r.decided_name ?? null,
    decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null, rejectReason: r.reject_reason ?? null, orgId: r.org_id ?? null })));
}

export const signupDecision = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), id: z.string().uuid(),
    orderPrefix: z.string().trim().transform((s) => s.toUpperCase()).pipe(z.string().regex(ORDER_PREFIX_RE, "2–4 ta lotin harfi (A–Z), masalan: TMA")),
    orgName: z.string().trim().min(2).max(200), fullName: z.string().trim().min(2).max(120), orgType: z.enum(ORG_TYPES),
    address: z.string().trim().max(300).optional().transform((s) => s || null) }),
  z.object({ action: z.literal("reject"), id: z.string().uuid(), reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
]);
export class SignupError extends Error { constructor(public code: "not_found" | "decided", message: string) { super(message); } }

export async function decideSignup(ctx: Ctx, a: z.infer<typeof signupDecision>): Promise<{ orgId?: string }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  const req = await withContext(ctx, async (db) => (await db.query("select * from signup_requests where id = $1 and is_test = $2", [a.id, localTestMode()])).rows[0]);
  if (!req) throw new SignupError("not_found", "Ariza topilmadi");
  if (req.status !== "PENDING") throw new SignupError("decided", "Bu ariza allaqachon ko‘rib chiqilgan");
  if (a.action === "reject") {
    await withContext(ctx, async (db) => {
      const r = await db.query("update signup_requests set status = 'REJECTED', decided_by = $2, decided_at = now(), reject_reason = $3 where id = $1 and status = 'PENDING'", [a.id, ctx.userId, a.reason]);
      if (!r.rowCount) throw new SignupError("decided", "Bu ariza allaqachon ko‘rib chiqilgan");
      await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "signup.reject", entity: "signup_requests", entityId: a.id, details: { reason: a.reason } });
    });
    return {};
  }
  // the same as «Yangi mijoz» (prefix unique, phone not staff, test/real never mixed) — then the request is closed
  const orgId = await registerCustomer(ctx, { orgName: a.orgName, ownerName: a.fullName, ownerPhone: req.phone, address: a.address, orderPrefix: a.orderPrefix }, a.orgType);
  await withContext(ctx, async (db) => {
    await db.query("update signup_requests set status = 'APPROVED', decided_by = $2, decided_at = now(), org_id = $3 where id = $1 and status = 'PENDING'", [a.id, ctx.userId, orgId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId, action: "signup.approve", entity: "signup_requests", entityId: a.id, details: { org_id: orgId, order_prefix: a.orderPrefix } });
  });
  return { orgId };
}
