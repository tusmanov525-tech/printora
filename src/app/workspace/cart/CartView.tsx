"use client";
import { DateField } from "@/components/DateField";
import { useState } from "react";
import Link from "next/link";
import Cover from "@/components/Cover";
import { clearCart, setPaper, setQty, useCart, usePapers } from "@/components/cart";
import { Stepper } from "@/components/AddToCart";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { addWorkdays, etaDays, type EtaInputs } from "@/lib/etaMath";

interface B { id: string; title: string; subject: string; level: string | null; priceTiyin: number; pages: number | null; paperTypeId: string | null }
/** 026: a paper type the customer may choose; perPageTiyin is added to the price for every page */
interface P { id: string; name: string; perPageTiyin: number; isDefault: boolean; formatId: string }
/** 027: A4 / A5 — A5 costs a percentage of the A4 price */
interface F { id: string; code: string; pricePct: number; isDefault: boolean; coverTiyin: number }
interface Profile { name: string; phone: string; address: string }

/**
 * Cart → checkout (presentation demo, PO 10.11.2026). The browser sends only book ids, quantities and
 * delivery details; the server takes prices from the database and assigns the order number (D-37, D-66).
 */
export default function CartView({ orgId, books, papers: allPapers = [], formats = [], profile, reorder, discountPct = 0, site, eta }: { eta?: EtaInputs; site?: { deliveryFreeFrom: number; creditMarkupPct: number; fastPayDays: number }; orgId: string; books: B[]; papers?: P[]; formats?: F[]; profile: Profile; reorder?: { code: string; skipped: number } | null; discountPct?: number }) {
  const fmts = formats.filter((f) => allPapers.some((p) => p.formatId === f.id)); // a format is offered only with its papers
  const papers = allPapers.filter((p) => fmts.some((f) => f.id === p.formatId));
  const cart = useCart(orgId);
  const chosen = usePapers(orgId);
  const defFmt = fmts.find((f) => f.isDefault) ?? fmts[0];
  const def = papers.find((p) => p.isDefault && p.formatId === defFmt?.id) ?? papers.find((p) => p.formatId === defFmt?.id) ?? null;
  const fmtOf = (p: P | null) => (p ? fmts.find((f) => f.id === p.formatId) ?? null : null);
  // the paper of a line: chosen in the cart, else the book's recommended, else the default (same rule as the server)
  const paperOf = (b: B) => papers.find((p) => p.id === chosen[b.id]) ?? papers.find((p) => p.id === b.paperTypeId) ?? def;
  const unit = (b: B) => {
    const p = paperOf(b), f = fmtOf(p);
    return Math.round((b.priceTiyin * (f?.pricePct ?? 100)) / 100 / 100) * 100 + (p && b.pages ? p.perPageTiyin * b.pages : 0) + (f?.coverTiyin ?? 0);
  };
  // switching the format picks that format's default paper
  const pickFormat = (bookId: string, formatId: string) => {
    const p = papers.find((x) => x.formatId === formatId && x.isDefault) ?? papers.find((x) => x.formatId === formatId);
    if (p) setPaper(orgId, bookId, p.id);
  };
  const [step, setStep] = useState<"cart" | "checkout">("cart");
  const [form, setForm] = useState({ ...profile, note: "", dueDate: "" });
  const todayDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date()); // 042
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const byId = new Map(books.map((b) => [b.id, b]));
  const lines = Object.entries(cart).map(([id, q]) => ({ book: byId.get(id), id, q }));
  const available = lines.filter((l) => l.book);
  const missing = lines.filter((l) => !l.book);
  const listTotal = available.reduce((s, l) => s + unit(l.book!) * l.q, 0);
  // 044: the customer's own discount (the server applies it per line, rounded; this is the estimate)
  const estimate = discountPct > 0 ? available.reduce((s, l) => s + Math.round((unit(l.book!) * (100 - discountPct)) / 100 / 100) * 100 * l.q, 0) : listTotal;
  const copies = available.reduce((s, l) => s + l.q, 0);
  const deliveryFreeFrom = site?.deliveryFreeFrom ?? 100;
  // 048 (PO 30.11.2026): «Tez to‘lov» keeps the price; «Nasiya» costs more (estimate; the server prices each line the same way)
  const markup = site?.creditMarkupPct ?? 0;
  const [payTerm, setPayTerm] = useState<"FAST" | "CREDIT">("FAST");
  const lineFast = (b: B) => (discountPct > 0 ? Math.round((unit(b) * (100 - discountPct)) / 100 / 100) * 100 : unit(b));
  const creditTotal = available.reduce((s, l) => s + Math.round((lineFast(l.book!) * (100 + markup)) / 10000) * 100 * l.q, 0);
  const shown = markup > 0 && payTerm === "CREDIT" ? creditTotal : estimate;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // quick checks in the browser; the server validates again
    const fe: Record<string, string> = {};
    if (form.name.trim().length < 2) fe.name = "Ism-familiyani yozing";
    if (!/^(\+?998)?\d{9}$/.test(form.phone.replace(/[\s()-]/g, ""))) fe.phone = "Telefon raqami noto‘g‘ri (masalan: 90 123 45 67)";
    if (form.address.trim().length < 5) fe.address = "Yetkazish manzilini yozing";
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    const r = await callApi<{ id: string }>("/api/v1/workspace/orders", {
      items: available.map((l) => ({ bookId: l.id, quantity: l.q, ...(paperOf(l.book!) ? { paperTypeId: paperOf(l.book!)!.id } : {}) })),
      note: form.note,
      dueDate: form.dueDate,
      ...(markup > 0 ? { payTerm } : {}),
      delivery: { name: form.name, phone: form.phone, address: form.address },
    });
    if (!r.ok) {
      setBusy(false);
      const details = Object.values(r.error.details ?? {}).flat();
      return setError([r.error.message, ...details].join(" · "));
    }
    clearCart(orgId);
    window.location.href = `/workspace/orders/${r.data.id}?created=1`;
  }

  if (!lines.length) return (
    <>
      <div className="page-head"><h1>{t("cart.title")}</h1></div>
      <div className="card empty-card"><p className="muted" style={{ marginTop: 0 }}>{t("cart.empty")}</p><Link className="btn" href="/workspace/catalog">{t("cart.toCatalog")}</Link></div>
    </>
  );

  const summary = (
    <div className="card summary">
      <h2>{t("store.checkout.summary")}</h2>
      <div className="sum-row"><span className="muted">{t("store.checkout.items", { lines: available.length, copies })}</span></div>
      {step === "checkout" && (
        <ul className="sum-lines">
          {available.map(({ book, id, q }) => <li key={id}><span>{book!.title.replace(/\s*\(TEST\)$/, "")}{paperOf(book!) && papers.length > 1 ? ` (${fmts.length > 1 ? fmtOf(paperOf(book!))?.code + ", " : ""}${paperOf(book!)!.name})` : ""} × {q}</span><span className="num">{formatUZS(unit(book!) * q)}</span></li>)}
        </ul>
      )}
      {discountPct > 0 && <div className="sum-row ok-text"><span>{t("discount.applied", { p: discountPct })}</span><span>−{formatUZS(listTotal - estimate)}</span></div>}
      {markup > 0 && available.length > 0 && (
        <fieldset className="pay-terms">
          <legend>{t("term.choose")}</legend>
          <label className={`pay-term${payTerm === "FAST" ? " on" : ""}`}><input type="radio" name="payTerm" checked={payTerm === "FAST"} onChange={() => setPayTerm("FAST")} />
            <span><strong>{t("term.fast")}</strong> — {formatUZS(estimate)}<br /><span className="small muted">{t("term.fastHint", { n: site!.fastPayDays })}</span></span></label>
          <label className={`pay-term${payTerm === "CREDIT" ? " on" : ""}`}><input type="radio" name="payTerm" checked={payTerm === "CREDIT"} onChange={() => setPayTerm("CREDIT")} />
            <span><strong>{t("term.credit")}</strong> — {formatUZS(creditTotal)}<br /><span className="small muted">{t("term.creditHint", { p: markup })}</span></span></label>
        </fieldset>
      )}
      <div className="sum-row total-row"><span>{t("store.checkout.total")}</span><span className="total">{formatUZS(shown)}</span></div>
      <p className="small muted">{t("cart.priceNote")}</p>
      {eta && available.length > 0 && <p className="small eta-line">⏱️ {t("eta.cart", { d: addWorkdays(todayDate, etaDays(eta, copies, false)).split("-").reverse().join(".") })}</p>}
      {available.length > 0 && <p className={`small dlv-note ${copies >= deliveryFreeFrom ? "own" : "taxi"}`}>{copies >= deliveryFreeFrom ? "🚚 " + t("delivery2.cartOwn", { n: deliveryFreeFrom }) : "🚕 " + t("delivery2.cartTaxi", { n: deliveryFreeFrom })}</p>}
      {step === "cart"
        ? <button className="btn block big" disabled={!available.length} onClick={() => setStep("checkout")}>{t("store.checkout.go")}</button>
        : <p className="small muted" style={{ marginBottom: 0 }}>{t("store.checkout.payNote")}</p>}
    </div>
  );

  if (step === "checkout") return (
    <>
      <p className="small back-link"><button className="link-btn" onClick={() => setStep("cart")}>← {t("store.checkout.back")}</button></p>
      <div className="page-head"><h1>{t("store.checkout.title")}</h1></div>
      <form className="split" onSubmit={submit} noValidate>
        <div className="card">
          <div className="field"><label htmlFor="c-name">{t("store.checkout.name")}</label>
            <input id="c-name" type="text" autoComplete="name" value={form.name} maxLength={120} required onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {fieldErr.name && <span className="err">{fieldErr.name}</span>}</div>
          <div className="field"><label htmlFor="c-phone">{t("store.checkout.phone")}</label>
            <input id="c-phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} maxLength={20} required onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            {fieldErr.phone && <span className="err">{fieldErr.phone}</span>}</div>
          <div className="field"><label htmlFor="c-addr">{t("store.checkout.address")}</label>
            <textarea id="c-addr" rows={2} autoComplete="street-address" value={form.address} maxLength={300} placeholder={t("store.checkout.addressPh")} required onChange={(e) => setForm({ ...form, address: e.target.value })} />
            {fieldErr.address && <span className="err">{fieldErr.address}</span>}</div>
          <div className="field"><label htmlFor="c-due">{t("due.ask")} <span className="small muted">({t("signup.optional")})</span></label>
            <DateField id="c-due" min={todayDate} value={form.dueDate} onChange={(v) => setForm({ ...form, dueDate: v })} />
            {fieldErr.dueDate && <span className="err">{fieldErr.dueDate}</span>}</div>
          <div className="field"><label htmlFor="c-note">{t("store.checkout.note")}</label>
            <textarea id="c-note" rows={2} value={form.note} maxLength={500} placeholder={t("store.checkout.notePh")} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
        </div>
        <div className="side">
          {summary}
          {error && <div className="alert error" role="alert">{error}</div>}
          <button className="btn block big sticky-cta" type="submit" disabled={busy || !available.length}>{busy ? "…" : `${t("store.checkout.confirm")} · ${formatUZS(estimate)}`}</button>
        </div>
      </form>
    </>
  );

  return (
    <>
      <div className="page-head"><h1>{t("cart.title")}</h1><button className="btn ghost" onClick={() => clearCart(orgId)}>{t("cart.clear")}</button></div>
      {reorder && <div className="alert info" role="status">{t("reorder.notice", { code: reorder.code })}{reorder.skipped > 0 ? " " + t("reorder.skipped", { n: reorder.skipped }) : ""}</div>}
      <div className="split">
        <div className="lines">
          {missing.length > 0 && (
            <div className="alert error">Ba’zi kitoblar katalogdan olib tashlangan va savatdan chiqarildi.
              <button className="btn ghost" onClick={() => missing.forEach((m) => setQty(orgId, m.id, 0))}>OK</button></div>
          )}
          {available.map(({ book, id, q }) => (
            <div className="cart-line" key={id}>
              <Link href={`/workspace/catalog/${id}`} className="cart-thumb"><Cover title={book!.title} subject={book!.subject} level={book!.level} small /></Link>
              <div className="cart-info">
                <div className="l-title">{book!.title.replace(/\s*\(TEST\)$/, "")}</div>
                <div className="small muted">{[book!.subject, book!.level].filter(Boolean).join(" · ")} · {formatUZS(unit(book!))}</div>
                {fmts.length > 1 && (
                  <label className="cart-paper">{t("fmt.label")}:
                    <select value={fmtOf(paperOf(book!))?.id ?? ""} onChange={(e) => pickFormat(id, e.target.value)}>
                      {fmts.map((f) => <option key={f.id} value={f.id}>{f.code} ({formatUZS(Math.round((book!.priceTiyin * f.pricePct) / 100 / 100) * 100 + f.coverTiyin)})</option>)}
                    </select></label>
                )}
                {papers.filter((p) => p.formatId === fmtOf(paperOf(book!))?.id).length > 1 && (
                  <label className="cart-paper">{t("paper.choose")}:
                    <select value={paperOf(book!)?.id ?? ""} onChange={(e) => setPaper(orgId, id, e.target.value)}>
                      {papers.filter((p) => p.formatId === fmtOf(paperOf(book!))?.id).map((p) => <option key={p.id} value={p.id}>{p.name}{p.perPageTiyin > 0 && book!.pages ? ` (${t("paper.plus", { sum: formatUZS(p.perPageTiyin * book!.pages) })})` : ""}</option>)}
                    </select></label>
                )}
                <div className="cart-row">
                  <Stepper value={q} onChange={(n) => setQty(orgId, id, n)} label={book!.title} />
                  <strong className="num">{formatUZS(unit(book!) * q)}</strong>
                </div>
              </div>
              <button className="icon-btn" onClick={() => setQty(orgId, id, 0)} aria-label={t("cart.remove")} title={t("cart.remove")}>×</button>
            </div>
          ))}
        </div>
        {summary}
      </div>
    </>
  );
}
