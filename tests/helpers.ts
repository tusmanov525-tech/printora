import pg from "pg";
import { expect } from "vitest";

/**
 * K-21: PostgreSQL errors are checked by SQLSTATE and by the server routine that raised them —
 * never by message text, which depends on the server's lc_messages (e.g. Russian on a localised install).
 */
export const PG = {
  /** 42501 from the privilege check: missing GRANT, not the owner, SET ROLE refused. */
  denied: { code: "42501", routine: "aclcheck_error" },
  /** 42501 when SET ROLE to a role the user is not a member of. */
  setRoleDenied: { code: "42501", routine: "call_string_check_hook" },
  /** 42501 when the role has no TEMP privilege on the database. */
  tempDenied: { code: "42501", routine: "InitTempTableNamespace" },
  /** 42501 from a row-level security WITH CHECK policy (new row refused). */
  rls: { code: "42501", routine: "ExecWithCheckOptions" },
  /** 42501 because the query would be filtered by RLS while row_security = off. */
  rlsOff: { code: "42501", routine: "check_enable_rls" },
  /** P0001 from our own RAISE EXCEPTION in a trigger (message text is ours, not localised). */
  raised: { code: "P0001" },
  check: (constraint: string) => ({ code: "23514", constraint }),
  foreignKey: (constraint: string) => ({ code: "23503", constraint }),
} as const;

type Want = { code: string; routine?: string; constraint?: string; message?: RegExp };

/** Awaits a promise that must fail with the given PostgreSQL error. */
export async function expectPgError(p: Promise<unknown>, want: Want) {
  const err = (await p.then(
    () => { throw new Error("expected a PostgreSQL error, but the statement succeeded"); },
    (e: unknown) => e,
  )) as { code?: string; routine?: string; constraint?: string; message?: string };
  const got: Record<string, unknown> = { code: err.code };
  if (want.routine) got.routine = err.routine;
  if (want.constraint) got.constraint = err.constraint;
  const { message, ...rest } = want;
  expect(got, `PostgreSQL error: ${err.message}`).toEqual(rest);
  if (message) expect(err.message).toMatch(message);
}

const e = process.env;
export const migratorUrl = () =>
  `postgres://printora_migrator:${encodeURIComponent(e.DB_MIGRATOR_PASSWORD!)}@${e.DB_HOST}:${e.DB_PORT}/${e.DB_NAME}`;
export const appUrl = () =>
  `postgres://printora_app:${encodeURIComponent(e.DB_APP_PASSWORD!)}@${e.DB_HOST}:${e.DB_PORT}/${e.DB_NAME}`;

export async function resetDb() {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query(`truncate telegram_broadcasts, price_item_prices, price_items, price_rules, audit_log, payments, order_status_events, order_items, order_number_counters, orders, book_prices, books, sessions, otp_challenges,
                 memberships, organizations, internal_roles, users restart identity cascade`);
  await c.end();
}

/** Creates an internal admin, two customer orgs (A, B) with owners, and two books. */
export async function fixtures() {
  // Fixtures are created by the owner role (like the seed): after 002 the runtime role
  // cannot create PRINTORA staff roles.
  const db = new pg.Client({ connectionString: migratorUrl() });
  await db.connect();
  await db.query("begin");
  await db.query("select set_config('app.zone','internal',true)");
  try {
    const ins = async (sql: string, p: unknown[]) => (await db.query(sql, p)).rows[0].id as string;
    const admin = await ins("insert into users(phone, full_name, is_test) values ('+998900000001','Admin',true) returning id", []);
    await db.query("insert into internal_roles(user_id, role) values ($1,'PRINTORA_ADMIN')", [admin]);
    const orgA = await ins("insert into organizations(name, is_test, order_prefix) values ('Org A', true, 'OA') returning id", []);
    const orgB = await ins("insert into organizations(name, is_test, order_prefix) values ('Org B', true, 'OB') returning id", []);
    const userA = await ins("insert into users(phone, full_name, is_test) values ('+998900000011','Owner A',true) returning id", []);
    const userB = await ins("insert into users(phone, full_name, is_test) values ('+998900000012','Owner B',true) returning id", []);
    await db.query("insert into memberships(user_id, org_id, role) values ($1,$2,'OWNER'), ($3,$4,'OWNER')", [userA, orgA, userB, orgB]);
    const book1 = await ins("insert into books(title, subject, price_tiyin, is_test) values ('Book 1','English',3500000,true) returning id", []);
    const book2 = await ins("insert into books(title, subject, price_tiyin, is_active, is_test) values ('Hidden','Math',1000,false,true) returning id", []);
    const orderB = await ins("insert into orders(org_id, total_tiyin) values ($1, 7000000) returning id", [orgB]);
    await db.query(
      "insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,'Book 1',3500000,2,7000000)",
      [orderB, orgB, book1],
    );
    await db.query("commit");
    return { admin, orgA, orgB, userA, userB, book1, book2, orderB };
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    await db.end();
  }
}
