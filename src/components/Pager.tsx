import Link from "next/link";
import { t } from "@/i18n";

/** review 27.11.2026: «1 2 3 … 9» page links; keeps the other filters in the address */
export default function Pager({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  if (pages <= 1) return null;
  const nums = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  nums.forEach((n, i) => { if (i && n - nums[i - 1] > 1) out.push("…"); out.push(n); });
  return (
    <nav className="pager" aria-label={t("pager.label")}>
      {page > 1 ? <Link className="pager-btn" href={href(page - 1)} rel="prev">← {t("pager.prev")}</Link> : <span className="pager-btn disabled">← {t("pager.prev")}</span>}
      {out.map((n, i) => n === "…" ? <span key={"d" + i} className="pager-gap">…</span>
        : <Link key={n} className={`pager-num${n === page ? " active" : ""}`} href={href(n)} aria-current={n === page ? "page" : undefined}>{n}</Link>)}
      {page < pages ? <Link className="pager-btn" href={href(page + 1)} rel="next">{t("pager.next")} →</Link> : <span className="pager-btn disabled">{t("pager.next")} →</span>}
    </nav>
  );
}
