"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { callApi } from "@/components/api";
import { formatPhone } from "@/lib/phone";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";
import type { ArchivedStaff, Position, StaffMember } from "@/lib/services/staff";

/**
 * Staff section (PO 14.11.2026; layout per PO's reference, 15.11.2026): a row of buttons on top
 * ("Yangi", "Lavozimlar"), below it one clean table — name, position, phone, edit and remove icons.
 * Positions and their rights are a second view behind the "Lavozimlar" button.
 */
const RIGHT_GROUPS: { title: string; perms: string[] }[] = [
  { title: "orders", perms: ["orders.view", "orders.manage"] },
  { title: "production", perms: ["production.view", "production.manage", "production.assign"] },
  { title: "books", perms: ["books.view", "books.manage"] },
  { title: "customers", perms: ["customers.view", "customers.register"] },
  { title: "money", perms: ["dashboard.view", "payments.manage", "debts.view", "reports.view"] },
  { title: "finance", perms: ["finance.view", "finance.manage"] },
  { title: "warehouse", perms: ["warehouse.view", "warehouse.manage"] },
  { title: "payroll", perms: ["payroll.view", "payroll.manage"] },
  { title: "prices", perms: ["prices.view", "prices.manage"] },
  { title: "messages", perms: ["messages.manage"] },
];
const DOTS = ["#18794e", "#0679b3", "#e80675", "#b4532a", "#6b21a8", "#5b6577", "#8a6a00"];
const dot = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return DOTS[h % DOTS.length]; };

function Rights({ value, onChange, idp }: { value: string[]; onChange: (v: string[]) => void; idp: string }) {
  return (
    <div className="rights-groups">
      {RIGHT_GROUPS.map((g) => (
        <fieldset key={g.title} className="rights-group">
          <legend>{t(`staff.group.${g.title}`)}</legend>
          {g.perms.map((perm) => (
            <label className="check" key={perm} htmlFor={`${idp}-${perm}`}>
              <input id={`${idp}-${perm}`} type="checkbox" checked={value.includes(perm)}
                onChange={(e) => onChange(e.target.checked ? [...value, perm] : value.filter((x) => x !== perm))} />
              <span>{t(`staff.perm.${perm.replace(".", "_")}`)}</span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

export default function StaffPanel({ positions, staff, archive }: { positions: Position[]; staff: StaffMember[]; archive: ArchivedStaff[] }) {
  const router = useRouter();
  const [view, setView] = useState<"staff" | "positions" | "archive">("staff");
  const [restoring, setRestoring] = useState<{ userId: string; positionId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [add, setAdd] = useState({ name: "", phone: "", positionId: "" });
  const [editing, setEditing] = useState<{ userId: string; positionId: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [pos, setPos] = useState<{ id: string | null; name: string; permissions: string[] } | null>(null);

  async function send(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setMsg(null);
    const r = await callApi("/api/v1/internal/staff", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: [r.error.message, ...Object.values(r.error.details ?? {}).flat()].join(" · ") });
    setMsg({ kind: "ok", text: t("books.saved") });
    after?.();
    router.refresh();
  }
  const open = (v: "staff" | "positions" | "archive") => { setView(v); setMsg(null); setAdding(false); setEditing(null); setRemoving(null); setPos(null); setRestoring(null); };

  return (
    <>
      <div className="staff-tabs" role="tablist">
        <button type="button" className={`tab-btn primary${view === "staff" && adding ? " active" : ""}`} onClick={() => { open("staff"); setAdding(true); }}><Icon name="plus" size={18} />{t("staff.tabNew")}</button>
        <button type="button" role="tab" aria-selected={view === "staff"} className={`tab-btn${view === "staff" && !adding ? " active" : ""}`} onClick={() => open("staff")}><Icon name="users" size={18} />{t("staff.tabList")} <span className="tab-count">{staff.length}</span></button>
        <button type="button" role="tab" aria-selected={view === "positions"} className={`tab-btn accent${view === "positions" ? " active" : ""}`} onClick={() => open("positions")}>{t("staff.tabPositions")} <span className="tab-count">{positions.length}</span></button>
        <button type="button" role="tab" aria-selected={view === "archive"} className={`tab-btn${view === "archive" ? " active" : ""}`} onClick={() => open("archive")}><Icon name="inbox" size={18} />{t("staff.tabArchive")} <span className="tab-count">{archive.length}</span></button>
      </div>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}

      {view === "staff" && (<>
        {adding && (
          <section className="card staff-form">
            <h2>{t("staff.add")}</h2>
            <div className="staff-form-row">
              <div className="field"><label htmlFor="st-name">{t("staff.name")}</label>
                <input id="st-name" type="text" value={add.name} maxLength={120} autoFocus onChange={(e) => setAdd({ ...add, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="st-phone">{t("admin.customers.phone")}</label>
                <input id="st-phone" type="tel" placeholder="90 123 45 67" value={add.phone} maxLength={20} onChange={(e) => setAdd({ ...add, phone: e.target.value })} /></div>
              <div className="field"><label htmlFor="st-pos">{t("staff.position")}</label>
                <select id="st-pos" value={add.positionId} onChange={(e) => setAdd({ ...add, positionId: e.target.value })}>
                  <option value="">{t("staff.choosePosition")}</option>
                  {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></div>
            </div>
            <p className="small muted" style={{ marginTop: 0 }}>{t("staff.addHint")}</p>
            <div className="status-buttons">
              <button type="button" className="btn" disabled={busy || !add.positionId || add.name.trim().length < 2 || add.phone.replace(/\D/g, "").length < 9}
                onClick={() => send({ action: "addStaff", ...add }, () => { setAdd({ name: "", phone: "", positionId: "" }); setAdding(false); })}>{t("books.save")}</button>
              <button type="button" className="btn secondary" onClick={() => setAdding(false)}>{t("orders.cancelBack")}</button>
            </div>
          </section>
        )}
        <div className="table-wrap staff-table">
          <table className="stack">
            <thead><tr><th className="col-n">#</th><th>{t("staff.colName")}</th><th>{t("staff.position")}</th><th>{t("admin.customers.phone")}</th><th>{t("staff.since")}</th><th className="col-actions"></th></tr></thead>
            <tbody>
              {staff.map((m, i) => (
                <tr key={m.userId}>
                  <td data-label="#" className="col-n muted">{i + 1}</td>
                  <td data-label={t("staff.colName")}><span className="staff-dot" style={{ background: dot(m.positionId) }} aria-hidden /><strong>{m.name}</strong>{m.isSelf && <span className="badge"> {t("staff.you")}</span>}</td>
                  <td data-label={t("staff.position")}>
                    {editing?.userId === m.userId ? (
                      <span className="staff-edit">
                        <select aria-label={`${t("staff.position")}: ${m.name}`} value={editing.positionId} onChange={(e) => setEditing({ ...editing, positionId: e.target.value })}>
                          {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <button type="button" className="btn" disabled={busy || editing.positionId === m.positionId}
                          onClick={() => send({ action: "moveStaff", userId: m.userId, positionId: editing.positionId }, () => setEditing(null))}>{t("books.save")}</button>
                        <button type="button" className="btn secondary" onClick={() => setEditing(null)}>{t("orders.cancelBack")}</button>
                      </span>
                    ) : <span className={m.isOwner ? "badge ok" : "muted"}>{m.positionName}</span>}
                  </td>
                  <td data-label={t("admin.customers.phone")} className="nowrap">{formatPhone(m.phone)}</td>
                  <td data-label={t("staff.since")} className="small muted nowrap">{formatDate(m.since)}</td>
                  <td data-label="" className="col-actions">
                    {removing === m.userId ? (
                      <span className="staff-edit">
                        <button type="button" className="btn danger" disabled={busy} onClick={() => send({ action: "removeStaff", userId: m.userId }, () => setRemoving(null))}>{t("staff.removeYes")}</button>
                        <button type="button" className="btn secondary" onClick={() => setRemoving(null)}>{t("orders.cancelBack")}</button>
                      </span>
                    ) : (<>
                      <button type="button" className="icon-act edit" title={t("staff.editPosition")} aria-label={`${t("staff.editPosition")}: ${m.name}`}
                        onClick={() => { setEditing({ userId: m.userId, positionId: m.positionId }); setRemoving(null); }}><Icon name="edit" size={19} /></button>
                      {!m.isSelf && <button type="button" className="icon-act del" title={t("staff.remove")} aria-label={`${t("staff.remove")}: ${m.name}`}
                        onClick={() => { setRemoving(m.userId); setEditing(null); }}><Icon name="trash" size={19} /></button>}
                    </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>)}

      {view === "positions" && (<>
        {pos ? (
          <section className="card staff-form">
            <h2>{pos.id ? t("staff.editRights") : t("staff.newPosition")}</h2>
            <div className="field" style={{ maxWidth: 420 }}>
              <label htmlFor="pos-name">{t("staff.positionName")}</label>
              <input id="pos-name" type="text" value={pos.name} maxLength={60} placeholder={t("staff.positionPh")} autoFocus onChange={(e) => setPos({ ...pos, name: e.target.value })} />
            </div>
            <p className="small muted" style={{ marginTop: 0 }}>{t("staff.positionsHint")}</p>
            <Rights idp="pos" value={pos.permissions} onChange={(v) => setPos({ ...pos, permissions: v })} />
            <div className="status-buttons">
              <button type="button" className="btn" disabled={busy || pos.name.trim().length < 2}
                onClick={() => send({ action: "savePosition", id: pos.id, name: pos.name, permissions: pos.permissions }, () => setPos(null))}>{t("books.save")}</button>
              <button type="button" className="btn secondary" onClick={() => setPos(null)}>{t("orders.cancelBack")}</button>
            </div>
          </section>
        ) : (
          <p><button type="button" className="btn" onClick={() => setPos({ id: null, name: "", permissions: [] })}><Icon name="plus" size={18} />{t("staff.newPosition")}</button></p>
        )}
        <div className="table-wrap staff-table">
          <table className="stack">
            <thead><tr><th className="col-n">#</th><th>{t("staff.position")}</th><th>{t("staff.peopleCount")}</th><th>{t("staff.rights")}</th><th className="col-actions"></th></tr></thead>
            <tbody>
              {positions.map((p, i) => (
                <tr key={p.id}>
                  <td data-label="#" className="col-n muted">{i + 1}</td>
                  <td data-label={t("staff.position")}><span className="staff-dot" style={{ background: dot(p.id) }} aria-hidden /><strong>{p.name}</strong></td>
                  <td data-label={t("staff.peopleCount")}>{t("staff.count", { n: p.staff })}</td>
                  <td data-label={t("staff.rights")} className="small">
                    {p.isOwner ? <span className="badge ok">{t("staff.allRights")}</span>
                      : p.permissions.length === 0 ? <span className="muted">{t("staff.noRights")}</span>
                      : RIGHT_GROUPS.filter((g) => g.perms.some((x) => p.permissions.includes(x))).map((g) => t(`staff.group.${g.title}`)).join(" · ")}
                  </td>
                  <td data-label="" className="col-actions">
                    {p.isOwner ? <span className="small muted">{t("staff.fixed")}</span> : (<>
                      <button type="button" className="icon-act edit" title={t("staff.editRights")} aria-label={`${t("staff.editRights")}: ${p.name}`}
                        onClick={() => setPos({ id: p.id, name: p.name, permissions: p.permissions })}><Icon name="edit" size={19} /></button>
                      {!p.code && <button type="button" className="icon-act del" disabled={busy || p.staff > 0} title={p.staff > 0 ? t("staff.inUse") : t("staff.deletePosition")}
                        aria-label={`${t("staff.deletePosition")}: ${p.name}`} onClick={() => send({ action: "deletePosition", id: p.id })}><Icon name="trash" size={19} /></button>}
                    </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">{t("staff.ownerHint")}</p>
      </>)}

      {view === "archive" && (archive.length === 0 ? <div className="card muted">{t("staff.archiveEmpty")}</div> : (<>
        <div className="table-wrap staff-table">
          <table className="stack">
            <thead><tr><th className="col-n">#</th><th>{t("staff.colName")}</th><th>{t("staff.wasPosition")}</th><th>{t("admin.customers.phone")}</th><th>{t("staff.period")}</th><th>{t("staff.removedBy")}</th><th className="col-actions"></th></tr></thead>
            <tbody>
              {archive.map((a, i) => (
                <tr key={a.id}>
                  <td data-label="#" className="col-n muted">{i + 1}</td>
                  <td data-label={t("staff.colName")}><span className="staff-dot" style={{ background: "#9aa3af" }} aria-hidden /><strong>{a.name}</strong></td>
                  <td data-label={t("staff.wasPosition")} className="muted">{a.positionName}</td>
                  <td data-label={t("admin.customers.phone")} className="nowrap">{formatPhone(a.phone)}</td>
                  <td data-label={t("staff.period")} className="small nowrap">{a.hiredAt ? formatDate(a.hiredAt) : "…"} — {formatDate(a.removedAt)}</td>
                  <td data-label={t("staff.removedBy")} className="small muted">{a.removedBy ?? "—"}</td>
                  <td data-label="" className="col-actions">
                    {a.activeNow ? <span className="badge ok">{t("staff.worksAgain")}</span>
                      : restoring?.userId === a.userId ? (
                        <span className="staff-edit">
                          <select aria-label={`${t("staff.position")}: ${a.name}`} value={restoring.positionId} onChange={(e) => setRestoring({ ...restoring, positionId: e.target.value })}>
                            <option value="">{t("staff.choosePosition")}</option>
                            {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                          <button type="button" className="btn" disabled={busy || !restoring.positionId}
                            onClick={() => send({ action: "restoreStaff", userId: a.userId, positionId: restoring.positionId }, () => setRestoring(null))}>{t("staff.restoreYes")}</button>
                          <button type="button" className="btn secondary" onClick={() => setRestoring(null)}>{t("orders.cancelBack")}</button>
                        </span>
                      ) : archive.findIndex((x) => x.userId === a.userId) === i && (
                        <button type="button" className="btn secondary" disabled={busy}
                          onClick={() => setRestoring({ userId: a.userId, positionId: positions.some((p) => p.id === a.positionId && !p.isOwner) ? a.positionId! : "" })}>{t("staff.restore")}</button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">{t("staff.archiveHint")}</p>
      </>))}
    </>
  );
}
