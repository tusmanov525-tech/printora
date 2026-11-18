"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { BookFormat, PaperType } from "@/lib/services/paper";

type Row = { id?: string; name: string; itemId: string; surcharge: string; isActive: boolean; formatId: string };
const toRow = (p: PaperType): Row => ({ id: p.id, name: p.name, itemId: p.itemId ?? "", surcharge: String(p.surchargePerPageTiyin / 100), isActive: p.isActive, formatId: p.formatId });

/** PO 19.11.2026 (026): paper types — the customer chooses one; a dearer one adds «+X so‘m per page». */
export default function PaperTypesEditor({ papers, formats, covers, materials, canManage }: { papers: PaperType[]; formats: BookFormat[]; covers: { id: string; name: string; priceTiyin: number | null }[]; materials: { id: string; name: string; unit: string }[]; canManage: boolean }) {
  const [fmt, setFmt] = useState(Object.fromEntries(formats.map((f) => [f.id, { pct: String(f.pricePct), active: f.isActive, cover: f.coverItemId ?? "" }])));
  const coverField = (f: BookFormat) => (
    <div className="field"><label htmlFor={`fc-${f.id}`}>{t("fmt.cover")}</label>
      <select id={`fc-${f.id}`} value={fmt[f.id].cover} disabled={!canManage} onChange={(e) => setFmt({ ...fmt, [f.id]: { ...fmt[f.id], cover: e.target.value } })}>
        <option value="">{t("fmt.noCover")}</option>
        {covers.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.priceTiyin != null ? formatUZS(c.priceTiyin) : t("fmt.noPrice")}</option>)}
      </select>
      {fmt[f.id].cover && covers.find((c) => c.id === fmt[f.id].cover)?.priceTiyin == null && <span className="hint owed">{t("fmt.coverNoPrice")}</span>}
    </div>
  );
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
      <h3 style={{ marginBottom: 6 }}>{t("fmt.title")}</h3>
      <p className="small muted" style={{ marginTop: 0 }}>{t("fmt.hint")}</p>
      <div className="paper-rows">
        {formats.map((f) => (
          <div key={f.id} className={`paper-row fmt-row${fmt[f.id].active ? "" : " muted"}`}>
            <div><strong className="fmt-code">{f.code}</strong> {f.isDefault && <span className="badge ok">{t("paper.default")}</span>}</div>
            {f.isDefault ? <>
              <div className="small muted">{t("fmt.a4Fixed")}</div>
              {coverField(f)}
              <div className="paper-actions">{canManage && <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "setFormat", id: f.id, pricePct: 100, isActive: true, coverItemId: fmt[f.id].cover })}>{t("books.save")}</button>}</div>
            </> : <>
              <div className="field"><label htmlFor={`fm-${f.id}`}>{t("fmt.pct")}</label>
                <input id={`fm-${f.id}`} type="text" inputMode="numeric" value={fmt[f.id].pct} disabled={!canManage}
                  onChange={(e) => setFmt({ ...fmt, [f.id]: { ...fmt[f.id], pct: e.target.value } })} />
                <span className="hint">{t("fmt.example", { pct: fmt[f.id].pct || "0", sum: formatUZS(Math.round((3_500_000 * (Number(fmt[f.id].pct) || 0)) / 100 / 100) * 100) })}</span></div>
              {coverField(f)}
              <div className="paper-actions">
                {canManage && <label className="switch"><input type="checkbox" checked={fmt[f.id].active} onChange={(e) => setFmt({ ...fmt, [f.id]: { ...fmt[f.id], active: e.target.checked } })} /><span>{t("paper.active")}</span></label>}
                {canManage && <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "setFormat", id: f.id, pricePct: fmt[f.id].pct, isActive: fmt[f.id].active, coverItemId: fmt[f.id].cover })}>{t("books.save")}</button>}
              </div>
              {fmt[f.id].active && !papers.some((p) => p.formatId === f.id && p.isActive) && <div className="small owed" style={{ gridColumn: "1 / -1" }}>{t("fmt.needPaper", { code: f.code })}</div>}
            </>}
          </div>
        ))}
      </div>
      <h3 style={{ marginBottom: 6 }}>{t("paper.title")}</h3>
      {rows.length === 0 && <p className="muted">{t("paper.empty")}</p>}
      <div className="paper-rows">
        {rows.map((r, k) => {
          const p = papers.find((x) => x.id === r.id);
          return (
            <div key={r.id ?? "new" + k} className={`paper-row${r.isActive ? "" : " muted"}`}>
              <div className="field"><label htmlFor={`pt-f${k}`}>{t("fmt.label")}</label>
                <select id={`pt-f${k}`} value={r.formatId} disabled={!canManage} onChange={(e) => set(k, { formatId: e.target.value })}>
                  {formats.map((f) => <option key={f.id} value={f.id}>{f.code}</option>)}
                </select></div>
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
                  onClick={() => send({ action: "save", id: r.id, name: r.name, formatId: r.formatId, itemId: r.itemId, surchargePerPage: r.surcharge || "0", isActive: r.isActive })}>{t("books.save")}</button>}
              </div>
            </div>
          );
        })}
      </div>
      {canManage && !rows.some((r) => !r.id) && <button type="button" className="btn secondary" onClick={() => setRows([...rows, { name: "", itemId: "", surcharge: "0", isActive: true, formatId: formats.find((f) => f.isDefault)?.id ?? formats[0]?.id ?? "" }])}>+ {t("paper.add")}</button>}
    </section>
  );
}
