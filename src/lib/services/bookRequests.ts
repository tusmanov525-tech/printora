import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { bookInput, insertBook } from "@/lib/services/books";
import { filesMessageLink, sendMessage } from "@/lib/services/telegram";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

/**
 * Book requests (PO 13.11.2026): a customer sends a PDF to the bot; PRINTORA staff accept it — creating that
 * customer's private book — or reject it with a reason. The PDF stays in Telegram (only its file id is stored).
 */
export type RequestStatus = "NEW" | "ACCEPTED" | "REJECTED";
export interface BookRequest {
  id: string; orgId: string; orgName: string; fileName: string | null; fileSize: number | null; comment: string | null;
  /** 015: link to the copy in the PRINTORA files chat (big files never come to the site) */
  filesLink: string | null; inFilesChat: boolean;
  status: RequestStatus; bookId: string | null; bookTitle: string | null; decisionNote: string | null; createdAt: Date; decidedAt: Date | null;
}

export class RequestError extends Error {
  constructor(public code: "not_found" | "decided" | "not_allowed", message: string) { super(message); }
}

export async function listRequests(ctx: Ctx, filter: { status?: RequestStatus } = {}): Promise<BookRequest[]> {
  return withContext(ctx, async (db) => (await db.query(
    `select r.*, g.name as org_name, b.title as book_title from book_requests r
       join organizations g on g.id = r.org_id left join books b on b.id = r.book_id
      where ($1::text is null or r.status = $1) order by (r.status = 'NEW') desc, r.created_at desc limit 200`,
    [filter.status ?? null])).rows.map((r) => ({
      id: r.id, orgId: r.org_id, orgName: r.org_name, fileName: r.file_name ?? null, fileSize: r.file_size ?? null, comment: r.comment ?? null,
      filesLink: filesMessageLink(r.files_chat_id, r.files_message_id), inFilesChat: r.files_message_id != null,
      status: r.status, bookId: r.book_id ?? null, bookTitle: r.book_title ? String(r.book_title).replace(/\s*\(TEST\)$/, "") : null,
      // the staff reason for a rejection is shown to the customer too (they need to know why)
      decisionNote: r.decision_note ?? null, createdAt: r.created_at, decidedAt: r.decided_at ?? null,
    })));
}

export async function countNewRequests(ctx: Ctx): Promise<number> {
  return withContext(ctx, async (db) => (await db.query("select count(*)::int n from book_requests where status = 'NEW'")).rows[0].n);
}

export const acceptInput = bookInput.omit({ orgId: true, isActive: true });
export const rejectInput = z.object({ reason: z.string().trim().min(3, "Sababini yozing (kamida 3 belgi)").max(500) });

async function notifyCustomer(ctx: Ctx, orgId: string, text: string) {
  const chats = await withContext(ctx, async (db) =>
    (await db.query("select distinct chat_id from telegram_links where org_id = $1", [orgId])).rows.map((r) => String(r.chat_id)));
  await Promise.all(chats.map((c) => sendMessage(c, text)));
}

/** Accept: create the customer's private book from the request (same transaction) and mark the request ACCEPTED. */
export async function acceptRequest(ctx: Ctx, id: string, input: z.infer<typeof acceptInput>): Promise<{ bookId: string }> {
  if (ctx.zone !== "internal") throw new RequestError("not_allowed", "Faqat PRINTORA xodimi");
  const r = await withContext(ctx, async (db) => {
    const q = await db.query("select org_id, status from book_requests where id = $1 for update", [id]);
    if (!q.rowCount) throw new RequestError("not_found", "So‘rov topilmadi");
    if (q.rows[0].status !== "NEW") throw new RequestError("decided", "Bu so‘rov allaqachon ko‘rib chiqilgan");
    const orgId = q.rows[0].org_id as string;
    const bookId = await insertBook(db, ctx, { ...input, isActive: true, orgId });
    await db.query("update book_requests set status = 'ACCEPTED', book_id = $2 where id = $1", [id, bookId]);
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, orgId, action: "book_request.accept", entity: "book_request", entityId: id, details: { book_id: bookId } });
    return { bookId, orgId };
  });
  try { await notifyCustomer(ctx, r.orgId, t("requests.tgAccepted", { title: input.title, price: formatUZS(input.price) })); } catch { /* best effort */ }
  return { bookId: r.bookId };
}

export async function rejectRequest(ctx: Ctx, id: string, reason: string): Promise<void> {
  if (ctx.zone !== "internal") throw new RequestError("not_allowed", "Faqat PRINTORA xodimi");
  const orgId = await withContext(ctx, async (db) => {
    const q = await db.query("select org_id, status, file_name from book_requests where id = $1 for update", [id]);
    if (!q.rowCount) throw new RequestError("not_found", "So‘rov topilmadi");
    if (q.rows[0].status !== "NEW") throw new RequestError("decided", "Bu so‘rov allaqachon ko‘rib chiqilgan");
    await db.query("update book_requests set status = 'REJECTED', decision_note = $2 where id = $1", [id, reason]);
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, orgId: q.rows[0].org_id, action: "book_request.reject", entity: "book_request", entityId: id, details: { reason } });
    return q.rows[0].org_id as string;
  });
  try { await notifyCustomer(ctx, orgId, t("requests.tgRejected", { reason })); } catch { /* best effort */ }
}

/** Staff download of the request PDF, fetched from Telegram on demand (the file is not stored by PRINTORA). */
export async function fetchRequestFile(ctx: Ctx, id: string): Promise<{ name: string; body: ArrayBuffer } | null> {
  if (ctx.zone !== "internal") return null;
  const row = await withContext(ctx, async (db) => (await db.query("select tg_file_id, file_name from book_requests where id = $1", [id])).rows[0]);
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!row || !token) return null;
  const f = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(row.tg_file_id)}`).then((x) => x.json());
  if (!f.ok || !f.result?.file_path) return null;
  const file = await fetch(`https://api.telegram.org/file/bot${token}/${f.result.file_path}`);
  if (!file.ok) return null;
  return { name: (row.file_name as string) || "kitob.pdf", body: await file.arrayBuffer() };
}
