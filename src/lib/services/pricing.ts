import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { MAX_PRICE_TIYIN, parseSomToTiyin } from "@/lib/money";
import type { PriceKind, TariffItem, TariffRule } from "@/lib/pricing";

/**
 * "Kitob narxi kalkulyatori" (PO 14.11.2026, migration 016): services with dated prices and quantity rules.
 * A new price counts from its date; earlier prices never change (the database refuses it).
 */
const TZ = "Asia/Tashkent";
export const todayTashkent = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;

export interface PricePoint { priceTiyin: number; validFrom: string; setBy: string | null }
export interface AdminItem extends TariffItem { sort: number; isActive: boolean; validFrom: string | null; next: PricePoint | null; history: PricePoint[] }
export interface AdminRule extends TariffRule { isActive: boolean }

export class PricingError extends Error {
  constructor(public code: "not_found" | "past_date" | "not_allowed", message: string) { super(message); }
}
const staffOnly = (ctx: Ctx) => { if (ctx.zone !== "internal") throw new PricingError("not_allowed", "Faqat PRINTORA xodimi"); };

/** Active services with the price in force on `onDate` (default: today, Tashkent) and active rules — for calculating. */
export async function getTariff(ctx: Ctx, onDate: string = todayTashkent()): Promise<{ items: TariffItem[]; rules: TariffRule[]; onDate: string }> {
  return withContext(ctx, async (db) => {
    const items = await db.query(
      `select i.id, i.kind, i.name, i.format_code,
              (select p.price_tiyin from price_item_prices p where p.item_id = i.id and p.valid_from <= $1::date order by p.valid_from desc limit 1) as price
         from price_items i where i.is_active order by i.kind = 'PAGE' desc, i.kind, i.sort, i.name`, [onDate]);
    const rules = await db.query("select id, min_copies, discount_percent, note from price_rules where is_active order by min_copies");
    return {
      onDate,
      items: items.rows.map((r) => ({ id: r.id, kind: r.kind as PriceKind, name: r.name, priceTiyin: r.price == null ? null : Number(r.price), formatCode: r.format_code ?? null })),
      rules: rules.rows.map((r) => ({ id: r.id, minCopies: r.min_copies, discountPercent: Number(r.discount_percent), note: r.note ?? null })),
    };
  });
}

/** Everything for the admin page: all services (also removed ones) with current, upcoming and past prices; all rules. */
export async function getAdminTariff(ctx: Ctx): Promise<{ items: AdminItem[]; rules: AdminRule[]; today: string }> {
  staffOnly(ctx);
  const today = todayTashkent();
  return withContext(ctx, async (db) => {
    const items = await db.query("select id, kind, name, sort, is_active, format_code from price_items order by is_active desc, kind = 'PAGE' desc, kind, sort, name");
    const prices = await db.query(
      `select p.item_id, p.price_tiyin, to_char(p.valid_from, 'YYYY-MM-DD') as valid_from, u.full_name
         from price_item_prices p left join users u on u.id = p.set_by order by p.valid_from desc`);
    const rules = await db.query("select id, min_copies, discount_percent, note, is_active from price_rules order by is_active desc, min_copies");
    return {
      today,
      items: items.rows.map((i) => {
        const all: PricePoint[] = prices.rows.filter((p) => p.item_id === i.id)
          .map((p) => ({ priceTiyin: Number(p.price_tiyin), validFrom: p.valid_from as string, setBy: p.full_name ?? null }));
        const current = all.find((p) => p.validFrom <= today) ?? null;
        const upcoming = all.filter((p) => p.validFrom > today);
        return {
          id: i.id, kind: i.kind as PriceKind, name: i.name, sort: i.sort, isActive: i.is_active, formatCode: i.format_code ?? null,
          priceTiyin: current?.priceTiyin ?? null, validFrom: current?.validFrom ?? null,
          next: upcoming.length ? upcoming[upcoming.length - 1] : null, history: all,
        };
      }),
      rules: rules.rows.map((r) => ({ id: r.id, minCopies: r.min_copies, discountPercent: Number(r.discount_percent), note: r.note ?? null, isActive: r.is_active })),
    };
  });
}

const price = z.string().transform((s, c) => {
  const v = parseSomToTiyin(s);
  if (v === null || v > MAX_PRICE_TIYIN) { c.addIssue({ code: z.ZodIssueCode.custom, message: "Narx noto‘g‘ri (masalan: 250)" }); return z.NEVER; }
  return v;
});
const date = z.string().refine(isDate, "Sana noto‘g‘ri");
const name = z.string().trim().min(2, "Kamida 2 belgi").max(80);
const percent = z.coerce.number().min(0, "0 dan 100 gacha").max(100, "0 dan 100 gacha").transform((n) => Math.round(n * 100) / 100);
const note = z.string().trim().max(200).optional().transform((s) => (s ? s : null));
const minCopies = z.coerce.number().int("Butun son").min(1, "Kamida 1").max(1_000_000);

/** One endpoint, one action per request. */
export const pricingAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("addItem"), kind: z.enum(["PAGE", "COVER", "EXTRA"]), name, price: price.optional(), validFrom: date.optional() }),
  z.object({ action: z.literal("setPrice"), itemId: z.string().uuid(), price, validFrom: date }),
  z.object({ action: z.literal("renameItem"), itemId: z.string().uuid(), name }),
  z.object({ action: z.literal("setItemActive"), itemId: z.string().uuid(), isActive: z.boolean() }),
  // 041 (PO 29.11.2026): which format a page price is for — the calculator shows only the chosen format's pages
  z.object({ action: z.literal("setItemFormat"), itemId: z.string().uuid(), formatCode: z.enum(["A4", "A5", ""]).transform((x) => x || null) }),
  z.object({ action: z.literal("addRule"), minCopies, discountPercent: percent, note }),
  z.object({ action: z.literal("updateRule"), ruleId: z.string().uuid(), minCopies, discountPercent: percent, note, isActive: z.boolean() }),
]).superRefine((v, c) => {
  if ((v.action === "addRule" || v.action === "updateRule") && !(v.discountPercent > 0) && !v.note) {
    c.addIssue({ code: "custom", path: ["note"], message: "Chegirma foizi yoki izohdan biri kerak" });
  }
});
export type PricingAction = z.infer<typeof pricingAction>;

export async function applyPricingAction(ctx: Ctx, a: PricingAction): Promise<void> {
  staffOnly(ctx);
  const today = todayTashkent();
  await withContext(ctx, async (db) => {
    const log = (action: string, entityId: string, details: Record<string, unknown>) =>
      audit(db, { zone: ctx.zone, actorUserId: ctx.userId, action, entity: "price", entityId, details });
    // a price for today or later; the same day (or a future day) may be corrected, a past day never (016)
    const setPrice = async (itemId: string, priceTiyin: number, validFrom: string) => {
      if (validFrom < today) throw new PricingError("past_date", "Narx bugundan yoki keyingi sanadan boshlanadi — o‘tgan sanaga kiritib bo‘lmaydi");
      await db.query(
        `insert into price_item_prices(item_id, price_tiyin, valid_from, set_by) values ($1,$2,$3,$4)
         on conflict on constraint price_item_prices_one_per_day do update set price_tiyin = excluded.price_tiyin, set_by = excluded.set_by`,
        [itemId, priceTiyin, validFrom, ctx.userId]);
      await log("price.set", itemId, { price_tiyin: priceTiyin, valid_from: validFrom });
    };
    const mustExist = (n: number | null) => { if (!n) throw new PricingError("not_found", "Topilmadi"); };
    switch (a.action) {
      case "addItem": {
        const sort = (await db.query("select coalesce(max(sort), 0) + 10 as s from price_items where kind = $1", [a.kind])).rows[0].s;
        const id = (await db.query("insert into price_items(kind, name, sort, created_by) values ($1,$2,$3,$4) returning id", [a.kind, a.name, sort, ctx.userId])).rows[0].id;
        await log("price.item_add", id, { kind: a.kind, name: a.name });
        if (a.price !== undefined) await setPrice(id, a.price, a.validFrom ?? today);
        break;
      }
      case "setPrice":
        mustExist((await db.query("select 1 from price_items where id = $1", [a.itemId])).rowCount);
        await setPrice(a.itemId, a.price, a.validFrom);
        break;
      case "renameItem":
        mustExist((await db.query("update price_items set name = $2 where id = $1", [a.itemId, a.name])).rowCount);
        await log("price.item_rename", a.itemId, { name: a.name });
        break;
      case "setItemFormat":
        mustExist((await db.query("update price_items set format_code = $2 where id = $1 and kind = 'PAGE'", [a.itemId, a.formatCode])).rowCount);
        await log("price.item_format", a.itemId, { format_code: a.formatCode });
        break;
      case "setItemActive":
        mustExist((await db.query("update price_items set is_active = $2 where id = $1", [a.itemId, a.isActive])).rowCount);
        await log("price.item_active", a.itemId, { is_active: a.isActive });
        break;
      case "addRule": {
        const id = (await db.query("insert into price_rules(min_copies, discount_percent, note, updated_by) values ($1,$2,$3,$4) returning id",
          [a.minCopies, a.discountPercent, a.note, ctx.userId])).rows[0].id;
        await log("price.rule_add", id, { min_copies: a.minCopies, discount_percent: a.discountPercent, note: a.note });
        break;
      }
      case "updateRule":
        mustExist((await db.query(
          "update price_rules set min_copies = $2, discount_percent = $3, note = $4, is_active = $5, updated_at = now(), updated_by = $6 where id = $1",
          [a.ruleId, a.minCopies, a.discountPercent, a.note, a.isActive, ctx.userId])).rowCount);
        await log("price.rule_update", a.ruleId, { min_copies: a.minCopies, discount_percent: a.discountPercent, note: a.note, is_active: a.isActive });
        break;
    }
  });
}
