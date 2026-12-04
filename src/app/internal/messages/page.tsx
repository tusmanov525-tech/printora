import Link from "next/link";
import Icon from "@/components/Icon";
import MessagesPanel from "./MessagesPanel";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getMessagesAdmin } from "@/lib/services/messages";
import { getOwnerReportSettings } from "@/lib/services/ownerReport";
import OwnerReportCard from "./OwnerReportCard";
import TermReminderCard from "./TermReminderCard";
import PayReminderCard from "./PayReminderCard";
import { getPayReminderAdmin } from "@/lib/services/payReminders";
import StatementCard from "./StatementCard";
import { getStatementSettings } from "@/lib/services/monthlyStatements";
import { getTermSettings, termStats } from "@/lib/services/termReminders";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** PO 14.11.2026: messages to customers through the Telegram bot — managed by the admin. */
type Tab = "send" | "auto" | "term" | "pay" | "statement" | "owner" | "history";
/** PO 14.11.2026: messages to customers through the Telegram bot. PO 30.11.2026: «har bir kichik bo‘limcha uchun BUTTONlar» — one part at a time. */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const s = await requireInternal("messages.manage");
  const ctx = { zone: "internal" as const, userId: s.userId };
  const owner = hasPermission(s, "staff.manage");
  const tabs: { k: Tab; icon: string; ok: boolean }[] = [
    { k: "send", icon: "send", ok: true }, { k: "auto", icon: "check", ok: true }, { k: "term", icon: "book", ok: true }, { k: "pay", icon: "wallet", ok: true }, { k: "statement", icon: "wallet", ok: true },
    { k: "owner", icon: "chart", ok: owner }, { k: "history", icon: "inbox", ok: true },
  ];
  const asked = (await searchParams).tab;
  const tab: Tab = tabs.find((x) => x.k === asked && x.ok)?.k ?? "send";
  const m = await getMessagesAdmin(ctx);
  return (
    <>
      <div className="page-head"><div><h1>{t("msg.title")}</h1><div className="muted small">{t("msg.subtitle")}</div></div></div>
      {!m.configured && <div className="alert info">{t("msg.notConfigured")}</div>}
      <div className="staff-tabs msg-tabs" role="tablist">
        {tabs.filter((x) => x.ok).map((x) => (
          <Link key={x.k} role="tab" aria-selected={tab === x.k} className={`tab-btn${tab === x.k ? " active" : ""}`} href={x.k === "send" ? "/internal/messages" : `/internal/messages?tab=${x.k}`}>
            <Icon name={x.icon} size={18} />{t(`msg.tabs.${x.k}`)}</Link>
        ))}
      </div>
      {tab === "owner" && <OwnerReportCard s={await getOwnerReportSettings(ctx)} />}
      {/* 053 (PO 30.11.2026) */}
      {tab === "statement" && <StatementCard {...await getStatementSettings(ctx)} />}
      {tab === "pay" && <PayReminderCard {...await getPayReminderAdmin(ctx)} />}
      {tab === "term" && <TermReminderCard s={await getTermSettings(ctx)} stats={await termStats(ctx)} />}
      {(tab === "send" || tab === "auto") && <MessagesPanel auto={m.auto} customers={m.customers} part={tab === "send" ? "manual" : "auto"} />}
      {tab === "history" && (m.history.length === 0 ? <div className="card muted">{t("msg.historyEmpty")}</div> : (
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
      ))}
    </>
  );
}
