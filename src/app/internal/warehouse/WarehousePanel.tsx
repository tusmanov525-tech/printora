"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import Icon from "@/components/Icon";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { WarehouseData, WhItem, WhMove } from "@/lib/services/warehouse";

const fq = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(x).replace(/ /g, " ");
type Act = { type: "in" | "out" | "count" | "edit"; item: WhItem } | { type: "add" } | null;

/** PO 18.11.2026 (023): «Ombor» — stock list with arrival / use / count buttons, and the movement history. */
export default function WarehousePanel({ data, canManage, canFinance, today, canDelete = canManage }: { data: WarehouseData; canManage: boolean; canFinance: boolean; today: string; canDelete?: boolean }) {
  const router = useRouter();
  const books = data.kind === "BOOK";
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [act, setAct] = useState<Act>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [fin, setFin] = useState(false);
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);
  const set = (k: string, v: string) => setF({ ...f, [k]: v });

  const open = (a: Act) => {
    setAct(a); setMsg(null); setFin(false);
    if (!a) return;
    if (a.type === "add") setF({ name: "", unit: "", minQty: "0", bookId: "" });
    else if (a.type === "edit") setF({ name: a.item.name, unit: a.item.unit, minQty: String(a.item.minQty), isActive: a.item.isActive ? "1" : "", basis: a.item.basis ?? "", yieldQty: a.item.yieldQty != null ? String(a.item.yieldQty) : "", sheets: a.item.sheetsPerUnit != null ? String(a.item.sheetsPerUnit) : "" });
    else setF({ qty: "", date: today, note: "", supplierId: "", newName: "", newPhone: "", cost: "", orderCode: "", counted: "", account: "CASH", categoryId: "" });
  };
  async function send(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/warehouse", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    after?.();
    router.refresh();
  }
  function submit() {
    if (!act) return;
    const done = () => setAct(null);
    if (act.type === "add") return books ? send({ action: "addBook", bookId: f.bookId, minQty: f.minQty || "0" }, done)
      : send({ action: "addMaterial", name: f.name, unit: f.unit, minQty: f.minQty || "0" }, done);
    const id = act.item.id;
    if (act.type === "edit") return send({ action: "editItem", id, minQty: f.minQty || "0", isActive: !!f.isActive,
      ...(books ? {} : { name: f.name, unit: f.unit, usageBasis: f.basis, usageYield: f.basis ? f.yieldQty : undefined, sheetsPerUnit: f.sheets ?? "" }) }, done);
    if (act.type === "in") return send({ action: "in", itemId: id, qty: f.qty, date: f.date, note: f.note || undefined,
      supplierId: f.supplierId && f.supplierId !== "new" ? f.supplierId : undefined,
      newSupplier: f.supplierId === "new" ? { name: f.newName, phone: f.newPhone || undefined } : undefined,
      cost: f.cost || undefined, toFinance: fin ? { account: f.account, categoryId: f.categoryId } : undefined }, done);
    if (act.type === "out") return send({ action: "out", itemId: id, qty: f.qty, date: f.date, orderCode: f.orderCode || undefined, note: f.note || undefined }, done);
    return send({ action: "count", itemId: id, counted: f.counted, expected: String(act.item.stock), date: f.date, note: f.note }, done);
  }

  const field = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={`wh-${k}`}>{label}</label>
      <input id={`wh-${k}`} type="text" value={f[k] ?? ""} onChange={(e) => set(k, e.target.value)} {...props} /></div>
  );
  const unitOf = (i: WhItem) => i.unit;
  const form = act && (
    <section className="card fin-form">
      <h2>{act.type === "add" ? t(books ? "wh.addBook" : "wh.addMaterial") : `${t(`wh.act.${act.type}`)}: ${act.item.name}`}</h2>
      {act.type !== "add" && act.type !== "edit" && <p className="small muted" style={{ marginTop: 0 }}>{t("wh.nowInStock", { n: fq(act.item.stock), unit: unitOf(act.item) })}</p>}
      <div className="fin-form-row">
        {(act.type === "add" || act.type === "edit") && !books && <>{field("name", t("wh.name"), { placeholder: t("wh.namePh"), maxLength: 120 })}{field("unit", t("wh.unit"), { placeholder: t("wh.unitPh"), maxLength: 20 })}</>}
        {act.type === "add" && books && (
          <div className="field"><label htmlFor="wh-book">{t("wh.book")}</label>
            <select id="wh-book" value={f.bookId} onChange={(e) => set("bookId", e.target.value)}>
              <option value="">{t("wh.chooseBook")}</option>
              {data.books.map((b) => <option key={b.id} value={b.id}>{b.title} · {b.subject}</option>)}
            </select></div>
        )}
        {(act.type === "add" || act.type === "edit") && field("minQty", t("wh.minQty"), { inputMode: "decimal" })}
        {(act.type === "in" || act.type === "out") && field("qty", `${t("wh.qty")} (${unitOf(act.item)})`, { inputMode: "decimal", autoFocus: true })}
        {act.type === "count" && field("counted", `${t("wh.counted")} (${unitOf(act.item)})`, { inputMode: "decimal", autoFocus: true })}
        {act.type !== "add" && act.type !== "edit" && field("date", t("fin.date"), { type: "date", max: today })}
        {act.type === "in" && (
          <div className="field"><label htmlFor="wh-sup">{t("wh.supplier")}</label>
            <select id="wh-sup" value={f.supplierId} onChange={(e) => set("supplierId", e.target.value)}>
              <option value="">{t(books ? "wh.supplierNoneBook" : "wh.chooseSupplier")}</option>
              {data.suppliers.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              <option value="new">+ {t("wh.newSupplier")}</option>
            </select></div>
        )}
        {act.type === "in" && f.supplierId === "new" && <>{field("newName", t("wh.supplierName"), { maxLength: 120, placeholder: t("wh.supplierPh") })}{field("newPhone", t("admin.customers.phone"), { type: "tel", maxLength: 30, placeholder: "90 123 45 67" })}</>}
        {act.type === "in" && field("cost", t(books ? "wh.costOptional" : "wh.costRequired"), { inputMode: "decimal", placeholder: "0" })}
        {act.type === "out" && field("orderCode", t("wh.order"), { placeholder: "ILM-000008", maxLength: 20 })}
      </div>
      {act.type === "edit" && !books && (
        <div className="wh-fin">
          <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>{t("wh.rule")}</div>
          <div className="wh-rule">
            <span>1 {act.item.unit} ≈</span>
            <select aria-label={t("wh.rule")} value={f.basis} onChange={(e) => set("basis", e.target.value)}>
              <option value="">{t("wh.ruleNone")}</option>
              <option value="PAGE">{t("wh.rulePage")}</option>
              <option value="BOOK">{t("wh.ruleBook")}</option>
            </select>
            {f.basis && <input type="text" inputMode="decimal" aria-label={t("wh.ruleYield")} placeholder={f.basis === "PAGE" ? "10000" : "250"} value={f.yieldQty} onChange={(e) => set("yieldQty", e.target.value)} />}
            {f.basis && <span>{t(f.basis === "PAGE" ? "wh.pages" : "wh.books")}</span>}
          </div>
          <p className="small muted" style={{ margin: "6px 0 0" }}>{t("wh.ruleHint")}</p>
          <div className="wh-rule" style={{ marginTop: 10 }}>
            <span>{t("wh.sheetsLabel", { unit: act.item.unit })}</span>
            <input type="text" inputMode="numeric" aria-label={t("wh.sheetsLabel", { unit: act.item.unit })} placeholder="500" value={f.sheets ?? ""} onChange={(e) => set("sheets", e.target.value)} />
            <span>{t("wh.sheetsWord")}</span>
          </div>
          <p className="small muted" style={{ margin: "6px 0 0" }}>{t("wh.sheetsHint")}</p>
        </div>
      )}
      {act.type === "edit" && (
        <label className="switch"><input type="checkbox" checked={!!f.isActive} onChange={(e) => set("isActive", e.target.checked ? "1" : "")} /><span>{t("wh.active")}</span></label>
      )}
      {act.type !== "add" && act.type !== "edit" && field("note", act.type === "count" ? t("wh.countReason") : t("fin.note"), { maxLength: 500, placeholder: t(`wh.notePh.${act.type}`) })}
      {act.type === "in" && (
        <div className="wh-fin">
          {canFinance && <label className="switch"><input type="checkbox" checked={fin} onChange={(e) => setFin(e.target.checked)} /><span>{t("wh.toFinance")}</span></label>}
          {!fin && f.cost.trim() !== "" && <p className="small" style={{ margin: "6px 0 0" }}>{t("wh.willBeDebt", { who: f.supplierId === "new" ? (f.newName || "…") : (data.suppliers.find((x) => x.id === f.supplierId)?.name ?? "…") })}</p>}
          {canFinance && fin && (
            <div className="fin-form-row">
              <div className="field"><label htmlFor="wh-acc">{t("fin.paidFrom")}</label>
                <select id="wh-acc" value={f.account} onChange={(e) => set("account", e.target.value)}>
                  {(["CASH", "BANK", "CARD"] as const).map((a) => <option key={a} value={a}>{t(`fin.acc.${a}`)}</option>)}
                </select></div>
              <div className="field"><label htmlFor="wh-cat">{t("fin.category")}</label>
                <select id="wh-cat" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                  <option value="">{t("fin.chooseCategory")}</option>
                  {data.expenseCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></div>
            </div>
          )}
        </div>
      )}
      <div className="status-buttons">
        <button type="button" className="btn" disabled={busy} onClick={submit}>{busy ? "…" : t("books.save")}</button>
        <button type="button" className="btn secondary" onClick={() => setAct(null)}>{t("orders.cancelBack")}</button>
      </div>
    </section>
  );

  const moveWhat = (m: WhMove) => {
    const parts: React.ReactNode[] = [];
    if (m.supplier) parts.push(m.supplier);
    if (m.costTiyin) parts.push(formatUZS(m.costTiyin));
    if (m.orderCode && m.orderId) parts.push(<Link key="o" href={`/internal/orders/${m.orderId}`}>{m.orderCode}</Link>);
    if (m.kind === "ADJUST" && m.counted != null) parts.push(t("wh.countedWas", { n: fq(m.counted) }));
    if (m.financeEntryId) parts.push(<span key="f" className="badge ok">{t("wh.inFinance")}</span>);
    if (m.onCredit) parts.push(<Link key="c" href="/internal/warehouse?tab=debts" className="badge danger-soft">{t("wh.onCredit")}</Link>);
    if (m.note) parts.push(m.note);
    return parts.map((p, i) => <span key={i}>{i > 0 && " · "}{p}</span>);
  };
  const signed = (m: WhMove) => (m.kind === "IN" ? "+" : m.kind === "OUT" ? "−" : m.qty > 0 ? "+" : "−") + fq(Math.abs(m.qty));

  return (
    <>
      <p className="small muted" style={{ marginTop: -6 }}>{t(books ? "wh.hintBooks" : "wh.hintMaterials")}</p>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {canManage && act?.type !== "add" && <div className="fin-actions"><button type="button" className="btn" onClick={() => open({ type: "add" })}>+ {t(books ? "wh.addBook" : "wh.addMaterial")}</button></div>}
      {form}

      {data.items.length === 0 ? <div className="card muted">{t(books ? "wh.emptyBooks" : "wh.emptyMaterials")}</div> : (
        <div className="table-wrap"><table className="stack stack-title wh-table">
          <thead><tr><th>{t(books ? "wh.book" : "wh.name")}</th><th className="num">{t("wh.stock")}</th><th className="num">{t("wh.minQty")}</th><th /></tr></thead>
          <tbody>{data.items.map((i) => (
            <tr key={i.id} className={i.isActive ? "" : "muted"}>
              <td data-label={t("wh.name")}><strong>{i.name}</strong>{i.subject && <span className="small muted"> · {i.subject}</span>}
                {!books && (i.basis || i.unitPriceTiyin != null) && <div className="small muted">
                  {i.basis && i.yieldQty != null && <>1 {i.unit} ≈ {fq(i.yieldQty)} {t(i.basis === "PAGE" ? "wh.pages" : "wh.books")}</>}
                  {i.basis && i.unitPriceTiyin != null && " · "}
                  {i.unitPriceTiyin != null && t("wh.lastPrice", { price: formatUZS(Math.round(i.unitPriceTiyin)), unit: i.unit })}
                  {i.sheetsPerUnit != null && ` · 1 ${i.unit} = ${fq(i.sheetsPerUnit)} ${t("wh.sheetsWord")}`}
                </div>}
                {i.low && <span className="badge danger-soft"> {t("wh.low")}</span>}{!i.isActive && <span className="badge"> {t("wh.hidden")}</span>}</td>
              <td data-label={t("wh.stock")} className={`num${i.low ? " owed" : ""}`}><strong>{fq(i.stock)}</strong> {i.unit}</td>
              <td data-label={t("wh.minQty")} className="num small muted">{i.minQty > 0 ? `${fq(i.minQty)} ${i.unit}` : "—"}</td>
              <td className="col-actions">{canManage && (
                <span className="wh-btns">
                  {i.isActive && <button type="button" className="btn small" onClick={() => open({ type: "in", item: i })}>+ {t("wh.act.in")}</button>}
                  <button type="button" className="btn small secondary" disabled={i.stock <= 0} onClick={() => open({ type: "out", item: i })}>− {t("wh.act.out")}</button>
                  <button type="button" className="btn small secondary" onClick={() => open({ type: "count", item: i })}>{t("wh.act.count")}</button>
                  <button type="button" className="icon-btn edit" title={t("wh.act.edit")} aria-label={t("wh.act.edit")} onClick={() => open({ type: "edit", item: i })}><Icon name="edit" size={16} /></button>
                </span>)}</td>
            </tr>))}</tbody>
        </table></div>
      )}

      <h2>{t("wh.history")}</h2>
      {data.moves.length === 0 ? <div className="card muted">{t("fin.empty")}</div> : (
        <div className="table-wrap"><table className="stack stack-title fin-table">
          <thead><tr><th>{t(books ? "wh.book" : "wh.name")}</th><th>{t("fin.date")}</th><th>{t("wh.what")}</th><th className="num">{t("wh.qty")}</th><th>{t("fin.by")}</th><th /></tr></thead>
          <tbody>{data.moves.map((m) => (
            <tr key={m.id} className={m.voidedAt ? "voided" : ""}>
              <td data-label={t("wh.name")}><strong>{m.itemName}</strong> <span className={`badge ${m.kind === "IN" ? "ok" : m.kind === "OUT" ? "" : "test"}`}>{t(`wh.kind.${m.kind}`)}</span></td>
              <td data-label={t("fin.date")} className="nowrap">{formatDate(m.date)}</td>
              <td data-label={t("wh.what")} className="small">{moveWhat(m)}</td>
              <td data-label={t("wh.qty")} className="num"><strong>{signed(m)}</strong> {m.unit}</td>
              <td data-label={t("fin.by")} className="small muted">{m.by}</td>
              <td className="col-actions">{m.voidedAt ? <span className="small muted">{t("fin.voided")}: {m.voidReason}</span> : canDelete && (voiding?.id === m.id
                ? <span className="fin-void">
                    <input type="text" autoFocus maxLength={500} placeholder={t("fin.voidReason")} value={voiding.reason} onChange={(e) => setVoiding({ id: m.id, reason: e.target.value })} />
                    <button type="button" className="btn small danger" disabled={busy || voiding.reason.trim().length < 3} onClick={() => send({ action: "void", id: m.id, reason: voiding.reason }, () => setVoiding(null))}>{t("fin.voidYes")}</button>
                    <button type="button" className="btn small secondary" onClick={() => setVoiding(null)}>{t("orders.cancelBack")}</button>
                  </span>
                : <button type="button" className="icon-btn" title={t("fin.void")} aria-label={t("fin.void")} onClick={() => setVoiding({ id: m.id, reason: "" })}><Icon name="trash" size={16} /></button>)}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </>
  );
}
