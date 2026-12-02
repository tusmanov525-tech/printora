"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/components/api";
import { t } from "@/i18n";
import type { BrandInfo } from "@/lib/services/brands";

/** 063: «Brend (filiallar)» — group branches; each keeps its own account, they share the books attached to any of them */
export default function BrandEditor({ orgId, info, canEdit }: { orgId: string; info: BrandInfo; canEdit: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState(info.brand?.id ?? "");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const NEW = "__new";
  async function save() {
    setBusy(true); setMsg(null);
    const r = await callApi(`/api/v1/internal/customers/${orgId}/brand`, sel === NEW ? { newName: name } : { brandId: sel });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error.message });
    setMsg({ kind: "ok", text: t("books.saved") }); setName(""); router.refresh();
  }
  const changed = sel === NEW ? name.trim().length > 0 : sel !== (info.brand?.id ?? "");
  return (
    <div className="card brand-card">
      <h2 style={{ marginTop: 0 }}>🏢 {t("brand.title")}</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("brand.hint")}</p>
      {info.brand && (
        <p className="small" style={{ margin: 0 }}>
          <strong>{info.brand.name}</strong>{" — "}
          {info.branches.length ? <>{t("brand.others")}: {info.branches.map((b, i) => <span key={b.id}>{i ? ", " : ""}<Link href={`/internal/customers/${b.id}`}>{b.name}</Link></span>)}</> : t("brand.alone")}
        </p>
      )}
      {info.brand && info.branches.length > 0 && <Link className="btn secondary small" href={`/brand-statement/${info.brand.id}`}>📊 {t("bst.open")}</Link>}
      {canEdit && (
        <div className="brand-row">
          <select aria-label={t("brand.title")} value={sel} onChange={(e) => setSel(e.target.value)}>
            <option value="">{t("brand.none")}</option>
            {info.brands.map((b) => <option key={b.id} value={b.id}>{b.name} ({t("brand.count", { n: b.count })})</option>)}
            <option value={NEW}>{t("brand.new")}</option>
          </select>
          {sel === NEW && <input type="text" maxLength={200} placeholder={t("brand.namePh")} aria-label={t("brand.namePh")} value={name} onChange={(e) => setName(e.target.value)} />}
          <button type="button" className="btn small" disabled={busy || !changed} onClick={save}>{t("books.save")}</button>
        </div>
      )}
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
    </div>
  );
}
