import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { formatUZS } from "@/lib/money";
import { customerStatement, type Statement } from "@/lib/services/statement";
import { monthEnd, monthName } from "@/lib/services/salesReport";
import { sendMessage, telegramConfigured } from "@/lib/services/telegram";
import { nowTashkent, todayTashkent } from "@/lib/services/messages";
import { t } from "@/i18n";

/**
 * 061 (PO 02.12.2026): on the 1st (from 09:00) each customer with Telegram gets the month that ended in short — debt at the
 * start, books taken, paid, debt at the end — and a link to its full statement (akt sverka). Nothing for a customer with no
 * orders, payments or debt. Once a month; switched on in «Xabarlar».
 */
export const prevMonthOf = (ymd: string) => { const [y, m] = ymd.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

export function statementSummaryText(st: Statement, month: string, link: string): string {
  const orders = st.lines.filter((l) => l.kind === "ORDER");
  const L = (k: string, p: Record<string, string | number> = {}) => t(`mstmt.${k}`, p);
  return [
    L("tgTitle", { org: st.org.name.replace(/\s*\(TEST\)$/, ""), m: `${monthName(Number(month.slice(5, 7)))} ${month.slice(0, 4)}` }),
    L("tgOpening", { sum: formatUZS(st.openingTiyin) }),
    L("tgOrders", { n: orders.length, sum: formatUZS(st.billedTiyin) }),
    L("tgPaid", { sum: formatUZS(st.paidTiyin) }),
    st.closingTiyin >= 0 ? L("tgClosing", { sum: formatUZS(st.closingTiyin) }) : L("tgOver", { sum: formatUZS(-st.closingTiyin) }),
    L("tgLink"), link,
  ].join("\n");
}

export async function runMonthlyStatements(at: { date: string; time: string } = { date: todayTashkent(), time: nowTashkent() }): Promise<{ customers: number; failed: number } | null> {
  if (!telegramConfigured() || !at.date.endsWith("-01") || at.time < "09:00") return null;
  const month = prevMonthOf(at.date);
  const isTest = localTestMode();
  const rows = await withContext({ zone: "cron" }, async (db) =>
    (await db.query("select * from monthly_statement_start($1::date, $2)", [`${month}-01`, isTest])).rows as { owner_id: string; org_id: string; org_name: string; chat_id: string }[]);
  if (!rows.length) return null;
  const ctx: Ctx = { zone: "internal", userId: rows[0].owner_id };
  const [y, m] = month.split("-").map(Number);
  const range = { from: `${month}-01`, to: monthEnd(y, m) };
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const byOrg = new Map<string, string[]>();
  for (const r of rows) byOrg.set(r.org_id, [...(byOrg.get(r.org_id) ?? []), String(r.chat_id)]);
  let customers = 0, failed = 0;
  for (const [orgId, chats] of byOrg) {
    try {
      const st = await customerStatement(ctx, orgId, range);
      if (!st || (st.lines.length === 0 && st.openingTiyin === 0 && st.closingTiyin === 0)) continue; // nothing happened, nothing owed
      const text = statementSummaryText(st, month, `${base}/statement/${orgId}?from=${range.from}&to=${range.to}`);
      customers++;
      for (const c of [...new Set(chats)]) if (!(await sendMessage(c, text))) failed++;
    } catch (e) { failed++; console.warn("monthly statement failed:", (e as Error).message); }
  }
  await withContext({ zone: "cron" }, (db) => db.query("select monthly_statement_finish($1::date, $2, $3, $4)", [`${month}-01`, isTest, customers, failed]));
  return { customers, failed };
}

export async function getStatementSettings(ctx: Ctx): Promise<{ isEnabled: boolean; runs: { month: string; recipients: number; failed: number; at: string }[] }> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => ({
    isEnabled: (await db.query("select is_enabled from monthly_statement_settings where id = 1")).rows[0]?.is_enabled ?? false,
    runs: (await db.query("select to_char(month, 'YYYY-MM') as m, recipients, failed, created_at from monthly_statement_runs where is_test = $1 order by month desc limit 12", [localTestMode()])).rows
      .map((r) => ({ month: r.m, recipients: r.recipients, failed: r.failed, at: new Date(r.created_at).toISOString() })),
  }));
}
export async function saveStatementSettings(ctx: Ctx, isEnabled: boolean): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    await db.query("update monthly_statement_settings set is_enabled = $1, updated_by = $2, updated_at = now() where id = 1", [isEnabled, ctx.userId]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "telegram.monthly_statement", entity: "monthly_statement_settings", entityId: "1", details: { is_enabled: isEnabled } });
  });
}
