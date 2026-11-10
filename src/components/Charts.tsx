import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";

/** Compact so'm for chart labels: 1 250 000 so'm -> "1,3 mln". */
export function shortSom(tiyin: number): string {
  const som = tiyin / 100;
  if (som >= 1_000_000) return `${(som / 1_000_000).toFixed(1).replace(".", ",")} mln`;
  if (som >= 1_000) return `${Math.round(som / 1_000)} ming`;
  return String(Math.round(som));
}

/** Vertical bar chart drawn with CSS (no chart library). Each bar has a native tooltip with the exact value. */
export function BarChart({ data, money = true, height = 180 }: { data: { label: string; value: number; title?: string }[]; money?: boolean; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const every = data.length > 16 ? 5 : data.length > 8 ? 2 : 1;
  return (
    <div className="bars" style={{ height }} role="img" aria-label={data.map((d) => `${d.label}: ${money ? formatUZS(d.value) : d.value}`).join("; ")}>
      {data.map((d, i) => (
        <div className="bar-col" key={i} title={`${d.title ?? d.label}: ${money ? formatUZS(d.value) : d.value}`}>
          <div className="bar-val">{d.value > 0 && data.length <= 16 ? (money ? shortSom(d.value) : d.value) : ""}</div>
          <div className="bar" style={{ height: `${Math.max(d.value > 0 ? 3 : 0, (d.value / max) * 100)}%` }} />
          <div className="bar-label">{i % every === 0 || i === data.length - 1 ? d.label : ""}</div>
        </div>
      ))}
    </div>
  );
}

const ORDER = ["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED", "CANCELLED"] as const;
/** Orders by status: one stacked bar plus a legend with counts. */
export function StatusBreakdown({ byStatus }: { byStatus: Record<string, number> }) {
  const total = ORDER.reduce((a, s) => a + (byStatus[s] ?? 0), 0);
  if (!total) return <p className="muted small">{t("admin.dash.noData")}</p>;
  return (
    <div>
      <div className="stack-bar" role="img" aria-label={ORDER.map((s) => `${t(`orders.statusLabels.${s}`)}: ${byStatus[s] ?? 0}`).join("; ")}>
        {ORDER.filter((s) => byStatus[s]).map((s) => <span key={s} className={`seg seg-${s}`} style={{ width: `${(byStatus[s] / total) * 100}%` }} title={`${t(`orders.statusLabels.${s}`)}: ${byStatus[s]}`} />)}
      </div>
      <ul className="legend">
        {ORDER.map((s) => (
          <li key={s}><span className={`dot seg-${s}`} />{t(`orders.statusLabels.${s}`)}<strong>{byStatus[s] ?? 0}</strong><span className="muted small">{Math.round(((byStatus[s] ?? 0) / total) * 100)}%</span></li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bars for a ranked list (e.g. best-selling books). */
export function RankBars({ rows }: { rows: { label: string; sub?: string; value: number; valueLabel: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted small">{t("admin.dash.noData")}</p>;
  return (
    <ol className="rank">
      {rows.map((r, i) => (
        <li key={i}>
          <div className="rank-head"><span className="rank-n">{i + 1}</span><span className="rank-label">{r.label}{r.sub && <span className="small muted"> · {r.sub}</span>}</span><strong>{r.valueLabel}</strong></div>
          <div className="rank-track"><span style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ol>
  );
}

const MONTHS = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];
export const dayLabel = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}`;
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
