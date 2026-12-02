"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import Icon from "@/components/Icon";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { BookCost, Material, PayLine } from "@/lib/services/bookCost";

const fq = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(x).replace(/ /g, " ");
const money = (tiyin: number) => formatUZS(Math.round(tiyin));

/** PO 19.11.2026 (025): what goes into this book and what one copy costs PRINTORA. */
export default function RecipePanel({ bookId, pages, priceTiyin, cost, materials, otherBooks, canEdit }: {
  bookId: string; pages: number | null; priceTiyin: number; cost: BookCost & { pay: PayLine[]; payTiyin: number; totalTiyin: number }; materials: Material[]; otherBooks: { id: string; title: string; lines: number }[]; canEdit: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [add, setAdd] = useState({ itemId: "", factor: "1" });
  const [factors, setFactors] = useState<Record<string, string>>({});
  const [from, setFrom] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);
  async function send(body: Record<string, unknown>, ok?: (d: Record<string, unknown>) => string, after?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/recipe", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: ok ? ok(r.data) : t("books.saved") });
    after?.();
    router.refresh();
  }
  const used = new Set(cost.lines.map((l) => l.itemId));
  const free = materials.filter((m) => m.isActive && !m.isPaper && !used.has(m.id));
  // PO 02.12.2026: one copy = materials + production pay
  const profit = priceTiyin - cost.totalTiyin;
  const known = cost.lines.length > 0 || cost.pay.length > 0;
  const rule = (basis: string | null, y: number | null, unit: string) =>
    basis && y != null ? `1 ${unit} ≈ ${fq(y)} ${t(basis === "PAGE" ? "wh.pages" : "wh.books")}` : t("cost.perBookPlain");

  return (
    <section className="card cost-card">
      <div className="card-head"><h2>{t("cost.title")}</h2></div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      <div className="cost-kpis">
        <div><span className="small muted">{t("cost.cost")}</span><strong className="cost-big">{known ? money(cost.totalTiyin) : "—"}</strong>
          {known && <span className="small muted">{t("cost.split", { m: money(cost.costTiyin), p: money(cost.payTiyin) })}</span>}</div>
        <div><span className="small muted">{t("cost.price")}</span><strong>{money(priceTiyin)}</strong></div>
        <div><span className="small muted">{profit < 0 ? t("fin.loss") : t("fin.profit")}</span>
          <strong className={profit < 0 ? "owed" : "ok-text"}>{known ? `${money(Math.abs(profit))}${priceTiyin ? ` · ${Math.round((profit / priceTiyin) * 100)}%` : ""}` : "—"}</strong></div>
      </div>
      {cost.missing.includes("pages") && <div className="alert dev">{t("cost.noPages")}</div>}
      {cost.missing.includes("price") && <div className="alert dev">{t("cost.noPrice")} <Link href="/internal/warehouse">{t("wh.title")} →</Link></div>}
      {pages && <p className="small muted" style={{ marginTop: 0 }}>{t("cost.pages", { n: pages })}</p>}

      {cost.lines.length === 0 ? <p className="muted">{t("cost.empty")}</p> : (
        <div className="table-wrap"><table className="stack stack-title">
          <thead><tr><th>{t("wh.name")}</th><th>{t("cost.rule")}</th><th className="num">{t("cost.perBook")}</th><th className="num">{t("cost.unitPrice")}</th><th className="num">{t("cost.sum")}</th><th /></tr></thead>
          <tbody>{cost.lines.map((l) => (
            <tr key={l.id}>
              <td data-label={t("wh.name")}>{l.paper && <span className="badge ok">{t("paper.label")}</span>} <strong>{l.name}</strong>
                {l.paper ? <div className="small muted">{t("paper.costNote")}</div> : canEdit ? <span className="cost-factor"> × <input type="text" inputMode="decimal" aria-label={t("cost.factor")} value={factors[l.id] ?? String(l.factor)}
                  onChange={(e) => setFactors({ ...factors, [l.id]: e.target.value })} />
                  {factors[l.id] !== undefined && factors[l.id] !== String(l.factor) &&
                    <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "setFactor", id: l.id, factor: factors[l.id] }, undefined, () => setFactors({}))}>{t("books.save")}</button>}</span>
                  : l.factor !== 1 && <span className="small muted"> × {fq(l.factor)}</span>}</td>
              <td data-label={t("cost.rule")} className="small muted">{l.paper ? (l.sheets != null ? t("cost.paperRule", { sheets: l.sheets, unit: l.unit, per: fq(l.sheetsPerUnit ?? 1) }) : t("cost.perBookPlain")) : rule(l.basis, l.yieldQty, l.unit)}</td>
              <td data-label={t("cost.perBook")} className="num">{l.perBook != null ? `${fq(l.perBook)} ${l.unit}` : "—"}</td>
              <td data-label={t("cost.unitPrice")} className="num small">{l.unitPriceTiyin != null ? `${money(l.unitPriceTiyin)} / ${l.unit}` : <span className="owed">{t("cost.noPriceShort")}</span>}</td>
              <td data-label={t("cost.sum")} className="num"><strong>{l.costTiyin != null ? money(l.costTiyin) : "—"}</strong></td>
              <td className="col-actions">{canEdit && !l.paper && <button type="button" className="icon-btn" title={t("cost.remove")} aria-label={t("cost.remove")} disabled={busy}
                onClick={() => send({ action: "removeLine", id: l.id })}><Icon name="trash" size={16} /></button>}</td>
            </tr>))}</tbody>
          <tfoot><tr><td colSpan={4}>{t("cost.materialsTotal")}</td><td className="num">{money(cost.costTiyin)}</td><td /></tr></tfoot>
        </table></div>
      )}

      <h3 className="cost-sub">{t("cost.payTitle")}</h3>
      {cost.pay.length === 0 ? <p className="small muted">{t("cost.payNone")} <Link href="/internal/payroll">{t("pay.nav")} →</Link></p> : (
        <div className="table-wrap"><table className="stack stack-title">
          <thead><tr><th>{t("cost.payStage")}</th><th className="num">{t("cost.perBook")}</th><th className="num">{t("cost.unitPrice")}</th><th className="num">{t("cost.sum")}</th></tr></thead>
          <tbody>{cost.pay.map((p) => (
            <tr key={p.stage}>
              <td data-label={t("cost.payStage")}><strong>{t(`pay.stage.${p.stage}`)}</strong></td>
              <td data-label={t("cost.perBook")} className="num">{p.perPage ? t("cost.payPages", { n: p.qty }) : t("cost.payCopy")}</td>
              <td data-label={t("cost.unitPrice")} className="num small">{money(p.rateTiyin)} / {p.perPage ? t("cost.payPage") : t("cost.payCopyUnit")}</td>
              <td data-label={t("cost.sum")} className="num"><strong>{money(p.costTiyin)}</strong></td>
            </tr>))}</tbody>
          <tfoot><tr><td colSpan={3}>{t("cost.payTotal")}</td><td className="num">{money(cost.payTiyin)}</td></tr></tfoot>
        </table></div>
      )}
      {known && <p className="cost-grand"><span>{t("cost.total")}</span><strong>{money(cost.totalTiyin)}</strong></p>}

      {canEdit && (<>
        <div className="cost-add">
          <select aria-label={t("cost.addMaterial")} value={add.itemId} onChange={(e) => setAdd({ ...add, itemId: e.target.value })}>
            <option value="">{free.length ? t("cost.chooseMaterial") : t("cost.noMaterials")}</option>
            {free.map((m) => <option key={m.id} value={m.id}>{m.name}{m.basis && m.yieldQty ? ` (1 ${m.unit} ≈ ${fq(m.yieldQty)} ${t(m.basis === "PAGE" ? "wh.pages" : "wh.books")})` : ""}</option>)}
          </select>
          <label className="small">× <input type="text" inputMode="decimal" aria-label={t("cost.factor")} value={add.factor} onChange={(e) => setAdd({ ...add, factor: e.target.value })} /></label>
          <button type="button" className="btn small" disabled={busy || !add.itemId} onClick={() => send({ action: "addLine", bookId, ...add }, undefined, () => setAdd({ itemId: "", factor: "1" }))}>+ {t("cost.addMaterial")}</button>
        </div>
        <p className="small muted">{t("cost.factorHint")} <Link href="/internal/warehouse">{t("cost.rulesWhere")}</Link></p>
        <div className="cost-copy">
          {otherBooks.length > 0 && <>
            <select aria-label={t("cost.copyFrom")} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">{t("cost.copyFrom")}</option>
              {otherBooks.map((b) => <option key={b.id} value={b.id}>{b.title} ({b.lines})</option>)}
            </select>
            <button type="button" className="btn small secondary" disabled={busy || !from} onClick={() => send({ action: "copyFrom", bookId, fromBookId: from }, undefined, () => setFrom(""))}>{t("cost.copy")}</button>
          </>}
          {cost.lines.length > 0 && (!confirmAll
            ? <button type="button" className="btn small secondary" onClick={() => setConfirmAll(true)}>{t("cost.applyAll")}</button>
            : <span className="fin-void"><span className="small">{t("cost.applyAllConfirm")}</span>
                <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "applyToAll", fromBookId: bookId }, (d) => t("cost.appliedTo", { n: Number(d.books ?? 0) }), () => setConfirmAll(false))}>{t("cost.applyAllYes")}</button>
                <button type="button" className="btn small secondary" onClick={() => setConfirmAll(false)}>{t("orders.cancelBack")}</button></span>)}
        </div>
      </>)}
    </section>
  );
}
