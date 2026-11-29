"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { DateField } from "@/components/DateField";
import type { AdminItem, AdminRule } from "@/lib/services/pricing";

const dmy = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}`;
const KINDS = ["PAGE", "COVER", "EXTRA"] as const;

/** PO 14.11.2026: admin enters prices by hand; a new price counts from its date; services and rules can be added or removed. */
export default function TariffEditor({ items, rules, today }: { items: AdminItem[]; rules: AdminRule[]; today: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [draft, setDraft] = useState<Record<string, { price: string; from: string }>>({});
  const [add, setAdd] = useState({ kind: "PAGE" as (typeof KINDS)[number], name: "", price: "" });
  const [ruleDraft, setRuleDraft] = useState<Record<string, { minCopies: string; discountPercent: string; note: string }>>({});
  const [newRule, setNewRule] = useState({ minCopies: "", discountPercent: "", note: "" });

  async function send(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/pricing", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    after?.();
    router.refresh();
  }
  const d = (id: string) => draft[id] ?? { price: "", from: today };
  const rd = (r: AdminRule) => ruleDraft[r.id] ?? { minCopies: String(r.minCopies), discountPercent: String(r.discountPercent), note: r.note ?? "" };

  return (
    <div className="tariff">
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {KINDS.map((kind) => (
        <section key={kind} className="tariff-group">
          <h3>{t(`calc.kinds.${kind}`)}</h3>
          <div className="table-wrap">
            <table className="stack tariff-table">
              <thead><tr><th>{t("calc.service")}</th><th className="num">{t("calc.current")}</th><th>{t("calc.newPrice")}</th><th>{t("calc.from")}</th><th></th></tr></thead>
              <tbody>
                {items.filter((i) => i.kind === kind).map((i) => (
                  <tr key={i.id} className={i.isActive ? "" : "row-off"}>
                    <td data-label={t("calc.service")}>
                      <strong>{i.name}</strong>{!i.isActive && <span className="badge"> {t("calc.removed")}</span>}
                      {kind === "PAGE" && (
                        <div className="small tariff-fmt">{t("calc.forFormat")}{" "}
                          <select aria-label={`${t("calc.forFormat")}: ${i.name}`} value={i.formatCode ?? ""} disabled={busy}
                            onChange={(e) => send({ action: "setItemFormat", itemId: i.id, formatCode: e.target.value })}>
                            <option value="">{t("calc.anyFormat")}</option><option value="A4">A4</option><option value="A5">A5</option>
                          </select></div>
                      )}
                      {i.history.length > 0 && (
                        <details className="small"><summary>{t("calc.history")} ({i.history.length})</summary>
                          <ul className="price-history">{i.history.map((p) => <li key={p.validFrom}>{dmy(p.validFrom)} — {formatUZS(p.priceTiyin)}{p.validFrom > today ? ` (${t("calc.upcoming")})` : ""}</li>)}</ul>
                        </details>
                      )}
                    </td>
                    <td data-label={t("calc.current")} className="num">
                      {i.priceTiyin == null ? <span className="muted">{t("calc.noPrice")}</span> : <><strong>{formatUZS(i.priceTiyin)}</strong><div className="small muted">{dmy(i.validFrom!)} {t("calc.since")}</div></>}
                      {i.next && <div className="small ok-text">{dmy(i.next.validFrom)} {t("calc.since")}: {formatUZS(i.next.priceTiyin)}</div>}
                    </td>
                    <td data-label={t("calc.newPrice")}><input type="text" inputMode="numeric" placeholder={t("calc.som")} aria-label={`${t("calc.newPrice")}: ${i.name}`} value={d(i.id).price}
                      onChange={(e) => setDraft({ ...draft, [i.id]: { ...d(i.id), price: e.target.value } })} /></td>
                    <td data-label={t("calc.from")}><DateField min={today} aria-label={`${t("calc.from")}: ${i.name}`} value={d(i.id).from}
                      onChange={(v) => setDraft({ ...draft, [i.id]: { ...d(i.id), from: v } })} /></td>
                    <td data-label="" className="tariff-actions">
                      <button type="button" className="btn" disabled={busy || !d(i.id).price.trim()}
                        onClick={() => send({ action: "setPrice", itemId: i.id, price: d(i.id).price, validFrom: d(i.id).from }, () => setDraft({ ...draft, [i.id]: { price: "", from: today } }))}>{t("books.save")}</button>
                      <button type="button" className="btn ghost" disabled={busy}
                        onClick={() => send({ action: "setItemActive", itemId: i.id, isActive: !i.isActive })}>{i.isActive ? t("calc.remove") : t("calc.restore")}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section className="card tariff-add">
        <h3>{t("calc.addService")}</h3>
        <div className="tariff-add-row">
          <select aria-label={t("calc.group")} value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value as (typeof KINDS)[number] })}>
            {KINDS.map((k) => <option key={k} value={k}>{t(`calc.kinds.${k}`)}</option>)}
          </select>
          <input type="text" placeholder={t("calc.serviceName")} aria-label={t("calc.serviceName")} value={add.name} maxLength={80} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
          <input type="text" inputMode="numeric" placeholder={t("calc.som")} aria-label={t("calc.newPrice")} value={add.price} onChange={(e) => setAdd({ ...add, price: e.target.value })} />
          <button type="button" className="btn" disabled={busy || add.name.trim().length < 2}
            onClick={() => send({ action: "addItem", kind: add.kind, name: add.name, ...(add.price.trim() ? { price: add.price } : {}) }, () => setAdd({ ...add, name: "", price: "" }))}>{t("calc.add")}</button>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>{t("calc.kindHint")}</p>
      </section>

      <section className="tariff-group">
        <h3>{t("calc.rules")}</h3>
        <div className="table-wrap">
          <table className="stack tariff-table">
            <thead><tr><th>{t("calc.minCopies")}</th><th>{t("calc.percent")}</th><th>{t("calc.ruleNote")}</th><th></th></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} className={r.isActive ? "" : "row-off"}>
                  <td data-label={t("calc.minCopies")}><input type="text" inputMode="numeric" aria-label={t("calc.minCopies")} value={rd(r).minCopies} onChange={(e) => setRuleDraft({ ...ruleDraft, [r.id]: { ...rd(r), minCopies: e.target.value } })} /></td>
                  <td data-label={t("calc.percent")}><input type="text" inputMode="decimal" aria-label={t("calc.percent")} value={rd(r).discountPercent} onChange={(e) => setRuleDraft({ ...ruleDraft, [r.id]: { ...rd(r), discountPercent: e.target.value } })} /></td>
                  <td data-label={t("calc.ruleNote")}><input type="text" maxLength={200} aria-label={t("calc.ruleNote")} value={rd(r).note} onChange={(e) => setRuleDraft({ ...ruleDraft, [r.id]: { ...rd(r), note: e.target.value } })} />
                    {!r.isActive && <span className="badge">{t("calc.removed")}</span>}</td>
                  <td data-label="" className="tariff-actions">
                    <button type="button" className="btn" disabled={busy} onClick={() => send({ action: "updateRule", ruleId: r.id, ...rd(r), discountPercent: rd(r).discountPercent.replace(",", ".") || "0", isActive: r.isActive })}>{t("books.save")}</button>
                    <button type="button" className="btn ghost" disabled={busy} onClick={() => send({ action: "updateRule", ruleId: r.id, minCopies: r.minCopies, discountPercent: r.discountPercent, note: r.note ?? "", isActive: !r.isActive })}>{r.isActive ? t("calc.remove") : t("calc.restore")}</button>
                  </td>
                </tr>
              ))}
              <tr>
                <td data-label={t("calc.minCopies")}><input type="text" inputMode="numeric" placeholder="100" aria-label={t("calc.minCopies")} value={newRule.minCopies} onChange={(e) => setNewRule({ ...newRule, minCopies: e.target.value })} /></td>
                <td data-label={t("calc.percent")}><input type="text" inputMode="decimal" placeholder="0" aria-label={t("calc.percent")} value={newRule.discountPercent} onChange={(e) => setNewRule({ ...newRule, discountPercent: e.target.value })} /></td>
                <td data-label={t("calc.ruleNote")}><input type="text" maxLength={200} placeholder={t("calc.ruleNotePh")} aria-label={t("calc.ruleNote")} value={newRule.note} onChange={(e) => setNewRule({ ...newRule, note: e.target.value })} /></td>
                <td data-label="" className="tariff-actions"><button type="button" className="btn secondary" disabled={busy || !newRule.minCopies.trim()}
                  onClick={() => send({ action: "addRule", minCopies: newRule.minCopies, discountPercent: newRule.discountPercent.replace(",", ".") || "0", note: newRule.note }, () => setNewRule({ minCopies: "", discountPercent: "", note: "" }))}>{t("calc.add")}</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="small muted">{t("calc.rulesHint")}</p>
      </section>
    </div>
  );
}
