"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { PaperType } from "@/lib/services/paper";

type Row = { id?: string; name: string; itemId: string; surcharge: string; isActive: boolean };
const toRow = (p: PaperType): Row => ({ id: p.id, name: p.name, itemId: p.itemId ?? "", surcharge: String(p.surchargePerPageTiyin / 100), isActive: p.isActive });

/** PO 19.11.2026 (026): paper types — the customer chooses one; a dearer one adds «+X so‘m per page». */
export default function PaperTypesEditor({ papers, materials, canManage }: { papers: PaperType[]; materials: { id: string; name: string; unit: string }[]; canManage: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(papers.map(toRow));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const set = (k: number, patch: Partial<Row>) => setRows(rows.map((r, i) => (i === k ? { ...r, ...patch } : r)));
  async function send(body: Record<string, unknown>) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/paper", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    router.refresh();
  }
  const example = (s: string) => { const v = Number(String(s).replace(",", ".")); return Number.isFinite(v) && v > 0 ? t("paper.example", { sum: formatUZS(Math.round(v * 100 * 100)) }) : t("paper.noExtra"); };
  return (
    <section className="card paper-card">
      <h2>{t("paper.title")}</h2>
      <p className="small muted" style={{ marginTop: 0 }}>{t("paper.hint")}</p>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {rows.length === 0 && <p className="muted">{t("paper.empty")}</p>}
      <div className="paper-rows">
        {rows.map((r, k) => {
          const p = papers.find((x) => x.id === r.id);
          return (
            <div key={r.id ?? "new" + k} className={`paper-row${r.isActive ? "" : " muted"}`}>
              <div className="field"><label htmlFor={`pt-n${k}`}>{t("paper.name")}</label>
                <input id={`pt-n${k}`} type="text" maxLength={80} placeholder={t("paper.namePh")} value={r.name} disabled={!canManage} onChange={(e) => set(k, { name: e.target.value })} /></div>
              <div className="field"><label htmlFor={`pt-s${k}`}>{t("paper.surcharge")}</label>
                <input id={`pt-s${k}`} type="text" inputMode="decimal" value={r.surcharge} disabled={!canManage} onChange={(e) => set(k, { surcharge: e.target.value })} />
                <span className="hint">{example(r.surcharge)}</span></div>
              <div className="field"><label htmlFor={`pt-i${k}`}>{t("paper.item")}</label>
                <select id={`pt-i${k}`} value={r.itemId} disabled={!canManage} onChange={(e) => set(k, { itemId: e.target.value })}>
                  <option value="">{t("paper.noItem")}</option>
                  {materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
                </select></div>
              <div className="paper-actions">
                {p?.isDefault ? <span className="badge ok">{t("paper.default")}</span>
                  : r.id && canManage && r.isActive && <button type="button" className="btn small secondary" disabled={busy} onClick={() => send({ action: "setDefault", id: r.id })}>{t("paper.makeDefault")}</button>}
                {canManage && <label className="switch"><input type="checkbox" checked={r.isActive} disabled={p?.isDefault} onChange={(e) => set(k, { isActive: e.target.checked })} /><span>{t("paper.active")}</span></label>}
                {canManage && <button type="button" className="btn small" disabled={busy || r.name.trim().length < 2}
                  onClick={() => send({ action: "save", id: r.id, name: r.name, itemId: r.itemId, surchargePerPage: r.surcharge || "0", isActive: r.isActive })}>{t("books.save")}</button>}
              </div>
            </div>
          );
        })}
      </div>
      {canManage && !rows.some((r) => !r.id) && <button type="button" className="btn secondary" onClick={() => setRows([...rows, { name: "", itemId: "", surcharge: "0", isActive: true }])}>+ {t("paper.add")}</button>}
    </section>
  );
}
