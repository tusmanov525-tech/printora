"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

type Row = { itemId: string; name: string; unit: string; buy: number; lastPriceTiyin: number | null; supplierId: string | null };
/** 058: tick materials of the plan and make an order to a supplier */
export default function OrderForm({ rows, suppliers }: { rows: Row[]; suppliers: { id: string; name: string }[] }) {
  const router = useRouter();
  const som = (x: number | null) => (x == null ? "" : String(Math.round(x / 100)));
  const [pick, setPick] = useState<Record<string, { on: boolean; qty: string; price: string }>>(
    Object.fromEntries(rows.map((r) => [r.itemId, { on: r.buy > 0, qty: String(r.buy || ""), price: som(r.lastPriceTiyin) }])));
  const first = (rows.find((r) => r.buy > 0 && r.supplierId) ?? rows.find((r) => r.supplierId))?.supplierId ?? "";
  const [supplierId, setSupplierId] = useState(first);
  const [newSupplier, setNewSupplier] = useState("");
  const [expectedOn, setExpectedOn] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = rows.filter((r) => pick[r.itemId]?.on);
  async function save() {
    setBusy(true); setError(null);
    const r = await callApi("/api/v1/internal/purchase-orders", { action: "create", ...(supplierId ? { supplierId } : { newSupplier }), expectedOn, note,
      lines: chosen.map((x) => ({ itemId: x.itemId, qty: pick[x.itemId].qty, price: pick[x.itemId].price })) });
    setBusy(false);
    if (!r.ok) return setError([r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · "));
    router.push("/internal/purchase-orders");
  }
  if (!open) return <button type="button" className="btn" disabled={!rows.length} onClick={() => setOpen(true)}>🛒 {t("po.make")}</button>;
  return (
    <section className="card po-form">
      <h2 style={{ marginTop: 0 }}>{t("po.make")}</h2>
      <table className="stack po-lines"><thead><tr><th /><th>{t("plan.item")}</th><th>{t("po.qty")}</th><th>{t("po.price")}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.itemId}>
            <td><input type="checkbox" checked={pick[r.itemId].on} onChange={(e) => setPick({ ...pick, [r.itemId]: { ...pick[r.itemId], on: e.target.checked } })} aria-label={r.name} /></td>
            <td data-label={t("plan.item")}>{r.name}</td>
            <td data-label={t("po.qty")}><input inputMode="decimal" style={{ width: 90 }} value={pick[r.itemId].qty} onChange={(e) => setPick({ ...pick, [r.itemId]: { ...pick[r.itemId], qty: e.target.value } })} /> {r.unit}</td>
            <td data-label={t("po.price")}><input inputMode="decimal" style={{ width: 110 }} value={pick[r.itemId].price} onChange={(e) => setPick({ ...pick, [r.itemId]: { ...pick[r.itemId], price: e.target.value } })} /> {t("po.perUnit", { unit: r.unit })}</td>
          </tr>
        ))}</tbody></table>
      <div className="po-head-fields">
        <label className="field"><span>{t("po.supplier")}</span>
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{t("po.newSupplier")}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
        {!supplierId && <label className="field"><span>{t("po.newSupplierName")}</span><input value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} /></label>}
        <label className="field"><span>{t("po.expected")}</span><input type="date" value={expectedOn} onChange={(e) => setExpectedOn(e.target.value)} /></label>
        <label className="field grow"><span>{t("po.note")}</span><input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="status-buttons">
        <button type="button" className="btn" disabled={busy || !chosen.length || (!supplierId && newSupplier.trim().length < 2)} onClick={save}>{busy ? "…" : t("po.create", { n: chosen.length })}</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setOpen(false)}>{t("po.cancel")}</button>
      </div>
    </section>
  );
}
