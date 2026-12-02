import { t } from "@/i18n";

/** 070: a contract's state for a badge — cancelled, past its term, not yet in force, or in force */
export function contractState(c: { cancelledAt: string | null; signedOn: string; validUntil: string }, today: string): { cls: string; label: string } {
  if (c.cancelledAt) return { cls: "ctr-off", label: t("ctr.cancelled") };
  if (c.validUntil < today) return { cls: "ctr-old", label: t("ctr.expired") };
  if (c.signedOn > today) return { cls: "ctr-old", label: t("ctr.notYet") };
  return { cls: "ctr-active", label: t("ctr.active") };
}
