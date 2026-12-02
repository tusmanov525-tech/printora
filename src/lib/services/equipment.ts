import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { parseSomToTiyin } from "@/lib/money";
import { SALARY_CATEGORY } from "@/lib/services/finance";

/**
 * 067 (PO 02.12.2026): «Uskunalar» — each machine with «every N days a service». The day it is due «Bugungi ishlar» and the
 * Owner's report remind; «Bajarildi» starts the count again. «Buzildi» / «Tuzatildi» with the reason and the cost; a cost
 * may be written into «Chiqim» (with «Moliya» rights). The state is read from the history, test and real apart.
 */
export const SOON_DAYS = 3;
export type ServiceState = "NONE" | "OK" | "SOON" | "DUE";
export type EventKind = "SERVICE" | "BREAKDOWN" | "REPAIRED";
export interface EquipmentEvent { id: string; kind: EventKind; date: string; note: string | null; costTiyin: number | null; inFinance: boolean }
export interface Machine {
  id: string; name: string; everyDays: number | null; serviceNote: string | null; isActive: boolean;
  lastService: string | null; nextService: string | null; serviceState: ServiceState; daysLeft: number | null;
  broken: { since: string; note: string } | null;
  breakdowns: number; costTiyin: number; events: EquipmentEvent[];
}

const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);

const every = z.union([z.string(), z.number(), z.null(), z.undefined()]).transform((v, c) => {
  const s = v == null ? "" : String(v).trim();
  if (s === "" || s === "0") return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 365) { c.addIssue({ code: "custom", message: "1 dan 365 kungacha (bo‘sh — muntazam ko‘rik yo‘q)" }); return z.NEVER; }
  return n;
});
const optText = (max: number) => z.string().trim().max(max, `Ko‘pi bilan ${max} belgi`).optional().nullable().transform((s) => (s ? s : null));
const cost = z.union([z.string(), z.number(), z.null()]).optional().transform((v, c) => {
  const s = v == null ? "" : String(v).replace(/\s/g, "");
  if (s === "" || s === "0") return null;
  const x = parseSomToTiyin(s);
  if (x == null || x <= 0) { c.addIssue({ code: "custom", message: "Summani so‘mda yozing" }); return z.NEVER; }
  return x;
});
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana noto‘g‘ri");
const fields = { name: z.string().trim().min(2, "Kamida 2 belgi").max(60, "Ko‘pi bilan 60 belgi"), everyDays: every, serviceNote: optText(200) };
const money = { cost, toFinance: z.boolean().optional().default(false), account: z.enum(["CASH", "BANK", "CARD"]).optional(), categoryId: z.string().uuid().optional() };
const id = z.string().uuid();

export const equipmentAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), ...fields }),
  z.object({ action: z.literal("edit"), id, ...fields }),
  z.object({ action: z.literal("toggle"), id, isActive: z.boolean() }),
  z.object({ action: z.literal("service"), id, date: ymd, note: optText(500), ...money }),
  z.object({ action: z.literal("breakdown"), id, date: ymd, note: z.string().trim().min(3, "Nima bo‘lganini yozing").max(500) }),
  z.object({ action: z.literal("repaired"), id, date: ymd, note: optText(500), ...money }),
]).superRefine((v, c) => {
  if ((v.action === "service" || v.action === "repaired") && v.toFinance) {
    if (!v.cost) c.addIssue({ code: "custom", message: "Moliyaga yozish uchun summani kiriting", path: ["cost"] });
    if (!v.account) c.addIssue({ code: "custom", message: "Kassani tanlang", path: ["account"] });
    if (!v.categoryId) c.addIssue({ code: "custom", message: "Chiqim turini tanlang", path: ["categoryId"] });
  }
});
export type EquipmentAction = z.infer<typeof equipmentAction>;
export class EquipmentError extends Error {}

export async function listEquipment(ctx: Ctx, today: string): Promise<Machine[]> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  const isTest = localTestMode();
  const { machines, events } = await withContext(ctx, async (db) => ({
    machines: (await db.query(
      "select id, name, service_every_days, service_note, is_active, starts_on::text as starts from equipment order by is_active desc, name")).rows,
    events: (await db.query(
      `select id, equipment_id, kind, event_date::text as d, note, cost_tiyin, finance_entry_id
         from equipment_events where is_test = $1 order by event_date desc, id desc`, [isTest])).rows,
  }));
  return machines.map((m): Machine => {
    const ev = events.filter((e) => e.equipment_id === m.id);
    const lastService = ev.find((e) => e.kind === "SERVICE")?.d ?? null;
    // broken: the latest breakdown/repair is a breakdown
    const lastBR = ev.find((e) => e.kind === "BREAKDOWN" || e.kind === "REPAIRED");
    const broken = lastBR?.kind === "BREAKDOWN" ? { since: lastBR.d as string, note: lastBR.note as string } : null;
    const every = m.service_every_days as number | null;
    const next = every ? addDays(lastService ?? m.starts, every) : null;
    const daysLeft = next ? daysBetween(today, next) : null;
    const serviceState: ServiceState = !m.is_active || daysLeft == null ? "NONE" : daysLeft <= 0 ? "DUE" : daysLeft <= SOON_DAYS ? "SOON" : "OK";
    return {
      id: m.id, name: m.name, everyDays: every, serviceNote: m.service_note, isActive: m.is_active,
      lastService, nextService: next, serviceState, daysLeft, broken: m.is_active ? broken : null,
      breakdowns: ev.filter((e) => e.kind === "BREAKDOWN").length,
      costTiyin: ev.reduce((s, e) => s + Number(e.cost_tiyin ?? 0), 0),
      events: ev.slice(0, 20).map((e) => ({ id: String(e.id), kind: e.kind, date: e.d, note: e.note, costTiyin: e.cost_tiyin == null ? null : Number(e.cost_tiyin), inFinance: e.finance_entry_id != null })),
    };
  });
}

/** for «Bugungi ishlar» and the Owner's report: broken machines and services due (today or late) */
export async function equipmentAlerts(ctx: Ctx, today: string): Promise<{ name: string; broken: boolean }[]> {
  return (await listEquipment(ctx, today)).filter((m) => m.broken || m.serviceState === "DUE")
    .sort((a, b) => Number(!!b.broken) - Number(!!a.broken)).map((m) => ({ name: m.name, broken: !!m.broken }));
}

/** expense types a cost may go to (active, not «Ish haqi») */
export async function costCategories(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  if (ctx.zone !== "internal") throw new Error("staff only");
  return withContext(ctx, async (db) => (await db.query(
    "select id, name from finance_categories where kind = 'EXPENSE' and is_active and name <> $1 order by name", [SALARY_CATEGORY])).rows);
}

export async function applyEquipment(ctx: Ctx, a: EquipmentAction, today: string, opts: { canFinance: boolean }): Promise<void> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new Error("staff only");
  const isTest = localTestMode();
  try {
    await withContext(ctx, async (db) => {
      const log = (action: string, entity: string, entityId: string, details: Record<string, unknown>) =>
        audit(db, { zone: "internal", actorUserId: ctx.userId!, action, entity, entityId, details });
      if (a.action === "add") {
        const nid = (await db.query(
          "insert into equipment(name, service_every_days, service_note, starts_on, created_by, updated_by) values ($1, $2, $3, $4::date, $5, $5) returning id",
          [a.name, a.everyDays, a.serviceNote, today, ctx.userId])).rows[0].id;
        await log("equipment.add", "equipment", nid, { name: a.name, every_days: a.everyDays });
        return;
      }
      if (a.action === "edit") {
        const old = (await db.query("select name, service_every_days, service_note from equipment where id = $1", [a.id])).rows[0];
        if (!old) throw new EquipmentError("Topilmadi");
        await db.query("update equipment set name = $2, service_every_days = $3, service_note = $4, updated_by = $5, updated_at = now() where id = $1",
          [a.id, a.name, a.everyDays, a.serviceNote, ctx.userId]);
        await log("equipment.edit", "equipment", a.id, { old: { name: old.name, every_days: old.service_every_days, note: old.service_note }, new: { name: a.name, every_days: a.everyDays, note: a.serviceNote } });
        return;
      }
      if (a.action === "toggle") {
        const r = await db.query("update equipment set is_active = $2, updated_by = $3, updated_at = now() where id = $1 returning id", [a.id, a.isActive, ctx.userId]);
        if (!r.rowCount) throw new EquipmentError("Topilmadi");
        await log("equipment.toggle", "equipment", a.id, { is_active: a.isActive });
        return;
      }
      // an event: one at a time per machine
      if (a.date > today) throw new EquipmentError("Kelajakdagi sana bo‘lmaydi");
      const m = (await db.query("select name, is_active from equipment where id = $1 for update", [a.id])).rows[0];
      if (!m) throw new EquipmentError("Topilmadi");
      if (!m.is_active) throw new EquipmentError("Bu uskuna ro‘yxatdan chiqarilgan");
      const last = (await db.query(
        "select kind, event_date::text as d from equipment_events where equipment_id = $1 and is_test = $2 and kind in ('BREAKDOWN', 'REPAIRED') order by event_date desc, id desc limit 1", [a.id, isTest])).rows[0];
      const broken = last?.kind === "BREAKDOWN";
      if (a.action === "breakdown" && broken) throw new EquipmentError("Bu uskuna allaqachon buzilgan deb belgilangan");
      if (a.action === "repaired" && !broken) throw new EquipmentError("Bu uskuna buzilgan deb belgilanmagan");
      // the order of breakdowns and repairs is kept by date
      if ((a.action === "repaired" || a.action === "breakdown") && last && a.date < last.d) throw new EquipmentError("Sana oldingi yozuvdan (" + last.d + ") oldin bo‘lmaydi");
      let entryId: string | null = null;
      if ((a.action === "service" || a.action === "repaired") && a.toFinance && a.cost) {
        if (!opts.canFinance) throw new EquipmentError("Moliyaga yozish uchun «Moliya» huquqi kerak");
        const c = (await db.query("select kind, name, is_active from finance_categories where id = $1", [a.categoryId])).rows[0];
        if (!c || c.kind !== "EXPENSE" || !c.is_active || c.name === SALARY_CATEGORY) throw new EquipmentError("Chiqim turini tanlang");
        const note = `${m.name}: ${a.action === "service" ? "ko‘rik" : "ta’mir"}${a.note ? " — " + a.note : ""}`.slice(0, 500);
        entryId = String((await db.query(
          `insert into finance_entries(kind, account, category_id, amount_tiyin, entry_date, note, is_test, created_by)
           values ('EXPENSE', $1, $2, $3, $4::date, $5, $6, $7) returning id`, [a.account, a.categoryId, a.cost, a.date, note, isTest, ctx.userId])).rows[0].id);
        await log("finance.expense", "finance_entries", entryId, { account: a.account, amount_tiyin: a.cost, equipment_id: a.id });
      }
      const costT = a.action === "breakdown" ? null : a.cost;
      const ev = (await db.query(
        `insert into equipment_events(equipment_id, kind, event_date, note, cost_tiyin, finance_entry_id, is_test, created_by)
         values ($1, $2, $3::date, $4, $5, $6, $7, $8) returning id`,
        [a.id, a.action.toUpperCase(), a.date, a.note, costT, entryId, isTest, ctx.userId])).rows[0].id;
      await log(`equipment.${a.action}`, "equipment_events", String(ev), { equipment_id: a.id, date: a.date, cost_tiyin: costT, finance_entry_id: entryId });
    });
  } catch (e) {
    const code = (e as { code?: string }).code, constraint = (e as { constraint?: string }).constraint;
    if (code === "23505" && constraint === "equipment_name") throw new EquipmentError("Bunday nom bor");
    if (code === "23514" && (constraint === "equipment_events_not_future" || constraint === "finance_entries_not_future")) throw new EquipmentError("Kelajakdagi sana bo‘lmaydi");
    throw e;
  }
}
