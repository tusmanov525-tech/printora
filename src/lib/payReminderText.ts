import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

/** 072: the reminder text (pure — also the preview on the settings card) */
export type Line = { code: string; kind: string; dueOn: string; remainingTiyin: number };
export function payReminderText(r: { orgName: string; lead: string; lines: Line[]; today: string }): string {
  const days = (d: string) => Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(r.today + "T00:00:00Z")) / 86_400_000);
  const rows = r.lines.map((l) => {
    const left = days(l.dueOn);
    const when = left > 0 ? t("prem.tgLeft", { n: left }) : left === 0 ? t("prem.tgToday") : t("prem.tgLate", { n: -left });
    return t("prem.tgLine", { code: l.code, sum: formatUZS(l.remainingTiyin), due: formatDate(l.dueOn), when });
  });
  const total = r.lines.reduce((s, l) => s + l.remainingTiyin, 0);
  return [t("prem.tgHello", { org: r.orgName.replace(/\s*\(TEST\)$/, "") }), r.lead, "", ...rows,
    ...(r.lines.length > 1 ? ["", t("prem.tgTotal", { sum: formatUZS(total) })] : []), "", t("prem.tgThanks")].join("\n");
}

