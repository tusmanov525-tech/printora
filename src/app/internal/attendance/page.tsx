import Link from "next/link";
import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { dayBoard, monthSheet } from "@/lib/services/attendance";
import { todayYmd } from "@/lib/services/finance";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import AttendanceBoard from "./AttendanceBoard";

export const dynamic = "force-dynamic";
/** 055 (PO 30.11.2026): «Davomat» — today (who came, when, late) and the month. */
export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ d?: string; tab?: string }> }) {
  const s = await requireInternal("payroll.view");
  const ctx = { zone: "internal" as const, userId: s.userId };
  const sp = await searchParams;
  const today = todayYmd();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") && sp.d! <= today ? sp.d! : today;
  const tab = sp.tab === "month" ? "month" : "day";
  const prev = new Date(Date.parse(date + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  const next = new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  const day = tab === "day" ? await dayBoard(ctx, date) : null;
  const month = tab === "month" ? await monthSheet(ctx, date.slice(0, 7)) : null;
  const came = day ? day.rows.filter((r) => r.checkIn).length : 0;
  const late = day ? day.rows.filter((r) => r.late).length : 0;
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="check" size={26} />{t("att.title")}</h1><div className="muted small">{t("att.subtitle")}</div></div></div>
      <div className="staff-tabs" role="tablist">
        <Link role="tab" aria-selected={tab === "day"} className={`tab-btn${tab === "day" ? " active" : ""}`} href={`/internal/attendance?d=${date}`}>{t("att.tabDay")}</Link>
        <Link role="tab" aria-selected={tab === "month"} className={`tab-btn${tab === "month" ? " active" : ""}`} href={`/internal/attendance?tab=month&d=${date}`}>{t("att.tabMonth")}</Link>
      </div>
      {day && (<>
        <div className="att-nav">
          <Link className="btn small secondary" href={`/internal/attendance?d=${prev}`}>←</Link>
          <strong>{formatDate(date)}{date === today ? ` · ${t("att.today")}` : ""}</strong>
          {next <= today && <Link className="btn small secondary" href={`/internal/attendance?d=${next}`}>→</Link>}
          <span className="small muted">{t("att.summary", { c: came, n: day.rows.length, l: late, s: day.settings.workStart })}</span>
        </div>
        <AttendanceBoard date={date} rows={day.rows} settings={day.settings} canEdit={hasPermission(s, "payroll.manage")} />
      </>)}
      {month && (
        <div className="table-wrap card"><table className="stack stack-title">
          <thead><tr><th>{t("staff.colName")}</th><th className="num">{t("att.days")}</th><th className="num">{t("att.hours")}</th><th className="num">{t("att.lateN")}</th><th className="num">{t("att.openN")}</th></tr></thead>
          <tbody>{month.map((r) => (
            <tr key={r.userId}><td data-label={t("staff.colName")}><strong>{r.name}</strong></td><td data-label={t("att.days")} className="num">{r.days}</td>
              <td data-label={t("att.hours")} className="num">{r.hours}</td><td data-label={t("att.lateN")} className={`num${r.late ? " owed" : ""}`}>{r.late}</td>
              <td data-label={t("att.openN")} className="num">{r.open || "—"}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="small muted">{t("att.rule")}</p>
    </>
  );
}
