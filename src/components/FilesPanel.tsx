"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import FileActions from "@/components/FileActions";
import { formatDateTime } from "@/lib/date";
import { formatBytes } from "@/lib/fileSize";
import { t } from "@/i18n";
import type { OrderFile } from "@/lib/services/files";

/**
 * 074 (PO 17.12.2026): the PDF files of one order — upload (with progress), download, and for PRINTORA delete from
 * the server with a reason. `uploadUrl` null: no new files (order closed / no right). Used in the cabinet and the admin.
 */
export default function FilesPanel({ files, uploadUrl, canDelete, enabled, maxMb, closed, printing }: {
  files: OrderFile[]; uploadUrl: string | null; canDelete: boolean; enabled: boolean; maxMb: number; closed: boolean; printing: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const live = files.filter((f) => !f.deletedAt);
  const gone = files.filter((f) => f.deletedAt);

  function upload(file: File) {
    setMsg(null);
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return setMsg({ kind: "error", text: t("files.notPdf") });
    if (file.size > maxMb * 1024 * 1024) return setMsg({ kind: "error", text: t("files.tooBig", { mb: maxMb }) });
    const x = new XMLHttpRequest();
    x.open("POST", uploadUrl!);
    x.setRequestHeader("content-type", "application/pdf");
    x.setRequestHeader("x-file-name", encodeURIComponent(file.name));
    x.upload.onprogress = (e) => { if (e.lengthComputable) setPct(Math.floor((e.loaded / e.total) * 100)); };
    x.onload = () => {
      setPct(null);
      if (input.current) input.current.value = "";
      if (x.status >= 200 && x.status < 300) { setMsg(null); router.refresh(); return; }
      let text = "Xatolik";
      try { text = JSON.parse(x.responseText).error?.message ?? text; } catch { /* not JSON */ }
      setMsg({ kind: "error", text });
    };
    x.onerror = () => { setPct(null); setMsg({ kind: "error", text: "Aloqa xatosi" }); };
    setPct(0);
    x.send(file);
  }

  return (
    <div className="files-box">
      <h3>{t("files.box")}</h3>
      {!enabled && <p className="small muted">{t("files.off")}</p>}
      {live.length === 0 && enabled && <p className="small muted">{t("files.none")}</p>}
      {live.length > 0 && (
        <ul className="files-list">{live.map((f) => (
          <li key={f.id}>
            <div className="files-name">📄 <a href={`/api/v1/files/${f.id}`} download>{f.fileName}</a></div>
            <div className="small muted">{formatBytes(f.sizeBytes)} · {t("files.by", { who: f.uploadedBy ?? "—", date: formatDateTime(f.uploadedAt) })}</div>
            <FileActions id={f.id} name={f.fileName} canDelete={canDelete && !printing} />
          </li>
        ))}</ul>
      )}
      {canDelete && printing && live.length > 0 && <p className="small muted">{t("files.printing")}</p>}
      {gone.length > 0 && (
        <ul className="files-list gone">{gone.map((f) => (
          <li key={f.id} className="small muted"><s>{f.fileName}</s> · {t("files.deleted", { who: f.deletedBy ?? "—", date: formatDateTime(f.deletedAt!), reason: f.deleteReason ?? "" })}</li>
        ))}</ul>
      )}
      {msg && <div className={`alert ${msg.kind}`} role="status">{msg.text}</div>}
      {enabled && uploadUrl && (<>
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
        <button type="button" className="btn small" disabled={pct !== null} onClick={() => input.current?.click()}>
          {pct !== null ? t("files.uploading", { pct }) : "⬆️ " + t("files.upload")}</button>
        <p className="small muted" style={{ margin: "6px 0 0" }}>{t("files.uploadHint", { mb: maxMb })}</p>
      </>)}
      {enabled && !uploadUrl && closed && live.length === 0 && <p className="small muted">{t("files.closedHint")}</p>}
    </div>
  );
}
