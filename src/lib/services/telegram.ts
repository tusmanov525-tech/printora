import crypto from "node:crypto";
import { withContext, type Ctx } from "@/lib/db";
import { orderCode } from "@/lib/orderNumber";
import { formatUZS } from "@/lib/money";
import { DEBT_STATUSES } from "@/lib/services/payments";
import { t } from "@/i18n";
import { normalizePhone } from "@/lib/phone";
import { requestOtpViaTelegram } from "@/lib/auth/otp";

/**
 * Telegram bot notifications (D-60; PO 13.11.2026, bot @printora_uz_bot). Off unless TELEGRAM_BOT_TOKEN is set.
 * Sending is best effort: a Telegram problem never blocks or undoes an order, status change or payment.
 */
const LINK_TTL_MIN = 15;
const SEND_TIMEOUT_MS = 4000;
type Env = Record<string, string | undefined>;

export function telegramConfigured(env: Env = process.env): boolean {
  return !!env.TELEGRAM_BOT_TOKEN && !!env.TELEGRAM_BOT_USERNAME;
}
const baseUrl = () => (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/** One-time code for "Telegramga ulash": customer → its active organisation; staff → no organisation. */
export async function createLinkCode(ctx: Ctx): Promise<{ url: string }> {
  if (!telegramConfigured()) throw new Error("telegram is not configured");
  if (!ctx.userId) throw new Error("user required");
  const code = crypto.randomBytes(18).toString("base64url");
  const orgId = ctx.zone === "workspace" ? ctx.orgId! : null;
  await withContext(ctx, (db) => db.query(
    "insert into telegram_link_codes(code, user_id, org_id, expires_at) values ($1,$2,$3, now() + make_interval(mins => $4))",
    [code, ctx.userId, orgId, LINK_TTL_MIN]));
  return { url: `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${code}` };
}

export async function isLinked(ctx: Ctx): Promise<boolean> {
  return withContext(ctx, async (db) => (await db.query(
    "select 1 from telegram_links where user_id = $1 and org_id is not distinct from $2",
    [ctx.userId, ctx.zone === "workspace" ? ctx.orgId : null])).rowCount! > 0);
}

export async function unlink(ctx: Ctx): Promise<void> {
  await withContext(ctx, (db) => db.query(
    "delete from telegram_links where user_id = $1 and org_id is not distinct from $2",
    [ctx.userId, ctx.zone === "workspace" ? ctx.orgId : null]));
}

/** Sends one message; returns false on any problem (never throws). */
export async function sendMessage(chatId: number | string, text: string, replyMarkup?: unknown): Promise<boolean> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    return r.ok;
  } catch {
    return false;
  }
}

const ASK_CONTACT = { keyboard: [[{ text: "📱 Raqamni yuborish", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true };
const NO_KEYBOARD = { remove_keyboard: true };

type TgMessage = {
  chat?: { id?: number; type?: string }; from?: { id?: number }; text?: string;
  contact?: { phone_number?: string; user_id?: number };
  document?: { file_id?: string; file_name?: string; mime_type?: string; file_size?: number };
  photo?: unknown[]; caption?: string;
};
const MAX_PDF_BYTES = 20 * 1024 * 1024; // Telegram lets a bot download files up to 20 MB

/**
 * Webhook (no user session here):
 *  - "/start <code>" links a chat (013); plain "/start" greets;
 *  - "/start login" or "/login" asks for the phone number (PO 13.11.2026: login code via Telegram instead of SMS);
 *  - a shared contact gets a login code — only for the sender's OWN contact (Telegram-confirmed number).
 */
export async function handleUpdate(update: unknown): Promise<void> {
  const msg = (update as { message?: TgMessage })?.message;
  const chatId = msg?.chat?.id;
  if (typeof chatId !== "number" || msg?.chat?.type !== "private") return; // personal chats only

  // PO 13.11.2026: a customer sends the PDF of a book that is not in the list → a book request
  if (msg.document || msg.photo) {
    const d = msg.document;
    const isPdf = !!d?.file_id && (d.mime_type === "application/pdf" || /\.pdf$/i.test(d.file_name ?? ""));
    if (!isPdf) { await sendMessage(chatId, t("requests.tgPdfOnly")); return; }
    if ((d!.file_size ?? 0) > MAX_PDF_BYTES) { await sendMessage(chatId, t("requests.tgTooBig")); return; }
    const r = await withContext({ zone: "auth" }, async (db) => (await db.query(
      "select request_id, org_name, staff_chats from telegram_book_request($1, $2, $3, $4, $5)",
      [chatId, d!.file_id, d!.file_name ?? "kitob.pdf", d!.file_size ?? null, msg.caption ?? null])).rows[0]);
    if (!r) { await sendMessage(chatId, t("requests.tgNotLinked")); return; }
    await sendMessage(chatId, t("requests.tgReceived", { file: d!.file_name ?? "PDF" }));
    const staffText = t("requests.tgStaff", { org: r.org_name, file: d!.file_name ?? "PDF", url: `${baseUrl()}/internal/requests` });
    await Promise.all(((r.staff_chats as string[]) ?? []).map((c) => sendMessage(c, staffText)));
    return;
  }

  if (msg.contact) {
    if (!msg.from?.id || msg.contact.user_id !== msg.from.id) { await sendMessage(chatId, t("telegram.login.ownOnly"), ASK_CONTACT); return; }
    const phone = normalizePhone(msg.contact.phone_number ?? "");
    if (!phone) { await sendMessage(chatId, t("telegram.login.uzOnly"), NO_KEYBOARD); return; }
    const r = await requestOtpViaTelegram(phone, chatId);
    await sendMessage(chatId,
      !r.ok ? t("telegram.login.rateLimited") : r.code ? t("telegram.login.code", { code: r.code }) : t("telegram.login.unknown"),
      NO_KEYBOARD);
    return;
  }
  if (typeof msg.text !== "string") return;
  const text = msg.text.trim();
  if (/^\/(start\s+login|login)$/i.test(text) || /^kirish$/i.test(text)) { await sendMessage(chatId, t("telegram.login.ask"), ASK_CONTACT); return; }
  const m = /^\/start(?:\s+([A-Za-z0-9_-]{16,64}))?\s*$/.exec(text);
  if (!m) { await sendMessage(chatId, t("telegram.bot.help")); return; }
  if (!m[1]) { await sendMessage(chatId, t("telegram.bot.welcome")); return; }
  const r = await withContext({ zone: "auth" }, async (db) =>
    (await db.query("select linked, org_name from telegram_claim_link($1, $2)", [m[1], chatId])).rows[0]);
  await sendMessage(chatId, !r?.linked ? t("telegram.bot.expired")
    : r.org_name ? t("telegram.bot.linkedCustomer", { org: r.org_name }) : t("telegram.bot.linkedStaff"));
}

export type OrderEvent =
  | { type: "created" }
  | { type: "status"; status: string }
  | { type: "payment"; amountTiyin: number }
  | { type: "received"; name: string };

/**
 * Notifies customers (status, payment) and PRINTORA staff (new order, customer received). Never throws.
 * `ctx` is the caller's context: the database answers only if the caller may see the order (013).
 */
export async function notifyOrder(ctx: Ctx, orderId: string, ev: OrderEvent): Promise<void> {
  if (!telegramConfigured()) return;
  try {
    const toStaff = ev.type === "created" || ev.type === "received";
    const rows = await withContext(ctx, async (db) =>
      (await db.query("select * from telegram_order_notice($1, $2)", [orderId, toStaff])).rows);
    if (!rows.length) return;
    const x = { ...rows[0], org_name: rows[0].org_name };
    const info = { chats: [...new Set(rows.map((r) => String(r.chat_id)))] };
    const code = orderCode(x.order_prefix, x.org_number);
    const total = Number(x.total_tiyin);
    const remaining = (DEBT_STATUSES as readonly string[]).includes(x.status) ? total - Number(x.paid_tiyin) : 0;
    const text =
      ev.type === "created" ? t("telegram.msg.created", { code, org: x.org_name, total: formatUZS(total), url: `${baseUrl()}/internal/orders/${orderId}` })
      : ev.type === "received" ? t("telegram.msg.received", { code, org: x.org_name, name: ev.name, url: `${baseUrl()}/internal/orders/${orderId}` })
      : ev.type === "payment" ? t("telegram.msg.payment", { code, amount: formatUZS(ev.amountTiyin), remaining: formatUZS(remaining), url: `${baseUrl()}/workspace/orders/${orderId}` })
      : t("telegram.msg.status", { code, status: t(`orders.statusLabels.${ev.status}`), extra: t(`telegram.msg.statusHint.${ev.status}`), url: `${baseUrl()}/workspace/orders/${orderId}` });
    await Promise.all(info.chats.map((c) => sendMessage(c, text)));
  } catch (e) {
    console.warn("telegram notify failed:", (e as Error).message);
  }
}
