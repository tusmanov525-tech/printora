import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { formatUZS } from "@/lib/money";
import { localTestMode } from "@/lib/testMode";
import { SEND_TIMES } from "@/lib/sendTimes";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";

/**
 * Messages to customers through the Telegram bot (PO 14.11.2026, migration 017): a text the admin writes and sends
 * to everyone now (holidays), and three automatic messages the admin switches on or off — Friday greeting, weekly
 * reminder, debt reminder (only to customers who owe). Test and real customers are never mixed.
 */
export type AutoKind = "FRIDAY" | "WEEKLY" | "DEBT";
export const AUTO_KINDS: AutoKind[] = ["FRIDAY", "WEEKLY", "DEBT"];
/** sendTime: "HH:MM" Tashkent time (021) */
export interface AutoMessage { kind: AutoKind; isEnabled: boolean; body: string; weekdays: number[]; sendTime: string }
export interface Broadcast { id: string; kind: "MANUAL" | AutoKind; body: string; runDate: string; recipients: number; failed: number; by: string | null; createdAt: Date }

const TZ = "Asia/Tashkent";
const baseUrl = () => (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const staffOnly = (ctx: Ctx) => { if (ctx.zone !== "internal") throw new Error("messages are managed by PRINTORA staff only"); };
export const todayTashkent = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
/** "HH:MM" now in Tashkent */
export const nowTashkent = () => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()).replace(/^24:/, "00:");

/** {tashkilot}, {qarz}, {havola} in a message text. */
export function fillMessage(body: string, v: { org?: string | null; debtTiyin?: number | null }): string {
  return body.replaceAll("{tashkilot}", v.org ?? "").replaceAll("{qarz}", v.debtTiyin != null ? formatUZS(v.debtTiyin) : "").replaceAll("{havola}", baseUrl());
}

/** Sends in small parallel groups (Telegram allows about 30 messages a second). Returns how many failed. */
async function sendAll(list: { chatId: string; text: string }[]): Promise<number> {
  let failed = 0;
  for (let i = 0; i < list.length; i += 20) {
    const res = await Promise.all(list.slice(i, i + 20).map((m) => sendMessage(m.chatId, m.text)));
    failed += res.filter((ok) => !ok).length;
    if (i + 20 < list.length) await new Promise((r) => setTimeout(r, 1100));
  }
  return failed;
}

const text = z.string().trim().min(5, "Kamida 5 belgi").max(1000, "Ko‘pi bilan 1000 belgi");
export const manualInput = z.object({ body: text });
export const autoInput = z.object({
  kind: z.enum(["FRIDAY", "WEEKLY", "DEBT"]),
  isEnabled: z.boolean(),
  body: text,
  weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Kamida bitta kun tanlang").max(7).transform((a) => [...new Set(a)].sort()),
  sendTime: z.string().refine((s) => SEND_TIMES.includes(s), "Vaqtni 06:00 dan 22:00 gacha tanlang").default("09:00"),
}).transform((v) => (v.kind === "FRIDAY" ? { ...v, weekdays: [5] } : v)); // the Friday greeting is always on Friday

export async function getMessagesAdmin(ctx: Ctx): Promise<{ auto: AutoMessage[]; history: Broadcast[]; customers: number; configured: boolean }> {
  staffOnly(ctx);
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const a = await db.query("select kind, is_enabled, body, weekdays, to_char(send_time, 'HH24:MI') as send_time from telegram_auto_messages");
    const h = await db.query(
      `select b.id, b.kind, b.body, to_char(b.run_date, 'YYYY-MM-DD') as run_date, b.recipients, b.failed, b.created_at, u.full_name
         from telegram_broadcasts b left join users u on u.id = b.created_by order by b.id desc limit 30`);
    const n = await db.query(
      "select count(distinct l.chat_id)::int n from telegram_links l join organizations g on g.id = l.org_id where g.is_test = $1 and g.status = 'ACTIVE'", [isTest]);
    return {
      configured: telegramConfigured(), customers: n.rows[0].n,
      auto: AUTO_KINDS.map((k) => a.rows.find((r) => r.kind === k)).filter((r) => !!r)
        .map((r) => ({ kind: r.kind as AutoKind, isEnabled: r.is_enabled, body: r.body, weekdays: r.weekdays as number[], sendTime: r.send_time as string })),
      history: h.rows.map((r) => ({ id: String(r.id), kind: r.kind, body: r.body, runDate: r.run_date, recipients: r.recipients, failed: r.failed, by: r.full_name ?? null, createdAt: r.created_at })),
    };
  });
}

export async function saveAutoMessage(ctx: Ctx, input: z.infer<typeof autoInput>): Promise<void> {
  staffOnly(ctx);
  await withContext(ctx, async (db) => {
    await db.query("update telegram_auto_messages set is_enabled = $2, body = $3, weekdays = $4, send_time = $6::time, updated_by = $5, updated_at = now() where kind = $1",
      [input.kind, input.isEnabled, input.body, input.weekdays, ctx.userId, input.sendTime]);
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "telegram.auto_message", entity: "telegram_auto_messages", entityId: input.kind, details: { is_enabled: input.isEnabled, weekdays: input.weekdays, send_time: input.sendTime } });
  });
}

/** Admin sends one text to every linked customer now (e.g. a holiday greeting). */
export async function sendManual(ctx: Ctx, body: string): Promise<{ recipients: number; failed: number }> {
  staffOnly(ctx);
  if (!telegramConfigured()) throw new Error("telegram is not configured");
  const isTest = localTestMode();
  const { id, chats } = await withContext(ctx, async (db) => {
    const chats = (await db.query(
      "select distinct l.chat_id from telegram_links l join organizations g on g.id = l.org_id where g.is_test = $1 and g.status = 'ACTIVE'", [isTest]))
      .rows.map((r) => String(r.chat_id));
    const id = (await db.query("insert into telegram_broadcasts(kind, body, run_date, created_by) values ('MANUAL', $1, $2, $3) returning id", [body, todayTashkent(), ctx.userId])).rows[0].id;
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action: "telegram.broadcast", entity: "telegram_broadcasts", entityId: String(id), details: { recipients: chats.length } });
    return { id, chats };
  });
  const textOut = fillMessage(body, {});
  const failed = await sendAll(chats.map((chatId) => ({ chatId, text: textOut })));
  await withContext(ctx, (db) => db.query("update telegram_broadcasts set recipients = $2, failed = $3 where id = $1", [id, chats.length, failed]));
  return { recipients: chats.length, failed };
}

/**
 * The scheduled job (021: called every few minutes). For each automatic message that is switched on, whose weekday
 * is today, whose time has come (at most 3 hours ago) and which was not sent today yet: sends it.
 * Safe to call any number of times — nothing is sent twice a day.
 */
export async function runDailyMessages(at: { date: string; time: string } = { date: todayTashkent(), time: nowTashkent() }): Promise<{ kind: AutoKind; recipients: number; failed: number }[]> {
  if (!telegramConfigured()) return [];
  const cron = { zone: "cron" as const };
  const isTest = localTestMode();
  const out: { kind: AutoKind; recipients: number; failed: number }[] = [];
  for (const kind of AUTO_KINDS) {
    const job = await withContext(cron, async (db) => {
      const s = (await db.query("select broadcast_id, body from telegram_cron_start($1, $2::date, $3::time)", [kind, at.date, at.time])).rows[0];
      if (!s) return null;
      const r = (await db.query("select chat_id, org_name, debt_tiyin from telegram_cron_recipients($1, $2)", [kind, isTest])).rows;
      return { id: s.broadcast_id, body: s.body as string, rows: r };
    });
    if (!job) continue;
    // a greeting goes once to each chat; a debt reminder once per organisation (amounts differ)
    const seen = new Set<string>();
    const list: { chatId: string; text: string }[] = [];
    for (const r of job.rows) {
      const chatId = String(r.chat_id);
      const key = kind === "DEBT" ? `${chatId}:${r.org_name}` : chatId;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ chatId, text: fillMessage(job.body, { org: r.org_name, debtTiyin: kind === "DEBT" ? Number(r.debt_tiyin) : null }) });
    }
    const failed = await sendAll(list);
    await withContext(cron, (db) => db.query("select telegram_cron_finish($1, $2, $3)", [job.id, list.length, failed]));
    out.push({ kind, recipients: list.length, failed });
  }
  return out;
}
