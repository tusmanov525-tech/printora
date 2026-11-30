import MessagesPanel from "./MessagesPanel";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getMessagesAdmin } from "@/lib/services/messages";
import { getOwnerReportSettings } from "@/lib/services/ownerReport";
import OwnerReportCard from "./OwnerReportCard";
import TermReminderCard from "./TermReminderCard";
import { getTermSettings, termStats } from "@/lib/services/termReminders";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 14.11.2026: messages to customers through the Telegram bot — managed by the admin. */
export default async function MessagesPage() {
  const s = await requireInternal("messages.manage");
  const m = await getMessagesAdmin({ zone: "internal", userId: s.userId });
  const owner = hasPermission(s, "staff.manage") ? await getOwnerReportSettings({ zone: "internal", userId: s.userId }) : null;
  return (
    <>
      <div className="page-head"><div><h1>{t("msg.title")}</h1><div className="muted small">{t("msg.subtitle")}</div></div></div>
      {!m.configured && <div className="alert info">{t("msg.notConfigured")}</div>}
      {owner && <OwnerReportCard s={owner} />}
      {/* 053 (PO 30.11.2026) */}
      <TermReminderCard s={await getTermSettings({ zone: "internal", userId: s.userId })} stats={await termStats({ zone: "internal", userId: s.userId })} />
      {hasPermission(s, "messages.manage")
        ? <MessagesPanel auto={m.auto} customers={m.customers} />
        : <div className="alert info">{t("common.denied")}</div>}
      <h2 style={{ marginTop: 24 }}>{t("msg.history")}</h2>
      {m.history.length === 0 ? <div className="card muted">{t("msg.historyEmpty")}</div> : (
        <div className="table-wrap">
          <table className="stack">
            <thead><tr><th>{t("orders.date")}</th><th>{t("msg.type")}</th><th>{t("msg.text")}</th><th className="num">{t("msg.recipients")}</th></tr></thead>
            <tbody>
              {m.history.map((b) => (
                <tr key={b.id}>
                  <td data-label={t("orders.date")} className="small nowrap">{formatDateTime(b.createdAt)}</td>
                  <td data-label={t("msg.type")}>{t(`msg.kinds.${b.kind}`)}{b.by && <div className="small muted">{b.by}</div>}</td>
                  <td data-label={t("msg.text")} className="small note-text">{b.body}</td>
                  <td data-label={t("msg.recipients")} className="num">{b.recipients}{b.failed > 0 && <div className="small owed">{t("msg.failedN", { n: b.failed })}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
