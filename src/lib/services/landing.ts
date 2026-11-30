import type { TariffItem, TariffRule, PriceKind } from "@/lib/pricing";
import type { CalcFormat, CalcPaper } from "@/components/PriceCalculator";
import { todayTashkent } from "@/lib/services/messages";
import { z } from "zod";
import { audit } from "@/lib/audit";
import type { Ctx } from "@/lib/db";
import { withContext } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";

/** PO 27.11.2026 (037): the shop window of the landing page — only what visitors may see (no customer data). */
export interface PublicBook { id: string; title: string; subject: string; level: string | null; pages: number | null; priceTiyin: number }

export async function publicCatalog(q = ""): Promise<{ books: PublicBook[]; all: PublicBook[] }> {
  const rows = await withContext({ zone: "auth" }, async (db) =>
    (await db.query("select id, title, subject, level, pages, price_tiyin from public_catalog($1, 120)", [localTestMode()])).rows);
  const all: PublicBook[] = rows.map((r) => ({ id: r.id, title: r.title, subject: r.subject, level: r.level ?? null, pages: r.pages ?? null, priceTiyin: Number(r.price_tiyin) }));
  const needle = q.trim().toLowerCase().slice(0, 80);
  return { all, books: needle ? all.filter((b) => b.title.toLowerCase().includes(needle) || b.subject.toLowerCase().includes(needle)) : all };
}

// ---- 038 (PO 27.11.2026): contacts and texts of the landing page, edited by the Owner ----

export interface SiteSettings { phone: string | null; address: string | null; hours: string | null; telegramUrl: string | null; instagramUrl: string | null; heroTitle: string | null; heroLead: string | null; showPrices: boolean; deliveryFreeFrom: number; creditMarkupPct: number; fastPayDays: number }
const toSite = (r: Record<string, unknown> | undefined): SiteSettings => ({
  phone: (r?.phone as string) ?? null, address: (r?.address as string) ?? null, hours: (r?.hours as string) ?? null,
  telegramUrl: (r?.telegram_url as string) ?? null, instagramUrl: (r?.instagram_url as string) ?? null,
  heroTitle: (r?.hero_title as string) ?? null, heroLead: (r?.hero_lead as string) ?? null, showPrices: r?.show_prices !== false, deliveryFreeFrom: Number(r?.delivery_free_from ?? 100),
    // 048/050: the nasiya terms are read only by PRINTORA here (getSiteSettings); visitors never get them
    creditMarkupPct: Number(r?.credit_markup_pct ?? 0), fastPayDays: Number(r?.fast_pay_days ?? 7) });

export async function publicSite(): Promise<SiteSettings> {
  return withContext({ zone: "auth" }, async (db) => toSite((await db.query("select * from public_site()")).rows[0]));
}
const opt = (max: number) => z.string().trim().max(max).optional().transform((x) => (x ? x : null));
export const siteInput = z.object({
  phone: opt(40), address: opt(200), hours: opt(100),
  telegramUrl: opt(80).refine((x) => !x || /^https:\/\/t\.me\/[A-Za-z0-9_+/-]{1,64}$/.test(x), "Telegram manzili https://t.me/... ko‘rinishida bo‘lsin"),
  instagramUrl: opt(100).refine((x) => !x || /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9_.]{1,64}\/?$/.test(x), "Instagram manzili https://instagram.com/... ko‘rinishida bo‘lsin"),
  heroTitle: opt(120).refine((x) => !x || x.length >= 5, "Sarlavha kamida 5 belgi"),
  heroLead: opt(400).refine((x) => !x || x.length >= 10, "Matn kamida 10 belgi"),
  showPrices: z.boolean(),
  deliveryFreeFrom: z.coerce.number().int("Butun son").min(1, "Kamida 1").max(100000).optional(),
  // 048 (PO 30.11.2026): nasiya surcharge % (0 = off) and the fast-payment days
  creditMarkupPct: z.coerce.number().min(0, "0 dan kam bo‘lmaydi").max(50, "Ko‘pi bilan 50%").optional(),
  fastPayDays: z.coerce.number().int("Butun son").min(1, "Kamida 1 kun").max(60, "Ko‘pi bilan 60 kun").optional(),
});
export async function getSiteSettings(ctx: Ctx): Promise<SiteSettings> {
  return withContext(ctx, async (db) => toSite((await db.query("select * from site_settings where id = 1")).rows[0]));
}
export async function saveSiteSettings(ctx: Ctx, a: z.infer<typeof siteInput>): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  await withContext(ctx, async (db) => {
    await db.query(
      `update site_settings set phone = $1, address = $2, hours = $3, telegram_url = $4, instagram_url = $5, hero_title = $6, hero_lead = $7, show_prices = $8,
         delivery_free_from = coalesce($10, delivery_free_from), credit_markup_pct = coalesce($11, credit_markup_pct), fast_pay_days = coalesce($12, fast_pay_days),
         updated_by = $9, updated_at = now() where id = 1`,
      [a.phone, a.address, a.hours, a.telegramUrl, a.instagramUrl, a.heroTitle, a.heroLead, a.showPrices, ctx.userId, a.deliveryFreeFrom ?? null, a.creditMarkupPct ?? null, a.fastPayDays ?? null]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, action: "site.settings", entity: "site_settings", entityId: "1", details: { ...a } });
  });
}

// ---- 039 (PO 27.11.2026): the price calculator for visitors — the same data a customer's calculator gets ----

export interface PublicTariff { items: TariffItem[]; rules: TariffRule[]; formats: CalcFormat[]; papers: CalcPaper[] }
export async function publicTariff(): Promise<PublicTariff> {
  const j = await withContext({ zone: "auth" }, async (db) => (await db.query("select public_tariff($1::date) as t", [todayTashkent()])).rows[0].t);
  type R = Record<string, unknown>;
  return {
    items: (j.items as R[]).map((x) => ({ id: String(x.id), kind: x.kind as PriceKind, name: String(x.name), priceTiyin: Number(x.price_tiyin), formatCode: (x.format_code as string) ?? null })),
    rules: (j.rules as R[]).map((x) => ({ id: String(x.id), minCopies: Number(x.min_copies), discountPercent: Number(x.discount_percent), note: (x.note as string) ?? null })),
    formats: (j.formats as R[]).map((x) => ({ id: String(x.id), code: String(x.code), coverItemId: (x.cover_item_id as string) ?? null, isDefault: x.is_default === true })),
    papers: (j.papers as R[]).map((x) => ({ id: String(x.id), name: String(x.name), perPageTiyin: Number(x.per_page_tiyin), isDefault: x.is_default === true, formatId: String(x.format_id) })),
  };
}
