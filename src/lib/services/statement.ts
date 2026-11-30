import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { DEBT_STATUSES } from "@/lib/services/payments";

/**
 * PO 30.11.2026: «Hisob-kitob varag‘i» (akt sverka) — for one customer and a period: the debt at the start, every order
 * (by the day it was placed; only orders PRINTORA confirmed count, same rule as «Mijozlar qarzi»), every payment
 * (by its payment date; voided ones are left out), and the debt at the end. Staff see any customer, a customer only itself (RLS).
 */
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().startsWith(s));
export const statementInput = z.object({ from: ymd, to: ymd }).refine((x) => x.from <= x.to, { message: "Boshlanish sanasi oxirgi sanadan keyin bo‘lmasin", path: ["from"] });

export interface StatementLine { date: string; kind: "ORDER" | "PAYMENT" | "ADVANCE" | "REFUND" | "CREDIT"; ref: string; orderId: string; copies: number | null; method: string | null; debitTiyin: number; creditTiyin: number; balanceTiyin: number }
export interface Statement {
  org: { id: string; name: string; prefix: string; phone: string | null; address: string | null };
  from: string; to: string; openingTiyin: number; billedTiyin: number; paidTiyin: number; closingTiyin: number; lines: StatementLine[];
}

export async function customerStatement(ctx: Ctx, orgId: string, period: { from: string; to: string }): Promise<Statement | null> {
  const { from, to } = statementInput.parse(period);
  if (ctx.zone === "workspace" && ctx.orgId !== orgId) return null;
  if (ctx.zone !== "workspace" && ctx.zone !== "internal") return null;
  return withContext(ctx, async (db) => {
    const g = (await db.query("select id, name, order_prefix, contact_phone, address, is_test from organizations where id = $1", [orgId])).rows[0];
    if (!g || (ctx.zone === "internal" && g.is_test !== localTestMode())) return null;
    const orders = (await db.query(
      `select o.id, o.org_number, o.total_tiyin,
              (select coalesce(sum(quantity), 0) from order_items i where i.order_id = o.id)::int as copies,
              to_char((o.created_at at time zone 'Asia/Tashkent')::date, 'YYYY-MM-DD') as d
         from orders o where o.org_id = $1 and o.status = any($2::text[])`, [orgId, DEBT_STATUSES])).rows;
    const pays = (await db.query(
      `select p.order_id, o.org_number, p.amount_tiyin, p.method, to_char(p.paid_on, 'YYYY-MM-DD') as d
         from payments p join orders o on o.id = p.order_id
        where p.org_id = $1 and p.voided_at is null and o.status = any($2::text[]) and p.method <> 'ADVANCE'`, [orgId, DEBT_STATUSES])).rows;
    // 054: the advance itself is what came in (or went back); paying an order from it moves no money
    const adv = (await db.query(
      "select id, kind, amount_tiyin, method, to_char(paid_on, 'YYYY-MM-DD') as d from customer_advances where org_id = $1 and voided_at is null", [orgId])).rows;
    const all: Omit<StatementLine, "balanceTiyin">[] = [
      ...orders.map((o) => ({ date: o.d, kind: "ORDER" as const, ref: orderCode(g.order_prefix, o.org_number), orderId: o.id, copies: o.copies, method: null, debitTiyin: Number(o.total_tiyin), creditTiyin: 0 })),
      ...pays.map((p) => ({ date: p.d, kind: "PAYMENT" as const, ref: orderCode(g.order_prefix, p.org_number), orderId: p.order_id, copies: null, method: p.method, debitTiyin: 0, creditTiyin: Number(p.amount_tiyin) })),
      ...adv.map((v) => ({ date: v.d, kind: (v.kind === "IN" ? "ADVANCE" : v.kind === "CREDIT" ? "CREDIT" : "REFUND") as "ADVANCE" | "REFUND" | "CREDIT", ref: "", orderId: "", copies: null, method: v.method,
        debitTiyin: v.kind === "REFUND" ? Number(v.amount_tiyin) : 0, creditTiyin: v.kind === "REFUND" ? 0 : Number(v.amount_tiyin) })), // 056: CREDIT = compensation
    ];
    const opening = all.filter((l) => l.date < from).reduce((s, l) => s + l.debitTiyin - l.creditTiyin, 0);
    const inside = all.filter((l) => l.date >= from && l.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? a.ref.localeCompare(b.ref) : a.kind === "ORDER" ? -1 : 1));
    let bal = opening;
    const lines = inside.map((l) => ({ ...l, balanceTiyin: (bal += l.debitTiyin - l.creditTiyin) }));
    const billed = inside.reduce((s, l) => s + l.debitTiyin, 0);
    const paid = inside.reduce((s, l) => s + l.creditTiyin, 0);
    return {
      org: { id: g.id, name: g.name, prefix: g.order_prefix, phone: g.contact_phone ?? null, address: g.address ?? null },
      from, to, openingTiyin: opening, billedTiyin: billed, paidTiyin: paid, closingTiyin: opening + billed - paid, lines,
    };
  });
}

/** The default period: from the 1st of this month (Tashkent) to today. */
export function defaultPeriod(today: string): { from: string; to: string } { return { from: today.slice(0, 8) + "01", to: today }; }
