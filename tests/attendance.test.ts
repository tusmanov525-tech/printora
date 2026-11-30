/** 055_attendance (PO 30.11.2026): «Ishga keldim / Ketdim» in the bot or the app; the day, the month, corrections. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool, withContext } from "@/lib/db";
import { attendanceAction, correctDay, dayBoard, monthSheet, myAttendance, saveAttSettings, tap } from "@/lib/services/attendance";
import { handleUpdate } from "@/lib/services/telegram";
import { todayYmd } from "@/lib/services/finance";
import { buildOwnerReport, ownerReportText } from "@/lib/services/ownerReport";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let sent: { chat_id: string | number; text: string }[];
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { body?: string }) => { try { sent.push(JSON.parse(init?.body ?? "{}")); } catch { /* not json */ } return new Response("{}", { status: 200 }); }));
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("insert into attendance_settings(id) values (1) on conflict (id) do update set work_start = '09:00', grace_minutes = 10");
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 900), ($2, $3, 501)", [f.admin, f.userA, f.orgA]);
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const I = () => ({ zone: "internal" as const, userId: f.admin });
const today = todayYmd();
const say = (chatId: number, text: string) => handleUpdate({ message: { chat: { id: chatId, type: "private" }, text } });

describe("attendance", () => {
  it("in the app: came, the second tap does not move it, left; the day shows it", async () => {
    expect(await tap(I(), "OUT")).toMatchObject({ result: "not_in" });
    expect((await tap(I(), "IN")).result).toBe("in");
    expect((await tap(I(), "IN")).result).toBe("already_in");
    expect((await tap(I(), "OUT")).result).toBe("out");
    const me = await myAttendance(I());
    expect(me.today.checkIn).toMatch(/^\d\d:\d\d$/);
    expect(me.month.days).toBe(1);
    const d = await dayBoard(I(), today);
    expect(d.rows.find((r) => r.userId === f.admin)!.checkIn).toBe(me.today.checkIn);
  });

  it("in the bot: a staff chat gets the buttons and its time; a customer chat is told it is for staff", async () => {
    await say(900, "🟢 Ishga keldim");
    expect(sent.at(-1)!.text).toContain("xush kelibsiz");
    await say(900, "🔴 Ketdim");
    expect(sent.at(-1)!.text).toContain("ketdingiz");
    await say(501, "🟢 Ishga keldim");
    expect(sent.at(-1)!.text).toContain("faqat PRINTORA xodimlari");
    expect((await dayBoard(I(), today)).rows.find((r) => r.userId === f.admin)!.checkOut).not.toBeNull();
  });

  it("a correction: late if after 09:10; hours; the month; a reason is needed; staff only", async () => {
    const y = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
    await correctDay(I(), { userId: f.admin, date: y, checkIn: "09:25", checkOut: "18:25", reason: "tugmani unutdi" });
    const d = (await dayBoard(I(), y)).rows.find((r) => r.userId === f.admin)!;
    expect(d).toMatchObject({ checkIn: "09:25", checkOut: "18:25", late: true, corrected: true, hours: 9 });
    await saveAttSettings(I(), { workStart: "09:30", graceMinutes: 0 });
    expect((await dayBoard(I(), y)).rows.find((r) => r.userId === f.admin)!.late).toBe(false);
    const m = (await monthSheet(I(), y.slice(0, 7))).find((r) => r.userId === f.admin)!;
    expect(m.days).toBeGreaterThanOrEqual(1);
    expect(attendanceAction.safeParse({ action: "correct", userId: f.admin, date: y, checkIn: "09:00", checkOut: "", reason: "" }).success).toBe(false);
    await expect(correctDay(I(), { userId: f.admin, date: y, checkIn: "18:00", checkOut: "09:00", reason: "xato" })).rejects.toThrow("oldin");
    const A = { zone: "workspace" as const, orgId: f.orgA, userId: f.userA };
    await expect(tap(A as never, "IN")).rejects.toThrow();
    expect((await withContext(A, (db) => db.query("select * from attendance"))).rowCount).toBe(0);
  });

  it("the evening report says who came", async () => {
    await tap(I(), "IN");
    expect(ownerReportText(await buildOwnerReport(I(), today))).toMatch(/Bugun \d+ xodimdan 1 tasi keldi/);
  });
});

describe("review 30.11.2026", () => {
  it("in the database a staff member writes only their own day (a correction names its maker)", async () => {
    const other = (await withContext(I(), (db) => db.query("select id from users where id <> $1 and exists (select 1 from internal_roles r where r.user_id = users.id) limit 1", [f.admin]))).rows[0]?.id
      ?? (await withContext(I(), (db) => db.query("select $1::uuid as id", [f.userA]))).rows[0].id;
    await expect(withContext(I(), (db) => db.query("insert into attendance(user_id, work_date, check_in, is_test) values ($1, current_date, now(), true)", [other]))).rejects.toThrow();
  });
});
