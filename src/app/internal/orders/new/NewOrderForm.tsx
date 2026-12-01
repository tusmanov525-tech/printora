"use client";
import { DateField } from "@/components/DateField";
import { useState } from "react";
import { callApi } from "@/components/api";
import { Stepper } from "@/components/AddToCart";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

interface B { id: string; title: string; subject: string; level: string | null; priceTiyin: number; orgId: string | null; orgIds?: string[] | null }
interface L { bookId: string; quantity: number }

export default function NewOrderForm({ orgs, books, creditPct = 0 }: { orgs: { id: string; name: string; allowCredit?: boolean }[]; books: B[]; creditPct?: number }) {
  const [orgId, setOrgId] = useState("");
  const [lines, setLines] = useState<L[]>([{ bookId: "", quantity: 1 }]);
  const [note, setNote] = useState("");
  const [dueDate, setDueDate] = useState(""); // 042
  const [payTerm, setPayTerm] = useState<"FAST" | "CREDIT">("FAST"); // 048
  const trusted = !!orgs.find((o) => o.id === orgId)?.allowCredit; // 050: nasiya only for trusted customers
  const todayDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const byId = new Map(books.map((b) => [b.id, b]));
  const used = new Set(lines.map((l) => l.bookId));
  const valid = lines.filter((l) => l.bookId && l.quantity > 0);
  const estimate = valid.reduce((s, l) => s + (byId.get(l.bookId)?.priceTiyin ?? 0) * l.quantity, 0);
  const upd = (i: number, p: Partial<L>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await callApi<{ id: string }>("/api/v1/internal/orders", { orgId, items: valid, note, dueDate, ...(creditPct > 0 && trusted ? { payTerm } : {}) });
    if (!r.ok) {
      setBusy(false);
      const d = r.error.details ? Object.values(r.error.details).flat()[0] : null;
      return setError(d ?? r.error.message);
    }
    window.location.href = `/internal/orders/${r.data.id}?created=1`;
  }

  return (
    <form className="split" onSubmit={submit} noValidate>
      <div className="card">
        <div className="field">
          <label htmlFor="org">{t("orders.customer")}</label>
          <select id="org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            <option value="">{t("orders.chooseCustomer")}</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
        <div className="lines">
          {lines.map((l, i) => (
            <div className="line" key={i}>
              <select aria-label={t("orders.book")} value={l.bookId} onChange={(e) => upd(i, { bookId: e.target.value })}>
                <option value="">{t("orders.chooseBook")}</option>
                {/* PO 13.11.2026: a private book only for its owner customer */}
                {books.filter((b) => !b.orgId || b.orgId === orgId || !!b.orgIds?.includes(orgId)).map((b) => (
                  <option key={b.id} value={b.id} disabled={used.has(b.id) && b.id !== l.bookId}>
                    {b.title.replace(/\s*\(TEST\)$/, "")} — {formatUZS(b.priceTiyin)}
                  </option>
                ))}
              </select>
              <div className="l-row">
                <Stepper value={l.quantity} onChange={(n) => upd(i, { quantity: Math.max(0, Math.min(n, 10000)) })} label={t("orders.qty")} />
                <strong className="num">{l.bookId ? formatUZS((byId.get(l.bookId)?.priceTiyin ?? 0) * l.quantity) : "—"}</strong>
                <button type="button" className="icon-btn" aria-label={t("cart.remove")} onClick={() => setLines(lines.length > 1 ? lines.filter((_, k) => k !== i) : [{ bookId: "", quantity: 1 }])}>×</button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn secondary" style={{ marginTop: 12 }} onClick={() => setLines([...lines, { bookId: "", quantity: 1 }])} disabled={lines.length >= 50}>
          + {t("orders.addLine")}
        </button>
      </div>
      <div className="card summary">
        <div className="muted small">{t("cart.estimate")}</div>
        <div className="total">{formatUZS(estimate)}</div>
        <div className="field">
          <label htmlFor="due">{t("due.ask")}</label>
          <DateField id="due" min={todayDate} value={dueDate} onChange={setDueDate} />
          {creditPct > 0 && trusted && (<>
            <label htmlFor="term">{t("term.staffTerm")}</label>
            <select id="term" value={payTerm} onChange={(e) => setPayTerm(e.target.value as "FAST" | "CREDIT")}>
              <option value="FAST">{t("term.fast")}</option>
              <option value="CREDIT">{t("term.credit")} (+{creditPct}%)</option>
            </select>
          </>)}
          <label htmlFor="note">{t("cart.note")}</label>
          <textarea id="note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder={t("cart.notePlaceholder")} />
        </div>
        <p className="small muted">{t("cart.priceNote")}</p>
        {error && <div className="alert error" role="alert">{error}</div>}
        <button className="btn block" disabled={busy || !orgId || !valid.length}>{t("cart.submit")}</button>
      </div>
    </form>
  );
}
