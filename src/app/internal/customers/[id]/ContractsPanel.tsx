"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import { contractState } from "@/lib/contractState";
import type { ContractPrefill, ContractRow } from "@/lib/services/contracts";

type F = ContractPrefill & { signedOn: string; validUntil: string };
const FIELDS: { k: keyof ContractPrefill; max: number; wide?: boolean; numeric?: boolean }[] = [
  { k: "buyerName", max: 200, wide: true }, { k: "buyerDirector", max: 120 }, { k: "buyerInn", max: 11, numeric: true },
  { k: "buyerPhone", max: 40 }, { k: "buyerAddress", max: 300, wide: true }, { k: "buyerAccount", max: 26, numeric: true },
  { k: "buyerBank", max: 150 }, { k: "buyerMfo", max: 7, numeric: true },
];

/** 070 (PO 02.12.2026): the customer's contracts — the list, a new one (prefilled), cancel */
export default function ContractsPanel({ orgId, rows, prefill, today, canManage, canEditText }: {
  orgId: string; rows: ContractRow[]; prefill: ContractPrefill | null; today: string; canManage: boolean; canEditText: boolean;
}) {
  const router = useRouter();
  const [f, setF] = useState<F | null>(null);
  const [cancel, setCancel] = useState<{ id: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  async function send(body: Record<string, unknown>, done: (d: { number?: string; sent?: number }) => void) {
    setBusy(true); setMsg(null);
    const r = await callApi<{ number?: string; sent?: number }>("/api/v1/internal/contracts", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    done(r.data); router.refresh();
  }
  return (
    <div className="card ctr-card">
      <h2 style={{ marginTop: 0 }}>📄 {t("ctr.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("ctr.hint")}</p>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {canManage && !f && prefill && (
        <div className="status-buttons">
          <button type="button" className="btn small" onClick={() => { setF({ ...prefill, signedOn: today, validUntil: `${today.slice(0, 4)}-12-31` }); setMsg(null); setCancel(null); }}>+ {t("ctr.add")}</button>
          {canEditText && <Link className="btn small secondary" href="/internal/customers/contract-text">✏️ {t("ctr.editText")}</Link>}
        </div>
      )}
      {f && (
        <>
          <p className="small muted">{t("ctr.formHint")}</p>
          <div className="ctr-form">
            <label>{t("ctr.signedOn")}<input type="date" value={f.signedOn} max={today} onChange={(e) => setF({ ...f, signedOn: e.target.value })} /></label>
            <label>{t("ctr.validUntil")}<input type="date" value={f.validUntil} min={f.signedOn} onChange={(e) => setF({ ...f, validUntil: e.target.value })} /></label>
            {FIELDS.map(({ k, max, wide, numeric }) => (
              <label key={k} className={wide ? "wide" : undefined}>{t(`ctr.${k}`)}
                <input type="text" maxLength={max} inputMode={numeric ? "numeric" : undefined} value={f[k]}
                  onChange={(e) => setF({ ...f, [k]: numeric ? e.target.value.replace(/[^\d\s]/g, "") : e.target.value })} /></label>
            ))}
          </div>
          <div className="status-buttons">
            <button type="button" className="btn small" disabled={busy || f.buyerName.trim().length < 2}
              onClick={() => send({ action: "create", orgId, ...f }, (d) => { setF(null); setMsg({ kind: "ok", text: t(d.sent ? "ctr.madeSent" : "ctr.madeNoTg", { n: d.number ?? "" }) }); })}>{t("ctr.save")}</button>
            <button type="button" className="btn small secondary" disabled={busy} onClick={() => setF(null)}>{t("ctr.cancelForm")}</button>
          </div>
        </>
      )}
      {rows.length === 0 ? <p className="muted small">{t("ctr.empty")}</p> : (
        <div className="table-wrap"><table className="stack stack-title">
          <thead><tr><th>{t("ctr.number")}</th><th>{t("ctr.signedOn")}</th><th>{t("ctr.validUntil")}</th><th /></tr></thead>
          <tbody>{rows.map((c) => {
            const st = contractState(c, today);
            return (
              <tr key={c.id}>
                <td data-label={t("ctr.number")}><Link href={`/contract/${c.id}`}><strong>{c.number}</strong></Link> <span className={`badge ${st.cls}`}>{st.label}</span>
                  {c.createdByName && <div className="small muted">{t("ctr.by", { who: c.createdByName })}</div>}
                  {c.cancelReason && <div className="small muted">{c.cancelReason}</div>}
                  {c.acceptedAt ? <div className="small ok-text">{t("ctr.acceptedBy", { who: c.acceptedByName ?? "", d: formatDate(c.acceptedAt), via: t(`ctr.via.${c.acceptedVia}`) })}</div>
                    : !c.cancelledAt && c.validUntil >= today && <div className="small warn-text">⏳ {t("ctr.waiting")}</div>}</td>
                <td data-label={t("ctr.signedOn")}>{formatDate(c.signedOn)}</td>
                <td data-label={t("ctr.validUntil")}>{formatDate(c.validUntil)}</td>
                <td className="rec-actions">
                  <Link className="btn small secondary" href={`/contract/${c.id}`}>{t("ctr.open")}</Link>
                  {canManage && !c.cancelledAt && cancel?.id !== c.id &&
                    <button type="button" className="btn small secondary" disabled={busy} onClick={() => { setCancel({ id: c.id, reason: "" }); setMsg(null); }}>{t("ctr.cancel")}</button>}
                  {cancel?.id === c.id && (
                    <span className="rec-pay">
                      <label>{t("ctr.cancelReason")}<input type="text" maxLength={300} value={cancel.reason} onChange={(e) => setCancel({ ...cancel, reason: e.target.value })} /></label>
                      <span className="rec-pay-btns">
                        <button type="button" className="btn small danger" disabled={busy || cancel.reason.trim().length < 3}
                          onClick={() => send({ action: "cancel", id: c.id, reason: cancel.reason }, () => setCancel(null))}>{t("ctr.cancelConfirm")}</button>
                        <button type="button" className="btn small secondary" disabled={busy} onClick={() => setCancel(null)}>{t("ctr.back2")}</button>
                      </span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </div>
  );
}
