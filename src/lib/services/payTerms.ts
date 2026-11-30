import { withContext } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";
import { orderCode } from "@/lib/orderNumber";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { todayTashkent } from "@/lib/services/messages";
import { t } from "@/i18n";

/**
 * 048 (PO 30.11.2026, «A variant»): a customer chose «Tez to‘lov» but did not pay in full within the days after receiving
 * the books → the order moves to the nasiya price (by the database, once) and the customer is told in Telegram.
 * Called by the scheduled job; safe to call any number of times.
 */
export async function runLatePayReprice(today: string = todayTashkent()): Promise<{ orders: number }> {
  const rows = await withContext({ zone: "cron" }, async (db) =>
    (await db.query("select * from reprice_late_fast_orders($1::date, $2)", [today, localTestMode()])).rows);
  const orders = new Set(rows.map((r) => r.order_id as string));
  if (telegramConfigured()) {
    const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    for (const r of rows) {
      if (r.chat_id == null) continue;
      const text = t("term.tgRepriced", { code: orderCode(r.order_prefix, r.org_number), due: formatDate(r.due), old: formatUZS(Number(r.old_total)), now: formatUZS(Number(r.new_total)) })
        + `\n${base}/workspace/orders/${r.order_id}`;
      try { await sendMessage(String(r.chat_id), text); } catch (e) { console.warn("reprice notify failed:", (e as Error).message); }
    }
  }
  return { orders: orders.size };
}
