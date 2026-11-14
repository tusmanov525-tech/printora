"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { formatPhone } from "@/lib/phone";
import { GRANTABLE_PERMISSIONS } from "@/lib/auth/permissions";
import { t } from "@/i18n";
import type { Position, StaffMember } from "@/lib/services/staff";

/** PO 14.11.2026: the Owner adds staff, moves them between positions, and sets what each position may see and do. */
export default function StaffPanel({ positions, staff }: { positions: Position[]; staff: StaffMember[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [add, setAdd] = useState({ name: "", phone: "", positionId: "" });
  const [draft, setDraft] = useState<Record<string, { name: string; permissions: string[] }>>({});
  const [fresh, setFresh] = useState<{ name: string; permissions: string[] } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  async function send(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/staff", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    after?.();
    router.refresh();
  }
  const d = (p: Position) => draft[p.id] ?? { name: p.name, permissions: p.permissions };
  const toggle = (list: string[], perm: string, on: boolean) => (on ? [...list, perm] : list.filter((x) => x !== perm));
  const Rights = ({ value, onChange, idp }: { value: string[]; onChange: (v: string[]) => void; idp: string }) => (
    <div className="rights">
      {GRANTABLE_PERMISSIONS.map((perm) => (
        <label className="check" key={perm} htmlFor={`${idp}-${perm}`}>
          <input id={`${idp}-${perm}`} type="checkbox" checked={value.includes(perm)} onChange={(e) => onChange(toggle(value, perm, e.target.checked))} />
          <span>{t(`staff.perm.${perm.replace(".", "_")}`)}</span>
        </label>
      ))}
    </div>
  );

  return (
    <>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}

      <h2>{t("staff.people")}</h2>
      <div className="table-wrap" style={{ marginBottom: 16 }}>
        <table className="stack">
          <thead><tr><th>{t("staff.name")}</th><th>{t("admin.customers.phone")}</th><th>{t("staff.position")}</th><th></th></tr></thead>
          <tbody>
            {staff.map((m) => (
              <tr key={m.userId}>
                <td data-label={t("staff.name")}><strong>{m.name}</strong>{m.isSelf && <span className="badge"> {t("staff.you")}</span>}</td>
                <td data-label={t("admin.customers.phone")} className="nowrap">{formatPhone(m.phone)}</td>
                <td data-label={t("staff.position")}>
                  <select aria-label={`${t("staff.position")}: ${m.name}`} value={m.positionId} disabled={busy}
                    onChange={(e) => send({ action: "moveStaff", userId: m.userId, positionId: e.target.value })}>
                    {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </td>
                <td data-label="" className="tariff-actions">
                  {removing === m.userId
                    ? <><button type="button" className="btn danger" disabled={busy} onClick={() => send({ action: "removeStaff", userId: m.userId }, () => setRemoving(null))}>{t("staff.removeYes")}</button>
                        <button type="button" className="btn secondary" onClick={() => setRemoving(null)}>{t("orders.cancelBack")}</button></>
                    : !m.isSelf && <button type="button" className="btn ghost" disabled={busy} onClick={() => setRemoving(m.userId)}>{t("staff.remove")}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="card" style={{ marginBottom: 24 }}>
        <h3 style={{ marginTop: 0 }}>{t("staff.add")}</h3>
        <div className="tariff-add-row">
          <select aria-label={t("staff.position")} value={add.positionId} onChange={(e) => setAdd({ ...add, positionId: e.target.value })}>
            <option value="">{t("staff.choosePosition")}</option>
            {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="text" placeholder={t("staff.namePh")} aria-label={t("staff.name")} value={add.name} maxLength={120} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
          <input type="tel" placeholder="90 123 45 67" aria-label={t("admin.customers.phone")} value={add.phone} maxLength={20} onChange={(e) => setAdd({ ...add, phone: e.target.value })} />
          <button type="button" className="btn" disabled={busy || !add.positionId || add.name.trim().length < 2 || add.phone.replace(/\D/g, "").length < 9}
            onClick={() => send({ action: "addStaff", ...add }, () => setAdd({ name: "", phone: "", positionId: "" }))}>{t("calc.add")}</button>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>{t("staff.addHint")}</p>
      </section>

      <h2>{t("staff.positions")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("staff.positionsHint")}</p>
      <div className="positions">
        {positions.map((p) => (
          <section key={p.id} className="card position">
            {p.isOwner ? (<>
              <h3>{p.name} <span className="badge ok">{t("staff.count", { n: p.staff })}</span></h3>
              <p className="small muted" style={{ marginBottom: 0 }}>{t("staff.ownerHint")}</p>
            </>) : (<>
              <div className="field">
                <label htmlFor={`pos-${p.id}`}>{t("staff.positionName")} <span className="badge">{t("staff.count", { n: p.staff })}</span></label>
                <input id={`pos-${p.id}`} type="text" value={d(p).name} maxLength={60} onChange={(e) => setDraft({ ...draft, [p.id]: { ...d(p), name: e.target.value } })} />
              </div>
              <Rights idp={p.id} value={d(p).permissions} onChange={(v) => setDraft({ ...draft, [p.id]: { ...d(p), permissions: v } })} />
              <div className="status-buttons">
                <button type="button" className="btn" disabled={busy || d(p).name.trim().length < 2} onClick={() => send({ action: "savePosition", id: p.id, ...d(p) })}>{t("books.save")}</button>
                {!p.code && <button type="button" className="btn ghost" disabled={busy || p.staff > 0} title={p.staff > 0 ? t("staff.inUse") : undefined}
                  onClick={() => send({ action: "deletePosition", id: p.id })}>{t("staff.deletePosition")}</button>}
              </div>
            </>)}
          </section>
        ))}
        <section className="card position">
          {!fresh ? <button type="button" className="btn secondary block" onClick={() => setFresh({ name: "", permissions: [] })}>+ {t("staff.newPosition")}</button> : (<>
            <div className="field">
              <label htmlFor="pos-new">{t("staff.positionName")}</label>
              <input id="pos-new" type="text" value={fresh.name} maxLength={60} placeholder={t("staff.positionPh")} autoFocus onChange={(e) => setFresh({ ...fresh, name: e.target.value })} />
            </div>
            <Rights idp="new" value={fresh.permissions} onChange={(v) => setFresh({ ...fresh, permissions: v })} />
            <div className="status-buttons">
              <button type="button" className="btn" disabled={busy || fresh.name.trim().length < 2} onClick={() => send({ action: "savePosition", ...fresh }, () => setFresh(null))}>{t("staff.createPosition")}</button>
              <button type="button" className="btn secondary" onClick={() => setFresh(null)}>{t("orders.cancelBack")}</button>
            </div>
          </>)}
        </section>
      </div>
    </>
  );
}
