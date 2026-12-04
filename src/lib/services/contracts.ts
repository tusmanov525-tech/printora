import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

/**
 * 070 (PO 02.12.2026): «Shartnoma» with a customer — one common text (the Owner edits it), the customer's requisites,
 * the date and a number in order. The number and the text are put by the database; a contract is never changed, only
 * cancelled. PRINTORA staff see all; a customer only its own (RLS).
 */
export interface ContractRow {
  id: string; orgId: string; number: string; signedOn: string; validUntil: string; buyerName: string;
  createdAt: string; createdByName: string | null; cancelledAt: string | null; cancelReason: string | null; active: boolean;
  /** 071: the customer's «Tasdiqlayman» */
  acceptedAt: string | null; acceptedByName: string | null; acceptedVia: "CABINET" | "TELEGRAM" | null;
}
export interface Contract extends ContractRow {
  buyerInn: string | null; buyerDirector: string | null; buyerAddress: string | null; buyerPhone: string | null;
  buyerAccount: string | null; buyerBank: string | null; buyerMfo: string | null; body: string;
}
export interface ContractPrefill {
  buyerName: string; buyerInn: string; buyerDirector: string; buyerAddress: string; buyerPhone: string;
  buyerAccount: string; buyerBank: string; buyerMfo: string;
}

const opt = (max: number) => z.string().trim().max(max).transform((v) => v.replace(/\s+/g, " ") || null);
const digits = (n: number, msg: string) => z.string().transform((v) => v.replace(/\s/g, "")).refine((v) => v === "" || new RegExp(`^[0-9]{${n}}$`).test(v), msg)
  .transform((v) => v || null);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana noto‘g‘ri");

export const contractInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"), orgId: z.string().uuid(), signedOn: ymd, validUntil: ymd,
    buyerName: z.string().trim().min(2, "Tashkilot nomini yozing").max(200).transform((v) => v.replace(/\s+/g, " ")),
    buyerInn: digits(9, "STIR 9 ta raqam bo‘ladi"), buyerDirector: opt(120), buyerAddress: opt(300), buyerPhone: opt(40),
    buyerAccount: digits(20, "Hisob raqami 20 ta raqam bo‘ladi"), buyerBank: opt(150), buyerMfo: digits(5, "MFO 5 ta raqam bo‘ladi"),
  }),
  z.object({ action: z.literal("cancel"), id: z.string().uuid(), reason: z.string().trim().min(3, "Sababini yozing").max(300) }),
  z.object({ action: z.literal("template"), body: z.string().transform((v) => v.replace(/\r\n/g, "\n").trim()).pipe(z.string().min(50, "Matn juda qisqa").max(20000, "Matn juda uzun")) }),
]);
export type ContractInput = z.infer<typeof contractInput>;

export const contractNumber = (year: number, seq: number) => `${year}/${String(seq).padStart(3, "0")}`;
/** the default term: to the end of the year it is signed in */
export const defaultValidUntil = (signedOn: string) => `${signedOn.slice(0, 4)}-12-31`;

const COLS = `c.id, c.org_id, c.year, c.seq, to_char(c.signed_on, 'YYYY-MM-DD') as signed_on, to_char(c.valid_until, 'YYYY-MM-DD') as valid_until,
  c.buyer_name, c.created_at, u.full_name as created_by_name, c.cancelled_at, c.cancel_reason,
  c.accepted_at, c.accepted_via, (select a.full_name from users a where a.id = c.accepted_by) as accepted_by_name`;
function row(r: Record<string, unknown>, today: string): ContractRow {
  return {
    id: r.id as string, orgId: r.org_id as string, number: contractNumber(Number(r.year), Number(r.seq)),
    signedOn: r.signed_on as string, validUntil: r.valid_until as string, buyerName: r.buyer_name as string,
    createdAt: new Date(r.created_at as string).toISOString(), createdByName: (r.created_by_name as string) ?? null,
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at as string).toISOString() : null, cancelReason: (r.cancel_reason as string) ?? null,
    active: !r.cancelled_at && (r.valid_until as string) >= today && (r.signed_on as string) <= today,
    acceptedAt: r.accepted_at ? new Date(r.accepted_at as string).toISOString() : null, acceptedByName: (r.accepted_by_name as string) ?? null,
    acceptedVia: (r.accepted_via as "CABINET" | "TELEGRAM") ?? null,
  };
}

export async function listContracts(ctx: Ctx, orgId: string, today: string): Promise<ContractRow[]> {
  return withContext(ctx, async (db) => (await db.query(
    `select ${COLS} from contracts c left join users u on u.id = c.created_by where c.org_id = $1 order by c.signed_on desc, c.seq desc`, [orgId],
  )).rows.map((r) => row(r, today)));
}

export async function getContract(ctx: Ctx, id: string, today: string): Promise<Contract | null> {
  return withContext(ctx, async (db) => {
    const r = (await db.query(
      `select ${COLS}, c.buyer_inn, c.buyer_director, c.buyer_address, c.buyer_phone, c.buyer_account, c.buyer_bank, c.buyer_mfo, c.body
         from contracts c left join users u on u.id = c.created_by where c.id = $1`, [id])).rows[0];
    if (!r) return null;
    return {
      ...row(r, today), buyerInn: r.buyer_inn, buyerDirector: r.buyer_director, buyerAddress: r.buyer_address, buyerPhone: r.buyer_phone,
      buyerAccount: r.buyer_account, buyerBank: r.buyer_bank, buyerMfo: r.buyer_mfo, body: r.body,
    };
  });
}

/** the form starts from the customer card and from the last contract's requisites (STIR, bank …) */
export async function contractPrefill(ctx: Ctx, orgId: string): Promise<ContractPrefill | null> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => {
    const o = (await db.query("select name, contact_phone, address from organizations where id = $1", [orgId])).rows[0];
    if (!o) return null;
    const last = (await db.query("select * from contracts where org_id = $1 order by created_at desc limit 1", [orgId])).rows[0];
    const phone = o.contact_phone ? String(o.contact_phone) : "";
    return {
      buyerName: last?.buyer_name ?? String(o.name).replace(/\s*\(TEST\)$/, ""), buyerInn: last?.buyer_inn ?? "", buyerDirector: last?.buyer_director ?? "",
      buyerAddress: last?.buyer_address ?? o.address ?? "", buyerPhone: last?.buyer_phone ?? phone,
      buyerAccount: last?.buyer_account ?? "", buyerBank: last?.buyer_bank ?? "", buyerMfo: last?.buyer_mfo ?? "",
    };
  });
}

export async function getTemplate(ctx: Ctx): Promise<{ body: string; updatedAt: string }> {
  return withContext(ctx, async (db) => {
    const r = (await db.query("select body, updated_at from contract_template where id = 1")).rows[0];
    return { body: r?.body ?? "", updatedAt: r ? new Date(r.updated_at).toISOString() : "" };
  });
}

/** create / cancel / change the common text. The caller checks the rights (the text: the Owner only). */
export async function applyContract(ctx: Ctx, a: ContractInput, today: string): Promise<{ id?: string; number?: string }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  const userId = ctx.userId;
  return withContext(ctx, async (db) => {
    if (a.action === "template") {
      const old = (await db.query("select length(body) as n from contract_template where id = 1")).rows[0];
      await db.query("update contract_template set body = $1, updated_by = $2, updated_at = now() where id = 1", [a.body, userId]);
      await audit(db, { zone: "internal", actorUserId: userId, action: "contract.template", entity: "contract_template", entityId: "1",
        details: { old_length: old ? Number(old.n) : null, new_length: a.body.length } });
      return {};
    }
    if (a.action === "cancel") {
      const c = (await db.query("select org_id, year, seq, cancelled_at from contracts where id = $1 for update", [a.id])).rows[0];
      if (!c) throw new Error("Shartnoma topilmadi");
      if (c.cancelled_at) throw new Error("Shartnoma allaqachon bekor qilingan");
      await db.query("update contracts set cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 where id = $1", [a.id, userId, a.reason]);
      await audit(db, { zone: "internal", actorUserId: userId, orgId: c.org_id, action: "contract.cancel", entity: "contracts", entityId: a.id,
        details: { number: contractNumber(c.year, c.seq), reason: a.reason } });
      return { id: a.id };
    }
    if (a.signedOn > today) throw new Error("Shartnoma sanasi kelajakda bo‘lmaydi");
    if (a.signedOn < `${Number(today.slice(0, 4)) - 1}-01-01`) throw new Error("Shartnoma sanasi juda eski");
    if (a.validUntil < a.signedOn) throw new Error("Amal qilish muddati shartnoma sanasidan oldin bo‘lmaydi");
    if (a.validUntil > `${Number(a.signedOn.slice(0, 4)) + 5}-${a.signedOn.slice(5)}`) throw new Error("Muddat 5 yildan oshmaydi");
    const r = (await db.query(
      `insert into contracts(org_id, signed_on, valid_until, buyer_name, buyer_inn, buyer_director, buyer_address, buyer_phone, buyer_account, buyer_bank, buyer_mfo, created_by)
       values ($1, $2::date, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id, year, seq`,
      [a.orgId, a.signedOn, a.validUntil, a.buyerName, a.buyerInn, a.buyerDirector, a.buyerAddress, a.buyerPhone, a.buyerAccount, a.buyerBank, a.buyerMfo, userId])).rows[0];
    const number = contractNumber(r.year, r.seq);
    await audit(db, { zone: "internal", actorUserId: userId, orgId: a.orgId, action: "contract.create", entity: "contracts", entityId: r.id,
      details: { number, signed_on: a.signedOn, valid_until: a.validUntil } });
    return { id: r.id, number };
  });
}

/**
 * 071 (PO 04.12.2026): a contract that waits for the customer's «Tasdiqlayman» — not cancelled, not accepted, not past its term.
 * While there is one, the customer cannot place a new order (customers without a contract are not affected).
 */
export async function pendingContract(ctx: Ctx, orgId: string, today: string): Promise<ContractRow | null> {
  return withContext(ctx, async (db) => {
    const r = (await db.query(
      `select ${COLS} from contracts c left join users u on u.id = c.created_by
        where c.org_id = $1 and c.cancelled_at is null and c.accepted_at is null and c.valid_until >= $2::date
        order by c.signed_on, c.seq limit 1`, [orgId, today])).rows[0];
    return r ? row(r, today) : null;
  });
}

export type AcceptResult = "ok" | "already" | "cancelled" | "denied";
/** the customer accepts in the cabinet */
export async function acceptContract(ctx: Ctx, id: string): Promise<AcceptResult> {
  if (ctx.zone !== "workspace" || !ctx.userId || !ctx.orgId) throw new Error("customer only");
  const r = await withContext(ctx, async (db) => {
    const x = (await db.query("select contract_accept_cabinet($1) as r", [id])).rows[0].r as AcceptResult;
    if (x === "ok") await audit(db, { zone: "workspace", actorUserId: ctx.userId, orgId: ctx.orgId, action: "contract.accept", entity: "contracts", entityId: id, details: { via: "CABINET" } });
    return x;
  });
  if (r === "ok") await tellStaffAccepted(id);
  return r;
}

/** the customer presses «✅ Tasdiqlayman» under the bot's message */
export async function acceptFromTelegram(chatId: number, id: string): Promise<AcceptResult> {
  const r = await withContext({ zone: "auth" }, async (db) => (await db.query("select contract_accept_telegram($1, $2) as r", [chatId, id])).rows[0].r as AcceptResult);
  if (r === "ok") await tellStaffAccepted(id);
  return r;
}

const base = () => (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/** after a contract is made: the customer's linked Telegram chats get it with a «✅ Tasdiqlayman» button. Never throws. */
export async function sendContractToCustomer(ctx: Ctx, id: string): Promise<number> {
  if (!telegramConfigured()) return 0;
  try {
    const { chats, c } = await withContext(ctx, async (db) => ({
      chats: (await db.query("select contract_customer_chats($1) as c", [id])).rows.map((x) => String(x.c)),
      c: (await db.query("select year, seq, signed_on::text as d from contracts where id = $1", [id])).rows[0],
    }));
    if (!c) return 0;
    const text = t("ctr.tgSend", { n: contractNumber(c.year, c.seq), d: formatDate(c.d), url: `${base()}/contract/${id}` });
    const kb = { inline_keyboard: [[{ text: t("ctr.tgButton"), callback_data: `ctr:${id}` }]] };
    await Promise.all(chats.map((ch) => sendMessage(ch, text, kb)));
    return chats.length;
  } catch (e) { console.warn("contract notify failed:", (e as Error).message); return 0; }
}

/** who made the contract hears that the customer accepted it (best effort) */
async function tellStaffAccepted(id: string): Promise<void> {
  if (!telegramConfigured()) return;
  try {
    const rows = await withContext({ zone: "auth" }, async (db) => (await db.query("select * from contract_accepted_notice($1)", [id])).rows);
    for (const r of rows) await sendMessage(String(r.chat_id), t("ctr.tgStaffAccepted", { n: contractNumber(r.year, r.seq), org: r.buyer_name, url: `${base()}/internal/customers/${r.org_id}` }));
  } catch (e) { console.warn("contract accepted notify failed:", (e as Error).message); }
}
