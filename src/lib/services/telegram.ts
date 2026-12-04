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
  await withContext(ctx, async (db) => {
    await db.query(
      "delete from telegram_links where user_id = $1 and org_id is not distinct from $2",
      [ctx.userId, ctx.zone === "workspace" ? ctx.orgId : null]);
    // 020: "Uzish" also ends code-less entry from Telegram for this customer
    if (ctx.zone === "workspace") await db.query("delete from telegram_logins where user_id = $1", [ctx.userId]);
  });
}

/** 034: sends one file (the nightly backup) to a chat; returns false on any problem (never throws). */
export async function sendDocument(chatId: number | string, filename: string, file: Buffer, caption?: string): Promise<boolean> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return false;
  try {
    const form = new FormData();
    form.append("chat_id", String(chatId));
    if (caption) form.append("caption", caption);
    form.append("document", new Blob([new Uint8Array(file)], { type: "application/octet-stream" }), filename);
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendDocument`, {
      method: "POST", body: form, signal: AbortSignal.timeout(30_000),
    });
    return r.ok;
  } catch {
    return false;
  }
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

// ---- 020 (PO 15.11.2026): the store inside Telegram + three quick buttons ----
const BTN = { orders: "📦 Buyurtmalarim", debt: "💰 Qarzim", reorder: "🔁 Qayta buyurtma" };
// 055 (PO 30.11.2026): staff attendance buttons
const STAFF_BTN = { in: "🟢 Ishga keldim", out: "🔴 Ketdim" };
const STAFF_KEYBOARD = { keyboard: [[{ text: STAFF_BTN.in }, { text: STAFF_BTN.out }]], resize_keyboard: true, is_persistent: true };
async function attendanceButton(chatId: number, text: string): Promise<boolean> {
  const what = text === STAFF_BTN.in || /^\/keldim$/i.test(text) ? "IN" : text === STAFF_BTN.out || /^\/ketdim$/i.test(text) ? "OUT" : /^\/davomat$/i.test(text) ? "MENU" : null;
  if (!what) return false;
  if (what === "MENU") { await sendMessage(chatId, t("att.tgMenu"), STAFF_KEYBOARD); return true; }
  const r = await withContext({ zone: "auth" }, async (db) => (await db.query("select * from telegram_attendance($1, $2)", [chatId, what])).rows[0]);
  await sendMessage(chatId, t(`att.tg.${r?.result ?? "not_staff"}`, { time: r?.at_time ?? "", name: r?.full_name ?? "" }), r?.result === "not_staff" ? undefined : STAFF_KEYBOARD);
  return true;
}
const MAIN_KEYBOARD = { keyboard: [[{ text: BTN.orders }, { text: BTN.debt }], [{ text: BTN.reorder }]], resize_keyboard: true, is_persistent: true };
/** Telegram opens Mini Apps only over https; on a local http address the buttons are plain links in the text. */
const webAppUrl = (next?: string): string | null => {
  const b = baseUrl();
  return b.startsWith("https://") ? b + "/tg" + (next ? "?next=" + encodeURIComponent(next) : "") : null;
};
const openButton = (text: string, next?: string) => {
  const url = webAppUrl(next);
  return url ? { inline_keyboard: [[{ text, web_app: { url } }]] } : undefined;
};
/** The Mini App asks the bot to request the phone number in the chat (one-time confirmation). */
export async function askContact(chatId: number): Promise<void> {
  await sendMessage(chatId, t("tgapp.botAsk"), ASK_CONTACT);
}

const LF = String.fromCharCode(10);
async function quickButton(chatId: number, text: string): Promise<boolean> {
  const cmd = text.toLowerCase();
  const which = text === BTN.orders || cmd === "/buyurtmalar" ? "orders" : text === BTN.debt || cmd === "/qarz" ? "debt"
    : text === BTN.reorder || cmd === "/qayta" ? "reorder" : null;
  if (!which) return false;
  if (which === "debt") {
    const rows = await withContext({ zone: "auth" }, async (db) => (await db.query("select * from telegram_my_debt($1)", [chatId])).rows);
    if (!rows.length) { await sendMessage(chatId, t("tgapp.botAsk"), ASK_CONTACT); return true; }
    const lines = rows.map((r) => Number(r.debt_tiyin) > 0
      ? t("tgapp.debtLine", { org: r.org_name, debt: formatUZS(Number(r.debt_tiyin)), n: r.unpaid_orders })
      : t("tgapp.debtNone", { org: r.org_name }));
    await sendMessage(chatId, lines.join(LF), openButton(t("tgapp.openBalance"), "/workspace/balance") ?? MAIN_KEYBOARD);
    return true;
  }
  const rows = await withContext({ zone: "auth" }, async (db) => (await db.query("select * from telegram_my_orders($1, $2)", [chatId, 5])).rows);
  const usable = which === "reorder" ? rows.filter((r) => r.status !== "CANCELLED") : rows;
  if (!usable.length) {
    const known = await withContext({ zone: "auth" }, async (db) => (await db.query("select 1 from telegram_my_debt($1)", [chatId])).rowCount! > 0);
    if (known) await sendMessage(chatId, t("tgapp.noOrders"), openButton(t("tgapp.open")) ?? MAIN_KEYBOARD);
    else await sendMessage(chatId, t("tgapp.botAsk"), ASK_CONTACT);
    return true;
  }
  if (which === "orders") {
    const lines = rows.map((r) => {
      const remaining = (DEBT_STATUSES as readonly string[]).includes(r.status) ? Number(r.total_tiyin) - Number(r.paid_tiyin) : 0;
      return t("tgapp.orderLine", { code: orderCode(r.order_prefix, r.org_number), status: t("orders.statusLabels." + r.status), total: formatUZS(Number(r.total_tiyin)) })
        + (remaining > 0 ? t("tgapp.orderDebt", { debt: formatUZS(remaining) }) : "");
    });
    await sendMessage(chatId, [t("tgapp.ordersTitle"), ...lines].join(LF), openButton(t("tgapp.openOrders"), "/workspace/orders") ?? MAIN_KEYBOARD);
    return true;
  }
  // repeat: one button per recent order; it opens that order in the store, where "Qayta buyurtma" fills the cart
  const buttons: unknown[] = [];
  for (const r of usable) {
    const url = webAppUrl("/workspace/orders/" + r.order_id);
    if (url) buttons.push([{ text: "🔁 " + orderCode(r.order_prefix, r.org_number) + " · " + formatUZS(Number(r.total_tiyin)), web_app: { url } }]);
  }
  if (buttons.length) await sendMessage(chatId, t("tgapp.reorderPick"), { inline_keyboard: buttons });
  else await sendMessage(chatId, [t("tgapp.reorderPick"), ...usable.map((r) => orderCode(r.order_prefix, r.org_number) + ": " + baseUrl() + "/workspace/orders/" + r.order_id)].join(LF));
  return true;
}

type TgMessage = {
  chat?: { id?: number; type?: string }; from?: { id?: number }; text?: string;
  contact?: { phone_number?: string; user_id?: number };
  document?: { file_id?: string; file_name?: string; mime_type?: string; file_size?: number };
  photo?: unknown[]; caption?: string;
};

/** Telegram "copyMessage": puts the customer's file into the PRINTORA files chat (no size limit, unlike downloads). */
async function copyToFilesChat(filesChat: string, fromChat: number, messageId: number, caption: string): Promise<number | null> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/copyMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: filesChat, from_chat_id: fromChat, message_id: messageId, caption: caption.slice(0, 1000) }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const j = await r.json();
    return j?.ok && typeof j.result?.message_id === "number" ? j.result.message_id : null;
  } catch {
    return null;
  }
}

/** Link to a message in a private supergroup (-100…); null for other chats. */
export function filesMessageLink(chatId: number | string | null, messageId: number | string | null): string | null {
  if (chatId == null || messageId == null) return null;
  const m = /^-100(\d+)$/.exec(String(chatId));
  return m ? `https://t.me/c/${m[1]}/${messageId}` : null;
}

/**
 * Webhook (no user session here):
 *  - "/start <code>" links a chat (013); plain "/start" greets;
 *  - "/start login" or "/login" asks for the phone number (PO 13.11.2026: login code via Telegram instead of SMS);
 *  - a shared contact gets a login code — only for the sender's OWN contact (Telegram-confirmed number).
 */
/** 043: closes the «loading» state of an inline button, with a short note */
async function answerCallback(id: string, text: string): Promise<void> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  try {
    await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ callback_query_id: id, text }), signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  } catch { /* best effort */ }
}

export async function handleUpdate(update: unknown): Promise<void> {
  // 043 (PO 30.11.2026): a «★» button under «Buyurtmangiz sizga yoqdimi?»
  const cb = (update as { callback_query?: { id?: string; data?: string; from?: { id?: number }; message?: { chat?: { id?: number; type?: string } } } })?.callback_query;
  // 071 (PO 04.12.2026): «✅ Tasdiqlayman» under a contract
  if (cb?.id && typeof cb.data === "string" && cb.data.startsWith("ctr:")) {
    const m = /^ctr:([0-9a-f-]{36})$/.exec(cb.data);
    const chat = cb.message?.chat;
    if (!m || typeof chat?.id !== "number" || chat.type !== "private") { await answerCallback(cb.id, ""); return; }
    const { acceptFromTelegram } = await import("@/lib/services/contracts");
    const r = await acceptFromTelegram(chat.id, m[1]);
    await answerCallback(cb.id, t(`ctr.tgAnswer.${r}`));
    if (r === "ok") await sendMessage(chat.id, t("ctr.tgAccepted", { url: `${baseUrl()}/contract/${m[1]}` }));
    return;
  }
  if (cb?.id && typeof cb.data === "string") {
    const m = /^rate:([0-9a-f-]{36}):([1-5])$/.exec(cb.data);
    const chat = cb.message?.chat;
    if (!m || typeof chat?.id !== "number" || chat.type !== "private") { await answerCallback(cb.id, ""); return; }
    const { rateFromTelegram } = await import("@/lib/services/feedback");
    const r = await rateFromTelegram(chat.id, m[1], Number(m[2]));
    await answerCallback(cb.id, r === "ok" ? t("feedback.tgThanksShort") : t(`feedback.tg.${r}`));
    if (r === "ok") await sendMessage(chat.id, t("feedback.tgThanks", { stars: "★".repeat(Number(m[2])), url: `${baseUrl()}/workspace/orders/${m[1]}#baho` }));
    return;
  }
  const msg = (update as { message?: TgMessage & { message_id?: number } })?.message;
  const chatId = msg?.chat?.id;
  if (typeof chatId !== "number" || !msg) return;

  // PO 13.11.2026: "/printora_fayllar" in a group makes it the PRINTORA files chat — only from a staff member's account
  if (msg.chat?.type === "group" || msg.chat?.type === "supergroup") {
    if (/^\/printora_fayllar(@\w+)?$/i.test((msg.text ?? "").trim()) && typeof msg.from?.id === "number") {
      const ok = await withContext({ zone: "auth" }, async (db) =>
        (await db.query("select telegram_set_files_chat($1, $2) as ok", [msg.from!.id, chatId])).rows[0]?.ok === true);
      await sendMessage(chatId, ok ? t("requests.tgFilesChatSet") : t("requests.tgFilesChatDenied"));
    }
    return;
  }
  if (msg.chat?.type !== "private") return; // otherwise personal chats only

  // PO 13.11.2026: a customer sends the PDF of a book that is not in the list → a book request.
  // The file itself goes to the PRINTORA files chat; the site keeps only its name (any size).
  if (msg.document || msg.photo) {
    const d = msg.document;
    const isPdf = !!d?.file_id && (d.mime_type === "application/pdf" || /\.pdf$/i.test(d.file_name ?? ""));
    if (!isPdf) { await sendMessage(chatId, t("requests.tgPdfOnly")); return; }
    const name = d!.file_name ?? "kitob.pdf";
    const r = await withContext({ zone: "auth" }, async (db) => (await db.query(
      "select result, request_id, org_name, staff_chats, files_chat from telegram_book_request($1, $2, $3, $4, $5)",
      [chatId, d!.file_id, name, d!.file_size ?? null, msg.caption ?? null])).rows[0]);
    if (!r || r.result === "not_linked") { await sendMessage(chatId, t("requests.tgNotLinked")); return; }
    if (r.result === "daily_limit") { await sendMessage(chatId, t("requests.tgDailyLimit")); return; }
    if (r.result === "queue_limit") { await sendMessage(chatId, t("requests.tgQueueLimit")); return; }
    await sendMessage(chatId, t("requests.tgReceived", { file: name }));
    let link: string | null = null;
    if (r.files_chat && typeof msg.message_id === "number") {
      const caption = t("requests.tgFilesCaption", { org: r.org_name, file: name, comment: msg.caption ?? "—" });
      const copied = await copyToFilesChat(String(r.files_chat), chatId, msg.message_id, caption);
      if (copied) {
        await withContext({ zone: "auth" }, (db) => db.query("select telegram_book_request_forwarded($1, $2, $3)", [r.request_id, r.files_chat, copied]));
        link = filesMessageLink(r.files_chat, copied);
      }
    }
    const staffText = t("requests.tgStaff", { org: r.org_name, file: name, url: link ?? `${baseUrl()}/internal/requests` });
    await Promise.all(((r.staff_chats as string[]) ?? []).map((c) => sendMessage(c, staffText)));
    return;
  }

  if (msg.contact) {
    if (!msg.from?.id || msg.contact.user_id !== msg.from.id) { await sendMessage(chatId, t("telegram.login.ownOnly"), ASK_CONTACT); return; }
    const phone = normalizePhone(msg.contact.phone_number ?? "");
    if (!phone) { await sendMessage(chatId, t("telegram.login.uzOnly"), NO_KEYBOARD); return; }
    const r = await requestOtpViaTelegram(phone, chatId);
    // 020: a customer's own confirmed number also lets this Telegram account open the store without a code
    const enabled = r.ok && r.code
      ? await withContext({ zone: "auth" }, async (db) => (await db.query("select telegram_webapp_enable($1, $2) as r", [chatId, phone])).rows[0]?.r === "ok")
      : false;
    if (enabled && r.ok && r.code) {
      await sendMessage(chatId, t("tgapp.enabled", { code: r.code }), MAIN_KEYBOARD);
      const open = openButton(t("tgapp.open"));
      if (open) await sendMessage(chatId, t("tgapp.openHint"), open);
      return;
    }
    await sendMessage(chatId,
      !r.ok ? t("telegram.login.rateLimited") : r.code ? t("telegram.login.code", { code: r.code }) : t("telegram.login.unknown"),
      NO_KEYBOARD);
    return;
  }
  if (typeof msg.text !== "string") return;
  const text = msg.text.trim();
  if (await quickButton(chatId, text)) return;
  if (await attendanceButton(chatId, text)) return; // 055
  if (/^\/(start\s+login|login)$/i.test(text) || /^kirish$/i.test(text)) { await sendMessage(chatId, t("telegram.login.ask"), ASK_CONTACT); return; }
  const m = /^\/start(?:\s+([A-Za-z0-9_-]{16,64}))?\s*$/.exec(text);
  if (!m) { await sendMessage(chatId, t("telegram.bot.help")); return; }
  if (!m[1]) {
    const known = await withContext({ zone: "auth" }, async (db) => (await db.query("select telegram_webapp_user($1) as id", [chatId])).rows[0]?.id != null);
    if (!known) { await sendMessage(chatId, t("tgapp.welcomeNew"), ASK_CONTACT); return; }
    await sendMessage(chatId, t("tgapp.welcomeBack"), MAIN_KEYBOARD);
    const open = openButton(t("tgapp.open"));
    if (open) await sendMessage(chatId, t("tgapp.openHint"), open);
    return;
  }
  // 059 (PO 30.11.2026): a supplier opens its one-time link — orders will come here
  if (m[1].startsWith("s_")) {
    const name = await withContext({ zone: "auth" }, async (db) => (await db.query("select telegram_link_supplier($1, $2) as n", [m[1], chatId])).rows[0]?.n as string | null);
    await sendMessage(chatId, name ? t("po.tgLinked", { name }) : t("telegram.bot.expired"));
    return;
  }
  const r = await withContext({ zone: "auth" }, async (db) =>
    (await db.query("select linked, org_name from telegram_claim_link($1, $2)", [m[1], chatId])).rows[0]);
  await sendMessage(chatId, !r?.linked ? t("telegram.bot.expired")
    : r.org_name ? t("telegram.bot.linkedCustomer", { org: r.org_name }) : t("telegram.bot.linkedStaff"), r?.linked && !r.org_name ? STAFF_KEYBOARD : undefined);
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
      : t("telegram.msg.status", { code, status: t(`orders.statusLabels.${ev.status}`), url: `${baseUrl()}/workspace/orders/${orderId}`,
          extra: t(`telegram.msg.statusHint.${ev.status}`) + (ev.status === "CONFIRMED" ? await (async () => { // 060: the estimated day
            const d = await withContext(ctx, async (db) => (await db.query("select to_char(eta_date, 'DD.MM.YYYY') as d from orders where id = $1", [orderId])).rows[0]?.d).catch(() => null);
            return d ? " " + t("eta.tg", { d }) : "";
          })() : "") });
    await Promise.all(info.chats.map((c) => sendMessage(c, text)));
    // PO 30.11.2026 (043): after delivery the customer is asked to rate the order — one tap
    if (ev.type === "status" && ev.status === "DELIVERED" && !toStaff) {
      const stars = { inline_keyboard: [[1, 2, 3, 4, 5].map((n) => ({ text: "★".repeat(n), callback_data: `rate:${orderId}:${n}` }))] };
      await Promise.all(info.chats.map((c) => sendMessage(c, t("feedback.tgAsk", { code }), stars)));
    }
  } catch (e) {
    console.warn("telegram notify failed:", (e as Error).message);
  }
}
