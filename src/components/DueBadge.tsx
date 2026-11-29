import { daysLeft, dueLevel } from "@/lib/due";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

/** 042: «Muddati: 05.12.2026 · 2 kun qoldi» — yellow when 2 days or fewer, red when late (not for finished orders) */
export default function DueBadge({ due, done = false, short = false }: { due: string | null; done?: boolean; short?: boolean }) {
  if (!due) return null;
  const d = daysLeft(due);
  const level = done ? "ok" : dueLevel(d);
  const left = done ? "" : d < 0 ? t("due.late", { n: -d }) : d === 0 ? t("due.today") : d === 1 ? t("due.tomorrow") : t("due.left", { n: d });
  return <span className={`due-badge due-${level}`}>{short ? "" : `${t("due.label")}: `}{formatDate(due)}{left && ` · ${left}`}</span>;
}
