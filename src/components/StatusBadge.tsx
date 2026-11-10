import { t } from "@/i18n";
const CLS: Record<string, string> = { NEW: "st-new", CONFIRMED: "st-conf", PRINTING: "st-print", READY: "st-ready", DELIVERED: "st-done", CANCELLED: "st-cancel" };
export default function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${CLS[status] ?? ""}`}>{t(`orders.statusLabels.${status}`)}</span>;
}
