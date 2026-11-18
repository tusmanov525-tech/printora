"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";

export interface BookFormValues { title: string; subject: string; level: string; pages: string; price: string; description: string; isActive: boolean; orgId: string; paperTypeId?: string }
const EMPTY: BookFormValues = { title: "", subject: "", level: "", pages: "", price: "", description: "", isActive: true, orgId: "", paperTypeId: "" };

/** PO 13.11.2026: orgs = customers for a private book ("Kimga tegishli"); empty = PRINTORA catalogue for everyone. */
export default function BookForm({ id, initial, subjects, orgs = [], papers = [] }: { id?: string; initial?: BookFormValues; subjects: string[]; orgs?: { id: string; name: string }[]; papers?: { id: string; name: string; isDefault: boolean }[] }) {
  const router = useRouter();
  const [v, setV] = useState<BookFormValues>(initial ?? EMPTY);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof BookFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setV({ ...v, [k]: k === "isActive" ? (e.target as HTMLInputElement).checked : e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErrors({}); setMsg(null);
    const r = await callApi(id ? `/api/v1/internal/books/${id}` : "/api/v1/internal/books", v, id ? "PATCH" : "POST");
    setBusy(false);
    if (!r.ok) {
      setErrors(r.error.details ?? {});
      return setMsg({ kind: "error", text: r.error.message });
    }
    setMsg({ kind: "ok", text: t("books.saved") });
    if (!id) setV(EMPTY);
    router.refresh();
  }

  const F = ({ k, label, type = "text", hint }: { k: keyof BookFormValues; label: string; type?: string; hint?: string }) => (
    <div className="field">
      <label htmlFor={`b-${k}`}>{label}</label>
      <input id={`b-${k}`} type={type} value={v[k] as string} onChange={set(k)} inputMode={k === "price" || k === "pages" ? "numeric" : undefined}
        list={k === "subject" ? "subjects" : undefined} aria-invalid={!!errors[k]} />
      {hint && <span className="hint">{hint}</span>}
      {errors[k] && <span className="err">{errors[k][0]}</span>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate>
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {F({ k: "title", label: t("books.fields.title") })}
      <div className="grid-2">
        {F({ k: "subject", label: t("books.fields.subject") })}
        {F({ k: "level", label: t("books.fields.level") })}
        {F({ k: "pages", label: t("books.fields.pages") })}
        {F({ k: "price", label: t("books.fields.price"), hint: "35000" })}
      </div>
      <datalist id="subjects">{subjects.map((s) => <option key={s} value={s} />)}</datalist>
      <div className="field">
        <label htmlFor="b-description">{t("books.fields.description")}</label>
        <textarea id="b-description" value={v.description} onChange={set("description")} />
        {errors.description && <span className="err">{errors.description[0]}</span>}
      </div>
      <div className="field">
        <label htmlFor="b-orgId">{t("books2.owner")}</label>
        <select id="b-orgId" value={v.orgId} onChange={set("orgId")}>
          <option value="">{t("books2.everyone")}</option>
          {orgs.map((o) => <option key={o.id} value={o.id}>{t("books2.privateFor", { org: o.name })}</option>)}
        </select>
        <span className="hint">{t("books2.ownerHint")}</span>
        {errors.orgId && <span className="err">{errors.orgId[0]}</span>}
      </div>
      {papers.length > 0 && (
        <div className="field">
          <label htmlFor="b-paper">{t("paper.recommended")}</label>
          <select id="b-paper" value={v.paperTypeId ?? ""} onChange={set("paperTypeId")}>
            <option value="">{t("paper.useDefault", { name: papers.find((p) => p.isDefault)?.name ?? "—" })}</option>
            {papers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <span className="hint">{t("paper.recommendedHint")}</span>
        </div>
      )}
      <label className="check"><input type="checkbox" checked={v.isActive} onChange={set("isActive")} /> {t("books.fields.isActive")}</label>
      {id && <p className="small muted">{t("books.priceNote")}</p>}
      <button className="btn block" disabled={busy}>{id ? t("books.save") : t("books.add")}</button>
    </form>
  );
}
