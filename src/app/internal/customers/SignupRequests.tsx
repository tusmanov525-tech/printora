"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { callApi } from "@/components/api";
import { formatPhone } from "@/lib/phone";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import type { SignupRequest } from "@/lib/services/signup";

/** a prefix to start from: the first letters of the organisation's words (the person checks it) */
const suggest = (name: string) => {
  const letters = name.toUpperCase().replace(/[‘’'ʻʼ]/g, "").split(/[^A-Z]+/).filter(Boolean);
  const s = letters.length >= 2 ? letters.slice(0, 3).map((w) => w[0]).join("") : (letters[0] ?? "").slice(0, 3);
  return s.length >= 2 ? s : "";
};

export default function SignupRequests({ rows, canDecide }: { rows: SignupRequest[]; canDecide: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ id: string; mode: "approve" | "reject"; prefix: string; orgName: string; fullName: string; orgType: string; address: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const pending = rows.filter((r) => r.status === "PENDING");
  const decided = rows.filter((r) => r.status !== "PENDING").slice(0, 10);
  async function send(body: Record<string, unknown>) {
    setBusy(true); setMsg(null);
    const r = await callApi<{ orgId?: string }>("/api/v1/internal/signup", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: body.action === "approve" ? t("signup.approved") : t("signup.rejected") });
    setOpen(null);
    router.refresh();
  }
  if (!rows.length) return null;
  return (
    <section className="card signup-requests">
      <h2 style={{ marginTop: 0 }}>{t("signup.requests")} {pending.length > 0 && <span className="tab-count warn">{pending.length}</span>}</h2>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {pending.length === 0 && <p className="small muted">{t("signup.noPending")}</p>}
      {pending.map((r) => (
        <article key={r.id} className="signup-row">
          <div>
            <strong>{r.orgName}</strong> <span className="small muted">· {t(`admin.customers.types.${r.orgType}`)}</span>
            <div className="small">{r.fullName} · {formatPhone(r.phone)}{r.address ? ` · ${r.address}` : ""}</div>
            {r.note && <div className="small muted note-text">{r.note}</div>}
            <div className="small muted">{formatDateTime(r.createdAt)}</div>
          </div>
          {canDecide && open?.id !== r.id && (
            <div className="wh-btns">
              <button type="button" className="btn small" onClick={() => setOpen({ id: r.id, mode: "approve", prefix: suggest(r.orgName), orgName: r.orgName, fullName: r.fullName, orgType: r.orgType, address: r.address ?? "", reason: "" })}>✓ {t("signup.approve")}</button>
              <button type="button" className="btn small secondary" onClick={() => setOpen({ id: r.id, mode: "reject", prefix: "", orgName: "", fullName: "", orgType: "", address: "", reason: "" })}>{t("signup.reject")}</button>
            </div>
          )}
          {open?.id === r.id && open.mode === "approve" && (
            <div className="signup-decide">
              <div className="fin-form-row">
                <div className="field"><label htmlFor="sd-org">{t("customers.fields.orgName")}</label><input id="sd-org" value={open.orgName} maxLength={200} onChange={(e) => setOpen({ ...open, orgName: e.target.value })} /></div>
                <div className="field"><label htmlFor="sd-name">{t("signup.fullName")}</label><input id="sd-name" value={open.fullName} maxLength={120} onChange={(e) => setOpen({ ...open, fullName: e.target.value })} /></div>
                <div className="field"><label htmlFor="sd-prefix">{t("signup.prefix")}</label><input id="sd-prefix" value={open.prefix} maxLength={4} placeholder="TMA" onChange={(e) => setOpen({ ...open, prefix: e.target.value.toUpperCase() })} /></div>
              </div>
              <p className="small muted" style={{ marginTop: 0 }}>{t("signup.prefixHint")}</p>
              <div className="wh-btns" style={{ justifyContent: "flex-start" }}>
                <button type="button" className="btn small" disabled={busy || open.prefix.length < 2}
                  onClick={() => send({ action: "approve", id: r.id, orderPrefix: open.prefix, orgName: open.orgName, fullName: open.fullName, orgType: open.orgType, address: open.address || undefined })}>{t("signup.approveYes")}</button>
                <button type="button" className="btn small secondary" onClick={() => setOpen(null)}>{t("orders.cancelBack")}</button>
              </div>
            </div>
          )}
          {open?.id === r.id && open.mode === "reject" && (
            <div className="signup-decide fin-void">
              <input type="text" autoFocus maxLength={500} placeholder={t("signup.reasonPh")} value={open.reason} onChange={(e) => setOpen({ ...open, reason: e.target.value })} />
              <button type="button" className="btn small danger" disabled={busy || open.reason.trim().length < 3} onClick={() => send({ action: "reject", id: r.id, reason: open.reason })}>{t("signup.rejectYes")}</button>
              <button type="button" className="btn small secondary" onClick={() => setOpen(null)}>{t("orders.cancelBack")}</button>
            </div>
          )}
        </article>
      ))}
      {decided.length > 0 && (
        <details className="signup-done"><summary className="small">{t("signup.decided")} ({decided.length})</summary>
          <ul className="small">{decided.map((r) => (
            <li key={r.id}>{r.orgName} · {formatPhone(r.phone)} — {r.status === "APPROVED"
              ? <>{t("signup.st.APPROVED")}{r.orgId && <> · <Link href={`/internal/customers/${r.orgId}`}>{t("signup.openCustomer")}</Link></>}</>
              : <>{t("signup.st.REJECTED")}: {r.rejectReason}</>}{r.decidedBy ? ` (${r.decidedBy})` : ""}</li>))}</ul>
        </details>
      )}
    </section>
  );
}
