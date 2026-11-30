import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { todayYmd } from "@/lib/services/finance";

/**
 * 055 (PO 30.11.2026): staff attendance — «Ishga keldim» / «Ketdim» (bot or «Mening ishlarim»); today and the month on
 * «Davomat»; the manager corrects a forgotten tap with a reason. Times are Tashkent time.
 */
export class AttendanceError extends Error { constructor(public code: "not_found" | "invalid", message: string) { super(message); } }
export interface AttSettings { workStart: string; graceMinutes: number }
export interface DayRow { userId: string; name: string; position: string | null; checkIn: string | null; checkOut: string | null; late: boolean; corrected: boolean; note: string | null; hours: number | null }
export interface MonthRow { userId: string; name: string; days: number; hours: number; late: number; open: number }

const hhmm = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false }).format(d) : null);
const hoursOf = (a: Date | null, b: Date | null) => (a && b ? Math.round(((+b - +a) / 3_600_000) * 10) / 10 : null);

export async function getAttSettings(ctx: Ctx): Promise<AttSettings> {
  return withContext(ctx, async (db) => {
    const r = (await db.query("select to_char(work_start, 'HH24:MI') as s, grace_minutes from attendance_settings where id = 1")).rows[0];
    return { workStart: r?.s ?? "09:00", graceMinutes: Number(r?.grace_minutes ?? 10) };
  });
}
const lateOf = (checkIn: Date | null, s: AttSettings) => {
  if (!checkIn) return false;
  const [h, m] = s.workStart.split(":").map(Number);
  const t = hhmm(checkIn)!.split(":").map(Number);
  return t[0] * 60 + t[1] > h * 60 + m + s.graceMinutes;
};

/** the staff member's own tap in the app */
export async function tap(ctx: Ctx, action: "IN" | "OUT"): Promise<{ result: "in" | "already_in" | "out" | "not_in"; time: string | null }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new AttendanceError("not_found", "Faqat PRINTORA xodimi");
  const d = todayYmd();
  return withContext(ctx, async (db) => {
    const r = (await db.query("select id, check_in from attendance where user_id = $1 and work_date = $2::date for update", [ctx.userId, d])).rows[0];
    if (action === "IN") {
      if (r?.check_in) return { result: "already_in" as const, time: hhmm(r.check_in) };
      await db.query(`insert into attendance(user_id, work_date, check_in, source_in, is_test) values ($1, $2::date, now(), 'APP', $3)
        on conflict (user_id, work_date) do update set check_in = now(), source_in = 'APP'`, [ctx.userId, d, localTestMode()]);
      return { result: "in" as const, time: hhmm(new Date()) };
    }
    if (!r?.check_in) return { result: "not_in" as const, time: null };
    await db.query("update attendance set check_out = now(), source_out = 'APP' where id = $1", [r.id]);
    return { result: "out" as const, time: hhmm(new Date()) };
  });
}

export async function myAttendance(ctx: Ctx): Promise<{ today: { checkIn: string | null; checkOut: string | null }; month: { days: number; hours: number; late: number } }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new AttendanceError("not_found", "Faqat PRINTORA xodimi");
  const d = todayYmd();
  const s = await getAttSettings(ctx);
  return withContext(ctx, async (db) => {
    const rows = (await db.query("select work_date::text as d, check_in, check_out from attendance where user_id = $1 and work_date between date_trunc('month', $2::date)::date and $2::date",
      [ctx.userId, d])).rows;
    const today = rows.find((r) => r.d === d);
    return {
      today: { checkIn: hhmm(today?.check_in ?? null), checkOut: hhmm(today?.check_out ?? null) },
      month: { days: rows.filter((r) => r.check_in).length, hours: Math.round(rows.reduce((a, r) => a + (hoursOf(r.check_in, r.check_out) ?? 0), 0) * 10) / 10,
        late: rows.filter((r) => lateOf(r.check_in, s)).length },
    };
  });
}

/** «Davomat → Bugun»: every active staff member with their day */
export async function dayBoard(ctx: Ctx, date: string): Promise<{ settings: AttSettings; rows: DayRow[] }> {
  if (ctx.zone !== "internal") throw new AttendanceError("not_found", "Faqat PRINTORA xodimi");
  const settings = await getAttSettings(ctx);
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select u.id, u.full_name, p.name as position, a.check_in, a.check_out, a.corrected_by, a.correct_note
       from users u join internal_roles r on r.user_id = u.id left join staff_positions p on p.id = r.position_id
       left join attendance a on a.user_id = u.id and a.work_date = $2::date
      where u.status = 'ACTIVE' and u.is_test = $1 order by a.check_in nulls last, u.full_name`, [localTestMode(), date])).rows);
  return { settings, rows: rows.map((r) => ({ userId: r.id, name: r.full_name, position: r.position ?? null, checkIn: hhmm(r.check_in), checkOut: hhmm(r.check_out),
    late: lateOf(r.check_in, settings), corrected: !!r.corrected_by, note: r.correct_note ?? null, hours: hoursOf(r.check_in, r.check_out) })) };
}

/** «Davomat → Oy»: days, hours, late arrivals per staff member */
export async function monthSheet(ctx: Ctx, month: string): Promise<MonthRow[]> {
  if (ctx.zone !== "internal") throw new AttendanceError("not_found", "Faqat PRINTORA xodimi");
  const settings = await getAttSettings(ctx);
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select u.id, u.full_name, a.check_in, a.check_out
       from users u join internal_roles r on r.user_id = u.id
       left join attendance a on a.user_id = u.id and to_char(a.work_date, 'YYYY-MM') = $2
      where u.status = 'ACTIVE' and u.is_test = $1 order by u.full_name`, [localTestMode(), month])).rows);
  const by = new Map<string, MonthRow>();
  for (const r of rows) {
    const m = by.get(r.id) ?? { userId: r.id, name: r.full_name, days: 0, hours: 0, late: 0, open: 0 };
    if (r.check_in) { m.days++; if (lateOf(r.check_in, settings)) m.late++; if (!r.check_out) m.open++; m.hours += hoursOf(r.check_in, r.check_out) ?? 0; }
    by.set(r.id, m);
  }
  return [...by.values()].map((m) => ({ ...m, hours: Math.round(m.hours * 10) / 10 }));
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Vaqtni SS:DD ko‘rinishida yozing (masalan 09:05)");
export const attendanceAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("tap"), what: z.enum(["IN", "OUT"]) }),
  z.object({ action: z.literal("correct"), userId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    checkIn: z.union([z.literal(""), time]).transform((x) => x || null), checkOut: z.union([z.literal(""), time]).transform((x) => x || null),
    reason: z.string().trim().min(3, "Sababini yozing").max(500) }),
  z.object({ action: z.literal("settings"), workStart: time, graceMinutes: z.coerce.number().int().min(0).max(120) }),
]);

/** the manager fixes a day (a forgotten tap) — with a reason */
export async function correctDay(ctx: Ctx, a: { userId: string; date: string; checkIn: string | null; checkOut: string | null; reason: string }): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new AttendanceError("not_found", "Faqat PRINTORA xodimi");
  if (a.date > todayYmd()) throw new AttendanceError("invalid", "Kelajakdagi kun bo‘lmaydi");
  if (a.checkIn && a.checkOut && a.checkOut < a.checkIn) throw new AttendanceError("invalid", "Ketgan vaqt kelgan vaqtdan oldin bo‘lmaydi");
  if (!a.checkIn && a.checkOut) throw new AttendanceError("invalid", "Avval kelgan vaqtni yozing");
  await withContext(ctx, async (db) => {
    const u = (await db.query("select is_test from users where id = $1 and exists (select 1 from internal_roles r where r.user_id = users.id)", [a.userId])).rows[0];
    if (!u || u.is_test !== localTestMode()) throw new AttendanceError("not_found", "Xodim topilmadi");
    const ts = (x: string | null) => (x ? `${a.date} ${x}:00` : null);
    await db.query(
      `insert into attendance(user_id, work_date, check_in, check_out, source_in, source_out, corrected_by, correct_note, is_test)
       values ($1, $2::date, ($3::timestamp at time zone 'Asia/Tashkent'), ($4::timestamp at time zone 'Asia/Tashkent'), 'MANUAL', case when $4::text is null then null else 'MANUAL' end, $5, $6, $7)
       on conflict (user_id, work_date) do update set check_in = excluded.check_in, check_out = excluded.check_out,
         source_in = 'MANUAL', source_out = excluded.source_out, corrected_by = excluded.corrected_by, correct_note = excluded.correct_note`,
      [a.userId, a.date, ts(a.checkIn), ts(a.checkOut), ctx.userId, a.reason, u.is_test]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "attendance.correct", entity: "attendance", entityId: `${a.userId}:${a.date}`,
      details: { check_in: a.checkIn, check_out: a.checkOut, reason: a.reason } });
  });
}

export async function saveAttSettings(ctx: Ctx, s: AttSettings): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new AttendanceError("not_found", "Faqat PRINTORA xodimi");
  await withContext(ctx, async (db) => {
    await db.query("update attendance_settings set work_start = $1::time, grace_minutes = $2, updated_by = $3, updated_at = now() where id = 1", [s.workStart, s.graceMinutes, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "attendance.settings", entity: "attendance_settings", entityId: "1", details: { ...s } });
  });
}
