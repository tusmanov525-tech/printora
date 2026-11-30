import type { PoolClient } from "pg";
import { withContext, type Ctx } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";

/**
 * 060 (PO 1.12.2026): when an order will be ready. The shop makes about T copies a working day (copies made ready in the last
 * 30 days ÷ the working days, Mon–Sat); the queue ahead and this order take (queue + copies) ÷ T working days; an order not
 * confirmed yet first waits the usual confirming time. No history yet → 3 working days. Always at least 1 working day.
 */
const WORKDAYS_30 = 26;
import { addWorkdays, etaDays, type EtaInputs } from "@/lib/etaMath";
export { addWorkdays, etaDays, DEFAULT_DAYS, type EtaInputs } from "@/lib/etaMath";

export async function etaInputsDb(db: PoolClient, ctx: Ctx): Promise<EtaInputs> {
  const r = (await db.query("select * from production_eta_inputs($1)", [ctx.zone === "internal" ? localTestMode() : null])).rows[0];
  return { queueCopies: Number(r?.queue_copies ?? 0), perDay: Number(r?.ready_copies_30d ?? 0) / WORKDAYS_30, confirmHours: r?.confirm_hours != null ? Number(r.confirm_hours) : null };
}

/** the estimate for a cart / a new order (not confirmed yet) */
export async function estimateReady(ctx: Ctx, copies: number, today: string): Promise<string> {
  return withContext(ctx, async (db) => addWorkdays(today, etaDays(await etaInputsDb(db, ctx), copies, false)));
}
