import Link from "next/link";
import RequestActions from "./RequestActions";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { listRequests, type RequestStatus } from "@/lib/services/bookRequests";
import { listAllBooks } from "@/lib/services/books";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";
const STATUSES: RequestStatus[] = ["NEW", "ACCEPTED", "REJECTED"];
const kb = (n: number | null) => (!n ? "" : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** PO 13.11.2026: books customers sent as PDF through the bot. */
export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const s = await requireInternal("books.manage");
  const sp = await searchParams;
  const status = (STATUSES as string[]).includes(sp.status ?? "") ? (sp.status as RequestStatus) : undefined;
  const ctx = { zone: "internal" as const, userId: s.userId };
  const rows = await listRequests(ctx, { status });
  const subjects = [...new Set((await listAllBooks(ctx)).map((b) => b.subject))];
  const canManage = hasPermission(s, "books.manage");
  return (
    <>
      <div className="page-head"><div><h1>{t("requests.title")}</h1><div className="muted small">{t("requests.customerHint")}</div></div></div>
      <nav className="chips">
        <Link className={`chip${status ? "" : " active"}`} href="/internal/requests">{t("orders.allStatuses")}</Link>
        {STATUSES.map((x) => <Link key={x} className={`chip${status === x ? " active" : ""}`} href={`/internal/requests?status=${x}`}>{t(`requests.status.${x}`)}</Link>)}
      </nav>
      {rows.length === 0 ? <div className="card muted">{t("requests.empty")}</div> : (
        <div className="request-list">
          {rows.map((r) => (
            <article key={r.id} className="card request">
              <div className="request-head">
                <div>
                  <strong>{r.fileName ?? "PDF"}</strong> <span className="small muted">{kb(r.fileSize)}</span>
                  <div className="small muted">{r.orgName} · {formatDateTime(r.createdAt)}</div>
                </div>
                <span className={`badge req-${r.status.toLowerCase()}`}>{t(`requests.status.${r.status}`)}</span>
              </div>
              {r.comment && <p className="small" style={{ margin: "6px 0" }}>{t("requests.comment")}: {r.comment}</p>}
              <p style={{ margin: "8px 0" }}>
                {r.filesLink
                  ? <a className="btn tg-btn" href={r.filesLink} target="_blank" rel="noopener">{t("requests.openInTelegram")}</a>
                  : r.inFilesChat ? <span className="small">{t("requests.inFilesChat")}</span>
                  : (r.fileSize ?? 0) <= 20 * 1024 * 1024
                    ? <a className="btn secondary" href={`/api/v1/internal/book-requests/${r.id}/file`}>{t("requests.download")}</a>
                    : <span className="small muted">{t("requests.noFilesChat")}</span>}
              </p>
              {r.status === "ACCEPTED" && r.bookId && <p className="small">{t("requests.book")}: <Link href={`/internal/books/${r.bookId}`}>{r.bookTitle}</Link></p>}
              {r.status === "REJECTED" && <p className="small muted">«{r.decisionNote}»</p>}
              {r.status === "NEW" && canManage && <RequestActions id={r.id} defaultTitle={(r.fileName ?? "").replace(/\.pdf$/i, "").slice(0, 200)} subjects={subjects} />}
            </article>
          ))}
        </div>
      )}
    </>
  );
}
