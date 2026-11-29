import Link from "next/link";
import Cover from "@/components/Cover";
import Icon from "@/components/Icon";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import type { PublicBook, PublicTariff, SiteSettings } from "@/lib/services/landing";
import PriceCalculator from "@/components/PriceCalculator";

/**
 * PO 27.11.2026: «Saytga bitta landing page qilishimiz kerak.» Layout ideas taken from the PO's sample (a book shop
 * landing: hero with books on a shelf, featured books, a catalog grid, subjects, steps) — in PRINTORA's own brand
 * and words, with the real catalog. Visitors order after signing in (phone + code) or through the Telegram bot.
 */
export default function Landing({ books, all, q, bot, site, tariff }: { books: PublicBook[]; all: PublicBook[]; q: string; bot: string | null; site: SiteSettings; tariff: PublicTariff }) {
  // 039: the calculator — only when prices are shown and there is something to count
  const calc = site.showPrices && tariff.items.some((i) => i.kind === "PAGE");
  const tel = site.phone ? `tel:${site.phone.replace(/[^+\d]/g, "")}` : null;
  const order = "/login";
  const tg = bot ? `https://t.me/${bot}` : null;
  // three books of different subjects look like a real shelf
  const hero = [...new Map(all.map((b) => [b.subject, b])).values()].slice(0, 3);
  const featured = all.slice(0, 4);
  const subjects = [...all.reduce((m, b) => m.set(b.subject, [...(m.get(b.subject) ?? []), b]), new Map<string, PublicBook[]>())]
    .sort((a, b) => b[1].length - a[1].length).slice(0, 6);
  const year = new Date().getFullYear();
  const price = (b: PublicBook) => (site.showPrices ? t("lp.priceFrom", { sum: formatUZS(b.priceTiyin) }) : "");
  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-wrap lp-top-in">
          <Link href="/" className="lp-logo"><img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={128} height={42} /></Link>
          <nav className="lp-nav" aria-label={t("lp.menu")}>
            <a href="#katalog">{t("lp.nav.catalog")}</a>
            <a href="#fanlar" className="lp-nav-opt">{t("lp.nav.subjects")}</a>
            {calc && <a href="#narx">{t("lp.nav.calc")}</a>}
            <a href="#qanday">{t("lp.nav.how")}</a>
            <a href="#kimlar" className="lp-nav-opt">{t("lp.nav.who")}</a>
            {(site.phone || site.address) && <a href="#aloqa">{t("lp.contacts")}</a>}
          </nav>
          {/* PO 29.11.2026: «juda tiqilinch» — fewer things in the header; Telegram stays in the hero and «Aloqa» */}
          <div className="lp-top-actions">
            {tel && <a className="lp-phone lp-hide-md" href={tel}>{site.phone}</a>}
            <Link className="btn secondary lp-hide-sm" href="/signup">{t("signup.link")}</Link>
            <Link className="btn" href={order}>{t("lp.signIn")}</Link>
          </div>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-text">
            <div className="lp-eyebrow">{t("app.tagline")}</div>
            <h1>{site.heroTitle ?? t("lp.heroTitle")}</h1>
            <p className="lp-lead">{site.heroLead ?? t("lp.heroLead")}</p>
            <form action="/#katalog" className="lp-search" role="search">
              <Icon name="search" size={18} />
              <input type="search" name="q" defaultValue={q} placeholder={t("lp.searchPh")} aria-label={t("lp.searchPh")} />
              <button className="btn">{t("lp.search")}</button>
            </form>
            <div className="lp-hero-cta">
              <Link className="btn lp-big" href={order}>{t("lp.orderNow")}</Link>
              {tg && <a className="btn secondary lp-big" href={tg} target="_blank" rel="noopener">{t("lp.orderTelegram")}</a>}
            </div>
            <ul className="lp-facts">
              <li><strong>{all.length}</strong> {t("lp.factBooks")}</li>
              <li><strong>A4 · A5</strong> {t("lp.factFormats")}</li>
              <li><strong>{t("lp.factDeliveryStrong")}</strong> {t("lp.factDelivery")}</li>
            </ul>
          </div>
          <div className="lp-shelf" aria-hidden>
            <div className="lp-shelf-books">
              {hero.map((b, i) => <div key={b.id} className={`lp-shelf-book b${i}`}><Cover title={b.title} subject={b.subject} level={b.level} large /></div>)}
            </div>
            <div className="lp-shelf-board" />
          </div>
        </div>
      </section>

      {featured.length > 0 && (
        <section className="lp-sec">
          <div className="lp-wrap">
            <div className="lp-sec-head"><h2>{t("lp.featured")}</h2><Link href={order} className="lp-more">{t("lp.allBooks")} →</Link></div>
            <div className="lp-featured">
              {featured.map((b) => (
                <article key={b.id} className="lp-fcard">
                  <div className="lp-fcover"><Cover title={b.title} subject={b.subject} level={b.level} /></div>
                  <div className="lp-fbody">
                    <h3>{b.title}</h3>
                    <div className="small muted">{b.subject}{b.level ? ` · ${b.level}` : ""}</div>
                    {b.pages && <div className="small muted">{t("lp.pages", { n: b.pages })}</div>}
                    <div className="lp-price">{price(b)}</div>
                    <Link className="btn small" href={order}>{t("lp.order")}</Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="lp-sec lp-alt" id="katalog">
        <div className="lp-wrap">
          <div className="lp-sec-head"><h2>{q ? t("lp.found", { q, n: books.length }) : t("lp.catalog")}</h2>{q && <Link href="/#katalog" className="lp-more">{t("lp.clear")}</Link>}</div>
          {books.length === 0 ? <p className="muted">{t("lp.nothing")}</p> : (
            <div className="lp-grid">
              {books.slice(0, 18).map((b) => (
                <Link key={b.id} href={order} className="lp-gitem">
                  <Cover title={b.title} subject={b.subject} level={b.level} />
                  <div className="lp-gtitle">{b.title}</div>
                  <div className="small muted">{b.subject}</div>
                  <div className="lp-price sm">{price(b)}</div>
                </Link>
              ))}
            </div>
          )}
          {books.length > 18 && <p style={{ textAlign: "center" }}><Link className="btn secondary" href={order}>{t("lp.seeAll", { n: books.length })}</Link></p>}
        </div>
      </section>

      {subjects.length > 0 && (
        <section className="lp-sec" id="fanlar">
          <div className="lp-wrap">
            <div className="lp-sec-head"><h2>{t("lp.bySubject")}</h2></div>
            <div className="lp-subjects">
              {subjects.map(([s, list]) => (
                <Link key={s} href={`/?q=${encodeURIComponent(s)}#katalog`} className="lp-subj">
                  <div><strong>{s}</strong><div className="small muted">{t("lp.booksN", { n: list.length })}</div></div>
                  <div className="lp-fan" aria-hidden>{list.slice(0, 3).map((b) => <Cover key={b.id} title={b.title} subject={b.subject} level={b.level} small />)}</div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {calc && (
        <section className="lp-sec lp-alt" id="narx">
          <div className="lp-wrap">
            <div className="lp-sec-head"><div><h2>{t("lp.calcTitle")}</h2><p className="small muted" style={{ margin: "6px 0 0" }}>{t("lp.calcHint")}</p></div></div>
            <div className="card lp-calc"><PriceCalculator items={tariff.items} rules={tariff.rules} papers={tariff.papers} formats={tariff.formats} /></div>
            <div className="lp-hero-cta"><Link className="btn lp-big" href={order}>{t("lp.orderNow")}</Link>
              {tg && <a className="btn secondary lp-big" href={tg} target="_blank" rel="noopener">{t("lp.orderTelegram")}</a>}</div>
          </div>
        </section>
      )}

      <section className="lp-sec" id="qanday">
        <div className="lp-wrap">
          <div className="lp-sec-head"><h2>{t("lp.howTitle")}</h2></div>
          <ol className="lp-steps">
            {[1, 2, 3, 4].map((n) => (
              <li key={n}><span className="lp-step-n">{n}</span><strong>{t(`lp.step${n}`)}</strong><span className="small muted">{t(`lp.step${n}Text`)}</span></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-sec" id="kimlar">
        <div className="lp-wrap">
          <div className="lp-sec-head"><h2>{t("lp.whoTitle")}</h2></div>
          <div className="lp-who">
            {(["school", "center", "tutor"] as const).map((k) => (
              <div key={k} className="lp-who-card"><Icon name={k === "school" ? "home" : k === "center" ? "users" : "book"} size={26} /><strong>{t(`lp.who.${k}`)}</strong><span className="small muted">{t(`lp.who.${k}Text`)}</span></div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-cta">
        <div className="lp-wrap lp-cta-in">
          <div><h2>{t("lp.ctaTitle")}</h2><p>{t("lp.ctaText")}</p></div>
          <div className="lp-hero-cta">
            <Link className="btn lp-big lp-white" href="/signup">{t("signup.link")}</Link>
            {tg && <a className="btn secondary lp-big lp-ghost" href={tg} target="_blank" rel="noopener">{t("lp.orderTelegram")}</a>}
          </div>
        </div>
      </section>

      {(site.phone || site.address || site.hours || site.telegramUrl || site.instagramUrl) && (
        <section className="lp-sec" id="aloqa">
          <div className="lp-wrap">
            <div className="lp-sec-head"><h2>{t("lp.contacts")}</h2></div>
            <div className="lp-contacts">
              {site.phone && <a className="lp-contact" href={tel!}><span className="small muted">{t("site.phone")}</span><strong>{site.phone}</strong></a>}
              {site.address && <div className="lp-contact"><span className="small muted">{t("site.address")}</span><strong>{site.address}</strong></div>}
              {site.hours && <div className="lp-contact"><span className="small muted">{t("site.hours")}</span><strong>{site.hours}</strong></div>}
              {site.telegramUrl && <a className="lp-contact" href={site.telegramUrl} target="_blank" rel="noopener"><span className="small muted">Telegram</span><strong>{site.telegramUrl.replace("https://", "")}</strong></a>}
              {site.instagramUrl && <a className="lp-contact" href={site.instagramUrl} target="_blank" rel="noopener"><span className="small muted">Instagram</span><strong>{site.instagramUrl.replace(/^https:\/\/(www\.)?/, "")}</strong></a>}
            </div>
          </div>
        </section>
      )}

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <div><img src="/brand/printora-logo-color.svg" alt={t("app.name")} width={110} height={36} /><div className="small muted">{t("app.tagline")}</div></div>
          <nav className="lp-foot-links">
            <a href="#katalog">{t("lp.nav.catalog")}</a><a href="#qanday">{t("lp.nav.how")}</a>
            <Link href={order}>{t("lp.signIn")}</Link>{tg && <a href={tg} target="_blank" rel="noopener">Telegram</a>}
          </nav>
          <div className="small muted">{site.phone && <>{site.phone} · </>}{site.address && <>{site.address} · </>}© {year} PRINTORA</div>
        </div>
      </footer>
    </div>
  );
}
