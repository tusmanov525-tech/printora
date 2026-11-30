import Link from "next/link";
import { getOrgDiscount } from "@/lib/services/orders";
import BookCard from "@/components/BookCard";
import Icon from "@/components/Icon";
import { requireWorkspace } from "@/lib/auth/server";
import { customerTopBookIds, listCatalog } from "@/lib/services/books";
import { t } from "@/i18n";
import TelegramConnect from "@/components/TelegramConnect";
import { isLinked, telegramConfigured } from "@/lib/services/telegram";
import { listRequests } from "@/lib/services/bookRequests";
import { formatDate } from "@/lib/date";

export const dynamic = "force-dynamic";
/** Presentation demo (PO 10.11.2026): customer store home. */
export default async function StoreHome() {
  const s = await requireWorkspace();
  const ctx = { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId };
  const { books, subjects } = await listCatalog(ctx, {});
  const discount = await getOrgDiscount(ctx, s.activeOrgId); // 044
  const top = await customerTopBookIds(ctx, 6);
  const byId = new Map(books.map((b) => [b.id, b]));
  // recommended: what this customer orders most, topped up with other catalogue books
  const rec = [...top.map((id) => byId.get(id)).filter((b) => b !== undefined), ...books.filter((b) => !top.includes(b.id))].slice(0, 6);
  const tg = telegramConfigured();
  const linked = tg ? await isLinked(ctx) : false;
  const mine = books.filter((b) => b.orgId);
  const requests = (await listRequests(ctx)).slice(0, 5);
  const newest = [...books].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 6);
  const counts = new Map<string, number>();
  for (const b of books) counts.set(b.subject, (counts.get(b.subject) ?? 0) + 1);
  return (
    <>
      {discount > 0 && <div className="alert ok discount-banner" role="status">{t("discount.banner", { p: discount })}</div>}
      <section className="hero">
        <div className="hero-hello">{t("store.hello")}</div>
        <div className="hero-sub">{t("store.helloSub")}</div>
        <form action="/workspace/catalog" role="search" className="search-box big">
          <Icon name="search" size={20} />
          <input type="search" name="q" placeholder={t("store.search")} aria-label={t("store.search")} />
        </form>
      </section>

      <p style={{ margin: "12px 0" }}><Link className="btn secondary block" href="/workspace/calculator">{t("calc.open")}</Link></p>

      <TelegramConnect endpoint="/api/v1/workspace/telegram" linked={linked} configured={tg} hint={t("telegram.customerHint")} />

      {mine.length > 0 && (
        <section className="shelf">
          <div className="shelf-head"><h2>{t("books2.mine")}</h2></div>
          <div className="rail">{mine.map((b) => <BookCard key={b.id} b={b} orgId={s.activeOrgId} />)}</div>
        </section>
      )}

      <section className="shelf">
        <div className="shelf-head"><h2>{t("store.categories")}</h2></div>
        <div className="cats">
          {subjects.map((x) => (
            <Link key={x} className="cat" href={`/workspace/catalog?subject=${encodeURIComponent(x)}`}><strong>{x}</strong><span>{t("catalog.count", { n: counts.get(x) ?? 0 })}</span></Link>
          ))}
        </div>
      </section>

      <section className="shelf">
        <div className="shelf-head"><h2>{t("store.recommended")}</h2><Link href="/workspace/catalog">{t("store.seeAll")} →</Link></div>
        <div className="rail">{rec.map((b) => <BookCard key={b.id} b={b} orgId={s.activeOrgId} />)}</div>
      </section>

      <section className="shelf">
        <div className="shelf-head"><h2>{t("store.newBooks")}</h2><Link href="/workspace/catalog">{t("store.seeAll")} →</Link></div>
        <div className="rail">{newest.map((b) => <BookCard key={b.id} b={b} orgId={s.activeOrgId} />)}</div>
      </section>

      {tg && (
        <section className="card request-card">
          <h2>{t("requests.customerTitle")}</h2>
          <p className="small muted" style={{ marginTop: 0 }}>{t("requests.customerHint")}</p>
          {linked
            ? <a className="btn tg-btn" href={`https://t.me/${process.env.TELEGRAM_BOT_USERNAME}`} target="_blank" rel="noopener">{t("requests.openBot")}</a>
            : <p className="small">{t("requests.customerNeedLink")}</p>}
          {requests.length > 0 && (
            <ul className="req-mini">
              {requests.map((r) => (
                <li key={r.id}><span>{r.fileName ?? "PDF"} <span className="small muted">· {formatDate(r.createdAt)}</span></span>
                  <span className={`badge req-${r.status.toLowerCase()}`}>{t(`requests.status.${r.status}`)}</span>
                  {r.status === "REJECTED" && r.decisionNote && <span className="small muted req-note">{r.decisionNote}</span>}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="info-strip"><Icon name="printer" size={22} /><span>{t("store.printNote")} {t("store.onDemand")}.</span></section>
    </>
  );
}
