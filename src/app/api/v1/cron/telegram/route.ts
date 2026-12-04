import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runDailyMessages } from "@/lib/services/messages";
import { runOwnerReport } from "@/lib/services/ownerReport";
import { runSalaryAccrual } from "@/lib/services/payroll";
import { runLatePayReprice } from "@/lib/services/payTerms";
import { runTermReminders } from "@/lib/services/termReminders";
import { runMonthlyStatements } from "@/lib/services/monthlyStatements";
import { runPayReminders } from "@/lib/services/payReminders";

/**
 * Scheduler entry (PO 14.11.2026; 021: every 15 minutes): sends automatic Telegram messages whose time has come. Called by the
 * host's scheduler (Vercel Cron sends "Authorization: Bearer <CRON_SECRET>"; on a server — a cron job with the
 * same header). Without CRON_SECRET configured the endpoint does not exist. Calling it twice a day sends nothing twice.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new NextResponse(null, { status: 404 });
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new NextResponse(null, { status: 401 });
  const salaries = await runSalaryAccrual(); // 035: fixed monthly salaries on the 1st — once a month
  const repriced = await runLatePayReprice(); // 048 (PO 30.11.2026): late «Tez to‘lov» → the nasiya price
  const sent = await runDailyMessages();
  const termReminders = await runTermReminders(); // 053 (PO 30.11.2026): before a new school term
  const statements = await runMonthlyStatements(); // 061 (PO 02.12.2026): on the 1st, each customer's month in short
  const payReminders = await runPayReminders(); // 072 (PO 04.12.2026): the bot reminds about debts (10 days after delivery)
  const ownerReport = await runOwnerReport(); // 033 (PO 27.11.2026): the Owner's evening report
  return NextResponse.json({ ok: true, sent, ownerReport, salaries, repriced, termReminders, statements, payReminders });
}
