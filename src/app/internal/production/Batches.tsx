import Link from "next/link";
import DueBadge from "@/components/DueBadge";
import { t } from "@/i18n";
import type { PrintBatch } from "@/lib/services/printBatches";

const num = (x: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(x).replace(/\u00a0/g, " ");
/** PO 30.11.2026: «Birga bosish» — the same book waiting in several orders */
export default function Batches({ rows, canOpen }: { rows: PrintBatch[]; canOpen: boolean }) {
  if (!rows.length) return null;
  return (
    <section className="card batches">
      <h2 style={{ marginTop: 0 }}>📚 {t("batch.title")} <span className="tab-count">{rows.length}</span></h2>
      <p className="small muted" style={{ marginTop: -6 }}>{t("batch.hint")}</p>
      {rows.map((b) => (
        <div key={`${b.bookId}|${b.formatCode}|${b.paperName}`} className="batch-row">
          <div className="batch-head">
            <div><strong>{b.title}</strong><span className="small muted">{b.formatCode ? ` · ${b.formatCode}` : ""}{b.paperName ? ` · ${b.paperName}` : ""}</span></div>
            <strong className="batch-copies">{t("batch.copies", { n: b.copies })}</strong>
          </div>
          <div className="batch-orders small">
            {t("batch.orders", { n: b.orders.length })}:{" "}
            {b.orders.map((o, k) => (
              <span key={o.id}>{k > 0 && ", "}{canOpen ? <Link href={`/internal/orders/${o.id}`}>{o.code}</Link> : o.code} ({o.copies})</span>
            ))}
            {b.nearestDue && <span className="batch-due"> · {t("batch.first")}: <DueBadge due={b.nearestDue} /></span>}
          </div>
          {b.paper ? (
            <div className={`batch-paper small ${b.paper.enough ? "ok-text" : "owed"}`}>
              {t("batch.paper", { sheets: num(b.paper.sheets), needed: num(b.paper.needed), unit: b.paper.unit, item: b.paper.itemName })} ·{" "}
              {b.paper.enough ? t("batch.enough", { stock: num(b.paper.stock), unit: b.paper.unit }) : t("batch.short", { stock: num(b.paper.stock), unit: b.paper.unit })}
            </div>
          ) : <div className="small muted">{t("batch.noPaper")}</div>}
        </div>
      ))}
    </section>
  );
}
