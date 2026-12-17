import Link from "next/link";
import Icon from "@/components/Icon";
import FileActions from "@/components/FileActions";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { listAllFiles } from "@/lib/services/files";
import { keepFreeBytes } from "@/lib/fileStore";
import { formatBytes } from "@/lib/fileSize";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
/** 074 (PO 17.12.2026): «Fayllar» — every order PDF on the server, how much room they take; delete one by one. */
export default async function FilesPage({ searchParams }: { searchParams: Promise<{ q?: string; deleted?: string }> }) {
  const s = await requireInternal("orders.view");
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const showDeleted = sp.deleted === "1";
  const r = await listAllFiles({ zone: "internal", userId: s.userId }, { q, deleted: showDeleted });
  const canDelete = hasPermission(s, "orders.delete");
  const low = r.disk && r.disk.freeBytes < keepFreeBytes() * 2;
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="box" size={26} />{t("files.title")}</h1><div className="muted small">{t("files.subtitle")}</div></div></div>
      <div className="card">
        {!r.enabled && <p className="small muted" style={{ margin: "0 0 8px" }}>{t("files.off")}</p>}
        <div className="files-usage">
          <strong>{t("files.kept", { n: r.keptCount, size: formatBytes(r.keptBytes) })}</strong>
          {r.disk && <span className={low ? "owed" : undefined}>{t("files.free", { free: formatBytes(r.disk.freeBytes), total: formatBytes(r.disk.totalBytes) })}</span>}
        </div>
        {low && <div className="alert error" role="status">{t("files.lowSpace")}</div>}
        <form className="filters" method="get">
          <label className="field grow"><input aria-label={t("files.search")} name="q" defaultValue={q} placeholder={t("files.search")} /></label>
          <label className="small"><input type="checkbox" name="deleted" value="1" defaultChecked={showDeleted} /> {t("files.showDeleted")}</label>
          <button className="btn small secondary" type="submit">{t("files.find")}</button>
        </form>
      </div>
      {r.files.length === 0 ? <div className="card muted">{t("files.noneAll")}</div> : r.files.map((f) => (
        <article key={f.id} className={`card${f.deletedAt ? " muted" : ""}`}>
          <div className="files-name">📄 {f.deletedAt ? <s>{f.fileName}</s> : f.fileName}</div>
          <div className="small"><Link href={`/internal/orders/${f.orderId}`} className="code-link"><strong>{f.orderCode}</strong></Link> · {f.orgName} · {t(`orders.statusLabels.${f.orderStatus}`)}</div>
          <div className="small muted">{formatBytes(f.sizeBytes)} · {t("files.by", { who: f.uploadedBy ?? "—", date: formatDateTime(f.uploadedAt) })}</div>
          {f.deletedAt
            ? <div className="small muted">{t("files.deleted", { who: f.deletedBy ?? "—", date: formatDateTime(f.deletedAt), reason: f.deleteReason ?? "" })}</div>
            : f.orderStatus === "PRINTING"
              ? <><FileActions id={f.id} name={f.fileName} canDelete={false} />{canDelete && <p className="small muted" style={{ margin: "4px 0 0" }}>{t("files.printing")}</p>}</>
              : <FileActions id={f.id} name={f.fileName} canDelete={canDelete} />}
        </article>
      ))}
    </>
  );
}
