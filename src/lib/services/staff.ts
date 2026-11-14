import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { GRANTABLE_PERMISSIONS } from "@/lib/auth/permissions";
import { normalizePhone } from "@/lib/phone";
import { localTestMode } from "@/lib/testMode";

/**
 * Staff and positions (PO 14.11.2026, migration 018). Only an Owner may call these: the database functions check
 * the caller themselves and refuse everyone else, whatever the application does.
 */
export interface Position { id: string; code: "OWNER" | "MANAGER" | null; name: string; isOwner: boolean; permissions: string[]; staff: number }
export interface StaffMember { userId: string; name: string; phone: string; positionId: string; positionName: string; isOwner: boolean; since: Date; isSelf: boolean }

/** 019: someone who left — kept for the record; `activeNow` = taken back since. */
export interface ArchivedStaff { id: string; userId: string; name: string; phone: string; positionId: string | null; positionName: string; hiredAt: Date | null; removedAt: Date; removedBy: string | null; activeNow: boolean }

export class StaffError extends Error {
  constructor(public code: "forbidden" | "not_found" | "in_use" | "test_mix" | "customer" | "last_owner" | "name_taken", message: string) { super(message); }
}
const PG_TO_ERROR: Record<string, [StaffError["code"], string]> = {
  "42501": ["forbidden", "Bu amalni faqat Owner bajara oladi"],
  P0002: ["not_found", "Topilmadi yoki o‘zgartirib bo‘lmaydi"],
  P0003: ["in_use", "Bu lavozimda xodimlar bor. Avval ularni boshqa lavozimga o‘tkazing."],
  P0004: ["test_mix", "Sinov va haqiqiy akkauntlarni aralashtirib bo‘lmaydi"],
  P0005: ["customer", "Bu raqam mijozga tegishli — xodim qilib bo‘lmaydi. Boshqa raqam kiriting."],
  P0006: ["last_owner", "Oxirgi Owner’ni o‘chirib yoki boshqa lavozimga o‘tkazib bo‘lmaydi"],
  "23505": ["name_taken", "Bunday nomli lavozim bor"],
};
async function run<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    const m = PG_TO_ERROR[(e as { code?: string }).code ?? ""];
    if (m) throw new StaffError(m[0], m[1]);
    throw e;
  }
}

export async function getStaffAdmin(ctx: Ctx): Promise<{ positions: Position[]; staff: StaffMember[]; archive: ArchivedStaff[] }> {
  if (ctx.zone !== "internal") throw new StaffError("forbidden", "Faqat PRINTORA xodimi");
  return withContext(ctx, async (db) => {
    if (!(await db.query("select app_is_owner() as ok")).rows[0].ok) throw new StaffError("forbidden", "Bu bo‘lim faqat Owner uchun");
    const p = await db.query(
      `select p.id, p.code, p.name, p.is_owner, p.permissions, (select count(*) from internal_roles r where r.position_id = p.id)::int as staff
         from staff_positions p order by p.is_owner desc, p.code nulls last, p.created_at, p.name`);
    const s = await db.query(
      `select u.id, u.full_name, u.phone, r.position_id, p.name as position_name, p.is_owner, r.granted_at
         from internal_roles r join users u on u.id = r.user_id join staff_positions p on p.id = r.position_id
        order by p.is_owner desc, u.full_name`);
    const a = await db.query(
      `select a.id, a.user_id, u.full_name, u.phone, a.position_id, a.position_name, a.hired_at, a.removed_at, rb.full_name as removed_by,
              exists (select 1 from internal_roles r where r.user_id = a.user_id) as active_now
         from staff_archive a join users u on u.id = a.user_id left join users rb on rb.id = a.removed_by
        order by a.removed_at desc limit 200`);
    return {
      archive: a.rows.map((r) => ({ id: String(r.id), userId: r.user_id, name: r.full_name, phone: r.phone, positionId: r.position_id ?? null, positionName: r.position_name,
        hiredAt: r.hired_at ?? null, removedAt: r.removed_at, removedBy: r.removed_by ?? null, activeNow: r.active_now })),
      positions: p.rows.map((r) => ({ id: r.id, code: r.code ?? null, name: r.name, isOwner: r.is_owner, permissions: r.permissions as string[], staff: r.staff })),
      staff: s.rows.map((r) => ({ userId: r.id, name: r.full_name, phone: r.phone, positionId: r.position_id, positionName: r.position_name, isOwner: r.is_owner, since: r.granted_at, isSelf: r.id === ctx.userId })),
    };
  });
}

const phone = z.string().transform((s, c) => {
  const p = normalizePhone(s);
  if (!p) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Telefon raqami noto‘g‘ri (masalan: 90 123 45 67)" }); return z.NEVER; }
  return p;
});
const permissions = z.array(z.enum(GRANTABLE_PERMISSIONS)).max(GRANTABLE_PERMISSIONS.length).transform((a) => [...new Set(a)]);

export const staffAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("savePosition"), id: z.string().uuid().nullable().optional(), name: z.string().trim().min(2, "Kamida 2 belgi").max(60), permissions }),
  z.object({ action: z.literal("deletePosition"), id: z.string().uuid() }),
  z.object({ action: z.literal("addStaff"), name: z.string().trim().min(2, "Kamida 2 belgi").max(120), phone, positionId: z.string().uuid("Lavozimni tanlang") }),
  z.object({ action: z.literal("moveStaff"), userId: z.string().uuid(), positionId: z.string().uuid() }),
  z.object({ action: z.literal("removeStaff"), userId: z.string().uuid() }),
  z.object({ action: z.literal("restoreStaff"), userId: z.string().uuid(), positionId: z.string().uuid("Lavozimni tanlang") }),
]);
export type StaffAction = z.infer<typeof staffAction>;

export async function applyStaffAction(ctx: Ctx, a: StaffAction): Promise<void> {
  if (ctx.zone !== "internal") throw new StaffError("forbidden", "Faqat PRINTORA xodimi");
  // is_test of a new staff account is decided by the server only (PO 2026-11-09)
  const isTest = localTestMode();
  await run(() => withContext(ctx, async (db) => {
    switch (a.action) {
      case "savePosition": await db.query("select staff_position_save($1, $2, $3)", [a.id ?? null, a.name, a.permissions]); break;
      case "deletePosition": await db.query("select staff_position_delete($1)", [a.id]); break;
      case "addStaff": await db.query("select staff_set($1, $2, $3, $4)", [a.phone, a.name, a.positionId, isTest]); break;
      case "moveStaff": {
        const u = await db.query("select phone, full_name, is_test from users u where u.id = $1 and exists (select 1 from internal_roles r where r.user_id = u.id)", [a.userId]);
        if (!u.rowCount) throw new StaffError("not_found", "Xodim topilmadi");
        await db.query("select staff_set($1, $2, $3, $4)", [u.rows[0].phone, u.rows[0].full_name, a.positionId, u.rows[0].is_test]);
        break;
      }
      case "removeStaff": await db.query("select staff_remove($1)", [a.userId]); break;
      case "restoreStaff": {
        // only someone from the archive who is not staff now; staff_set checks the rest (customer phone, test/real)
        const u = await db.query(
          `select u.phone, u.full_name, u.is_test from users u
            where u.id = $1 and exists (select 1 from staff_archive a where a.user_id = u.id)
              and not exists (select 1 from internal_roles r where r.user_id = u.id)`, [a.userId]);
        if (!u.rowCount) throw new StaffError("not_found", "Arxivda topilmadi yoki allaqachon ishlayapti");
        await db.query("select staff_set($1, $2, $3, $4)", [u.rows[0].phone, u.rows[0].full_name, a.positionId, u.rows[0].is_test]);
        break;
      }
    }
  }));
}
