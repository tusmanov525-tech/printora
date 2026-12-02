"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatUZS } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { Machine } from "@/lib/services/equipment";

type Acc = "CASH" | "BANK" | "CARD";
type Mode = "service" | "breakdown" | "repaired" | "edit" | "history";

/** 067: «Uskunalar» — a card per machine: its state, the next service, one button for each thing that happens */
export default function EquipmentView({ machines, canManage, canFinance, categories, today }:
  { machines: Machine[]; canManage: boolean; canFinance: boolean; categories: { id: string; name: string }[]; today: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ id: string; msg: string } | null>(null);
  const [open, setOpen] = useState<{ id: string; mode: Mode } | null>(null);
  const [adding, setAdding] = useState(false);

  async function send(key: string, body: Record<string, unknown>, done?: () => void) {
    setBusy(true); setErr(null);
    const res = await callApi("/api/v1/internal/equipment", body);
    setBusy(false);
    if (!res.ok) return setErr({ id: key, msg: [res.error.message, ...Object.values(res.error.details ?? {}).flat()].join(" · ") });
    done?.(); router.refresh();
  }
  const toggle = (id: string, mode: Mode) => { setOpen(open?.id === id && open.mode === mode ? null : { id, mode }); setErr(null); };
  const active = machines.filter((m) => m.isActive), stopped = machines.filter((m) => !m.isActive);
  const brokenN = active.filter((m) => m.broken).length, dueN = active.filter((m) => m.serviceState === "DUE").length;

  return (
    <>
      <div className="eq-top">
        <span className="chips" style={{ margin: 0 }}>
          <span className="chip">{t("eq.count", { n: active.length })}</span>
          {brokenN > 0 && <span className="chip eq-chip-bad">🔴 {t("eq.brokenN", { n: brokenN })}</span>}
          {dueN > 0 && <span className="chip eq-chip-due">🔧 {t("eq.dueN", { n: dueN })}</span>}
        </span>
        {canManage && !adding && <button type="button" className="btn small" onClick={() => { setAdding(true); setErr(null); }}>+ {t("eq.add")}</button>}
      </div>
      {adding && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>{t("eq.new")}</h2>
          <MachineForm start={{ name: "", everyDays: "30", serviceNote: "" }} busy={busy} submit={t("eq.add")} onCancel={() => setAdding(false)}
            onSave={(f) => send("new", { action: "add", ...f }, () => setAdding(false))} />
          {err?.id === "new" && <p className="small warn-text" role="alert">{err.msg}</p>}
        </section>
      )}
      {machines.length === 0 && !adding && <div className="card muted">{t("eq.empty")}</div>}
      <div className="eq-grid">
        {[...active, ...stopped].map((m) => (
          <article key={m.id} className={`card eq-card${m.broken ? " broken" : m.serviceState === "DUE" ? " due" : ""}${m.isActive ? "" : " stopped"}`}>
            <div className="eq-head">
              <h3>{m.name}</h3>
              <State m={m} />
            </div>
            {m.broken && <p className="eq-broken">{t("eq.brokenSince", { date: formatDate(m.broken.since) })}: {m.broken.note}</p>}
            <dl className="eq-facts">
              <div><dt>{t("eq.every")}</dt><dd>{m.everyDays ? t("eq.everyN", { n: m.everyDays }) + (m.serviceNote ? ` · ${m.serviceNote}` : "") : t("eq.noRegular")}</dd></div>
              <div><dt>{t("eq.lastService")}</dt><dd>{m.lastService ? formatDate(m.lastService) : "—"}</dd></div>
              <div><dt>{t("eq.breakdowns")}</dt><dd>{m.breakdowns}</dd></div>
              <div><dt>{t("eq.cost")}</dt><dd>{m.costTiyin ? formatUZS(m.costTiyin) : "—"}</dd></div>
            </dl>
            <div className="eq-btns">
              {canManage && m.isActive && m.everyDays != null && !m.broken && <button type="button" className="btn small" disabled={busy} onClick={() => toggle(m.id, "service")}>✓ {t("eq.serviceDone")}</button>}
              {canManage && m.isActive && !m.broken && <button type="button" className="btn small secondary" disabled={busy} onClick={() => toggle(m.id, "breakdown")}>{t("eq.breakdown")}</button>}
              {canManage && m.isActive && m.broken && <button type="button" className="btn small" disabled={busy} onClick={() => toggle(m.id, "repaired")}>🔧 {t("eq.repaired")}</button>}
              {m.events.length > 0 && <button type="button" className="btn small secondary" onClick={() => toggle(m.id, "history")}>{t("eq.history")}</button>}
              {canManage && <button type="button" className="btn small secondary" disabled={busy} onClick={() => toggle(m.id, "edit")}>{t("eq.edit")}</button>}
            </div>
            {open?.id === m.id && (open.mode === "service" || open.mode === "repaired") && (
              <EventForm kind={open.mode} today={today} busy={busy} canFinance={canFinance} categories={categories}
                onCancel={() => setOpen(null)} onSave={(p) => send(m.id, { action: open.mode, id: m.id, ...p }, () => setOpen(null))} />
            )}
            {open?.id === m.id && open.mode === "breakdown" && (
              <BreakdownForm today={today} busy={busy} onCancel={() => setOpen(null)} onSave={(p) => send(m.id, { action: "breakdown", id: m.id, ...p }, () => setOpen(null))} />
            )}
            {open?.id === m.id && open.mode === "edit" && (
              <div className="eq-form-box">
                <MachineForm start={{ name: m.name, everyDays: m.everyDays ? String(m.everyDays) : "", serviceNote: m.serviceNote ?? "" }} busy={busy} submit={t("books.save")}
                  onCancel={() => setOpen(null)} onSave={(f) => send(m.id, { action: "edit", id: m.id, ...f }, () => setOpen(null))} />
                <button type="button" className="btn small secondary" style={{ marginTop: 8 }} disabled={busy}
                  onClick={() => send(m.id, { action: "toggle", id: m.id, isActive: !m.isActive }, () => setOpen(null))}>{m.isActive ? t("eq.stop") : t("eq.resume")}</button>
                {m.isActive && <p className="small muted" style={{ margin: "6px 0 0" }}>{t("eq.stopHint")}</p>}
              </div>
            )}
            {open?.id === m.id && open.mode === "history" && (
              <ul className="eq-history">{m.events.map((e) => (
                <li key={e.id}><span className="muted small">{formatDate(e.date)}</span> {t(`eq.kind.${e.kind}`)}{e.note ? ` — ${e.note}` : ""}
                  {e.costTiyin ? <strong> · {formatUZS(e.costTiyin)}</strong> : null}{e.inFinance ? <span className="small muted"> · {t("eq.inFinance")}</span> : null}</li>
              ))}</ul>
            )}
            {err?.id === m.id && <p className="small warn-text" role="alert">{err.msg}</p>}
          </article>
        ))}
      </div>
    </>
  );
}

function State({ m }: { m: Machine }) {
  if (!m.isActive) return <span className="eq-state muted">{t("eq.stopped")}</span>;
  if (m.broken) return <span className="eq-state bad">🔴 {t("eq.isBroken")}</span>;
  switch (m.serviceState) {
    case "DUE": return <span className="eq-state due">🔧 {m.daysLeft === 0 ? t("eq.dueToday") : t("eq.overdue", { n: -(m.daysLeft ?? 0) })}</span>;
    case "SOON": return <span className="eq-state soon">🟡 {t("eq.soon", { n: m.daysLeft ?? 0 })}</span>;
    case "OK": return <span className="eq-state ok">✅ {t("eq.next", { date: formatDate(m.nextService!) })}</span>;
    default: return <span className="eq-state ok">✅ {t("eq.working")}</span>;
  }
}

function MachineForm({ start, busy, submit, onSave, onCancel }: { start: { name: string; everyDays: string; serviceNote: string }; busy: boolean; submit: string; onSave: (f: { name: string; everyDays: string; serviceNote: string }) => void; onCancel: () => void }) {
  const [f, setF] = useState(start);
  return (
    <div className="rec-form">
      <label>{t("eq.name")}<input type="text" maxLength={60} placeholder={t("eq.namePh")} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label>{t("eq.everyLabel")}<input type="number" min={0} max={365} value={f.everyDays} onChange={(e) => setF({ ...f, everyDays: e.target.value })} /></label>
      <label className="eq-wide">{t("eq.noteLabel")}<input type="text" maxLength={200} placeholder={t("eq.notePh")} value={f.serviceNote} onChange={(e) => setF({ ...f, serviceNote: e.target.value })} /></label>
      <span className="rec-pay-btns">
        <button type="button" className="btn small" disabled={busy || f.name.trim().length < 2} onClick={() => onSave(f)}>{submit}</button>
        <button type="button" className="btn small secondary" disabled={busy} onClick={onCancel}>{t("rec.cancel")}</button>
      </span>
      <span className="small muted" style={{ flexBasis: "100%" }}>{t("eq.everyHint")}</span>
    </div>
  );
}

function EventForm({ kind, today, busy, canFinance, categories, onSave, onCancel }: { kind: "service" | "repaired"; today: string; busy: boolean; canFinance: boolean; categories: { id: string; name: string }[];
  onSave: (p: Record<string, unknown>) => void; onCancel: () => void }) {
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [cost, setCost] = useState("");
  const [toFinance, setToFinance] = useState(false);
  const [account, setAccount] = useState<Acc>("CASH");
  const [categoryId, setCategoryId] = useState(categories.find((c) => c.name === "Boshqa xarajat")?.id ?? categories[0]?.id ?? "");
  return (
    <div className="rec-form eq-form-box">
      <label>{t("rec.date")}<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="eq-wide">{kind === "service" ? t("eq.serviceNote") : t("eq.repairNote")}<input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <label>{t("eq.costLabel")}<input type="text" inputMode="numeric" maxLength={16} value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d\s]/g, ""))} /></label>
      {canFinance && cost.trim() !== "" && (
        <>
          <label className="eq-check"><input type="checkbox" checked={toFinance} onChange={(e) => setToFinance(e.target.checked)} />{t("eq.toFinance")}</label>
          {toFinance && <>
            <label>{t("rec.account")}<select value={account} onChange={(e) => setAccount(e.target.value as Acc)}>{(["CASH", "BANK", "CARD"] as Acc[]).map((a) => <option key={a} value={a}>{t(`fin.acc.${a}`)}</option>)}</select></label>
            <label>{t("rec.type")}<select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          </>}
        </>
      )}
      <span className="rec-pay-btns">
        <button type="button" className="btn small" disabled={busy} onClick={() => onSave({ date, note, cost: cost.replace(/\s/g, ""), toFinance: toFinance && cost.trim() !== "", ...(toFinance ? { account, categoryId } : {}) })}>{t("rec.confirm")}</button>
        <button type="button" className="btn small secondary" disabled={busy} onClick={onCancel}>{t("rec.cancel")}</button>
      </span>
    </div>
  );
}

function BreakdownForm({ today, busy, onSave, onCancel }: { today: string; busy: boolean; onSave: (p: { date: string; note: string }) => void; onCancel: () => void }) {
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  return (
    <div className="rec-form eq-form-box">
      <label>{t("rec.date")}<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="eq-wide">{t("eq.whatHappened")}<input type="text" maxLength={500} placeholder={t("eq.whatPh")} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <span className="rec-pay-btns">
        <button type="button" className="btn small" disabled={busy || note.trim().length < 3} onClick={() => onSave({ date, note })}>{t("rec.confirm")}</button>
        <button type="button" className="btn small secondary" disabled={busy} onClick={onCancel}>{t("rec.cancel")}</button>
      </span>
    </div>
  );
}
