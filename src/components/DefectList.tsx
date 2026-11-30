"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import type { Defect } from "@/lib/services/defects";

/** 051: the spoiled copies of an order; a wrong record is voided with a reason (the delete right) */
export default function DefectList({ rows, canVoid }: { rows: Defect[]; canVoid: boolean }) {
  const router = useRouter();
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function doVoid() {
    if (!voiding) return;
    const r = await callApi("/api/v1/internal/defects", { action: "void", id: voiding.id, reason: voiding.reason });
    if (!r.ok) return setError(r.error.message);
    setVoiding(null); setError(null); router.refresh();
  }
  if (!rows.length) return null;
  const total = rows.filter((r) => !r.voidedAt).reduce((s, r) => s + r.costTiyin, 0);
  return (
    <div className="defect-list">
      <h3>{t("defect.title")} · {formatUZS(total)}</h3>
      {error && <div className="alert error" role="alert">{error}</div>}
      <ul>{rows.map((r) => (
        <li key={r.id} className={r.voidedAt ? "voided" : ""}>
          <strong>{r.qty} {t("defect.pcs")}</strong> · {r.title} · {t(`pay.stage.${r.stage}`)} · {formatUZS(r.costTiyin)}
          <div className="small muted">«{r.reason}» — {r.by ?? "—"}, {formatDateTime(r.at)}{r.voidedAt ? ` · ${t("fin.voided")}: ${r.voidReason}` : ""}</div>
          {canVoid && !r.voidedAt && (voiding?.id === r.id
            ? <span className="defect-void"><input autoFocus placeholder={t("defect.voidPh")} value={voiding.reason} onChange={(e) => setVoiding({ id: r.id, reason: e.target.value })} />
                <button type="button" className="btn small danger" disabled={voiding.reason.trim().length < 3} onClick={doVoid}>{t("defect.void")}</button>
                <button type="button" className="btn small secondary" onClick={() => setVoiding(null)}>{t("defect.cancel")}</button></span>
            : <button type="button" className="link-btn small" onClick={() => setVoiding({ id: r.id, reason: "" })}>{t("defect.void")}</button>)}
        </li>
      ))}</ul>
    </div>
  );
}
