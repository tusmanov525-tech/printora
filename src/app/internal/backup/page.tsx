import Icon from "@/components/Icon";
import { requireInternal } from "@/lib/auth/server";
import { getBackupStatus } from "@/lib/services/backup";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** 034 (PO 27.11.2026): «Zaxira nusxa» — the Owner only: download one now; the nightly ones go to the Owner's Telegram. */
export default async function BackupPage() {
  const s = await requireInternal("staff.manage");
  const st = await getBackupStatus({ zone: "internal", userId: s.userId });
  const mb = (b: number | null) => (b == null ? "—" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="inbox" size={26} />{t("backup.title")}</h1><div className="muted small">{t("backup.subtitle")}</div></div></div>
      {!st.passwordSet && <div className="alert error">{t("backup.noPassword")}</div>}
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("backup.nowTitle")}</h2>
        <p className="small muted" style={{ marginTop: -6 }}>{t("backup.nowHint")}</p>
        {st.passwordSet ? <a className="btn" href="/api/v1/internal/backup">{t("backup.now")}</a> : <button className="btn" disabled>{t("backup.now")}</button>}
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("backup.nightTitle")}</h2>
        <p className="small muted" style={{ marginTop: -6 }}>{t("backup.nightHint")}</p>
        {!st.telegram && <div className="alert info">{t("msg.notConfigured")}</div>}
        {st.runs.length === 0 ? <p className="muted" style={{ marginBottom: 0 }}>{t("backup.noRuns")}</p> : (
          <div className="table-wrap"><table className="stack">
            <thead><tr><th>{t("fin.date")}</th><th>{t("backup.size")}</th><th>{t("backup.result")}</th></tr></thead>
            <tbody>{st.runs.map((r) => (
              <tr key={r.date}>
                <td data-label={t("fin.date")}>{formatDate(r.date)}</td>
                <td data-label={t("backup.size")}>{mb(r.bytes)}</td>
                <td data-label={t("backup.result")}>{r.recipients == null ? <span className="muted">…</span>
                  : r.recipients === 0 ? <span className="owed">{t("backup.noChat")}</span>
                  : r.failed ? <span className="owed">{t("backup.failed")}</span> : <span className="ok-text">✓ {t("backup.sent")}</span>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{t("backup.restoreTitle")}</h2>
        <p className="small" style={{ margin: 0 }}>{t("backup.restoreHint")}</p>
      </section>
    </>
  );
}
