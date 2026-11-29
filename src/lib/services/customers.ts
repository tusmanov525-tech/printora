import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { normalizePhone } from "@/lib/phone";
import { ORDER_PREFIX_RE } from "@/lib/orderNumber";
import { localTestMode } from "@/lib/testMode";
import { DEBT_STATUSES } from "@/lib/services/payments";

const phone = z.string().transform((s, ctx) => {
  const p = normalizePhone(s);
  if (!p) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Telefon raqami noto‘g‘ri (masalan: 90 123 45 67)" });
    return z.NEVER;
  }
  return p;
});

/** D-64: PRINTORA registers customer organisations; no self-registration in v0.1. */
export const customerInput = z.object({
  orgName: z.string().trim().min(2, "Kamida 2 belgi").max(200),
  address: z.string().trim().max(300).optional().transform((s) => (s ? s : null)),
  ownerName: z.string().trim().min(2, "Kamida 2 belgi").max(120),
  ownerPhone: phone,
  // Q-50 / D-66: order number prefix — given now, unique, never changed afterwards (enforced by the database)
  orderPrefix: z.string().trim().transform((s) => s.toUpperCase())
    .pipe(z.string().regex(ORDER_PREFIX_RE, "2–4 ta lotin harfi (A–Z), masalan: TMA")),
});
export type CustomerInput = z.infer<typeof customerInput>;

export class PhoneTakenError extends Error {}
export class PrefixTakenError extends Error {}
/** The owner phone belongs to a test account but the new organisation is real (or the other way round). */
export class TestDataMixError extends Error {}

/**
 * D-64: PRINTORA registers a customer organisation and its owner.
 * is_test is decided ONLY by the server (local test mode, PO 2026-11-09) — `input` has no such field and
 * customerInput strips unknown keys, so a request cannot set it. The database refuses mixing test and
 * real data in memberships and orders (008_test_data_separation.sql).
 */
export async function registerCustomer(ctx: Ctx, input: CustomerInput, orgType: "CENTER" | "SCHOOL" | "TUTOR" = "CENTER") {
  const isTest = localTestMode();
  return withContext(ctx, async (db) => {
    const taken = await db.query("select 1 from organizations where order_prefix = $1", [input.orderPrefix]);
    if (taken.rowCount) throw new PrefixTakenError(`«${input.orderPrefix}» prefiksi boshqa mijozga berilgan`);
    let org;
    try {
      org = await db.query(
        "insert into organizations(org_type, name, contact_phone, address, created_by, order_prefix, is_test) values ($7,$1,$2,$3,$4,$5,$6) returning id",
        [input.orgName, input.ownerPhone, input.address, ctx.userId, input.orderPrefix, isTest, orgType], // 040: a sign-up request brings its type
      );
    } catch (e) {
      // two registrations with the same prefix at the same moment: the unique constraint decides
      if ((e as { code?: string; constraint?: string }).constraint === "organizations_order_prefix_uniq") {
        throw new PrefixTakenError(`«${input.orderPrefix}» prefiksi boshqa mijozga berilgan`);
      }
      throw e;
    }
    const orgId = org.rows[0].id as string;
    let userId: string;
    const existing = await db.query("select id, is_test, (select count(*) from internal_roles ir where ir.user_id = users.id)::int as internal from users where phone = $1", [input.ownerPhone]);
    if (existing.rowCount) {
      if (existing.rows[0].internal) throw new PhoneTakenError("Bu raqam PRINTORA xodimiga tegishli");
      if (existing.rows[0].is_test !== isTest) {
        throw new TestDataMixError(isTest
          ? "Bu raqam haqiqiy akkauntga tegishli — uni sinov tashkilotiga ulab bo‘lmaydi"
          : "Bu raqam sinov akkauntiga tegishli — uni haqiqiy tashkilotga ulab bo‘lmaydi");
      }
      userId = existing.rows[0].id; // one global account may belong to several organisations
    } else {
      userId = (await db.query("insert into users(phone, full_name, is_test) values ($1,$2,$3) returning id", [input.ownerPhone, input.ownerName, isTest])).rows[0].id;
    }
    await db.query("insert into memberships(user_id, org_id, role) values ($1,$2,'OWNER')", [userId, orgId]);
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, orgId, action: "customer.register", entity: "organization", entityId: orgId, details: { name: input.orgName, owner_user_id: userId, order_prefix: input.orderPrefix, is_test: isTest } });
    return orgId;
  });
}

export async function listCustomers(ctx: Ctx, id?: string) {
  return withContext(ctx, async (db) => {
    const r = await db.query(
      `select o.id, o.name, o.address, o.status, o.is_test, o.created_at, o.order_prefix, o.contact_phone, o.org_type,
              (select string_agg(u.full_name || ' · ' || regexp_replace(u.phone, '^\\+998(\\d{2})(\\d{3})(\\d{2})(\\d{2})$', '+998 \\1 \\2 \\3 \\4'), ', ' order by u.full_name)
                 from memberships m join users u on u.id = m.user_id where m.org_id = o.id and m.role = 'OWNER') as owners,
              (select count(*) from orders r where r.org_id = o.id)::int as orders,
              (select coalesce(sum(r.total_tiyin), 0) from orders r where r.org_id = o.id and r.status = any($1::text[])) as purchases,
              (select max(r.created_at) from orders r where r.org_id = o.id) as last_order
         from organizations o where ($2::uuid is null or o.id = $2) order by o.created_at desc`,
      [DEBT_STATUSES, id ?? null],
    );
    return r.rows.map((x) => ({
      id: x.id as string, name: x.name as string, address: (x.address as string) ?? null, status: x.status as string,
      isTest: x.is_test as boolean, createdAt: x.created_at as Date, owners: (x.owners as string) ?? "",
      orderPrefix: x.order_prefix as string,
      phone: (x.contact_phone as string) ?? null, orgType: x.org_type as string,
      /** Presentation demo: orders placed, confirmed purchases (same statuses as debt, D-41), last order date. */
      orders: x.orders as number, purchasesTiyin: Number(x.purchases), lastOrderAt: (x.last_order as Date) ?? null,
    }));
  });
}

export async function getCustomer(ctx: Ctx, orgId: string) {
  return (await listCustomers(ctx, orgId))[0] ?? null;
}

export async function getOrgName(ctx: Ctx, orgId: string) {
  return withContext(ctx, async (db) => (await db.query("select name, is_test, address from organizations where id = $1", [orgId])).rows[0] ?? null);
}
