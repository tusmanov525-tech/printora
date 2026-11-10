// TEST data only (D-65: no real customer data). Every row is marked is_test = true.
// Runs as printora_migrator (table owner): the only role allowed to create the first PRINTORA staff
// account and internal roles (after 002, the runtime role cannot write internal_roles).
import pg from "pg";
import { url, isTest } from "./env.mjs";
const c = new pg.Client({ connectionString: url("printora_migrator", isTest) });
await c.connect();
await c.query("begin");
await c.query("select set_config('app.zone','internal',true)");
const exists = await c.query("select 1 from users where phone = '+998900000001'");
if (exists.rowCount) {
  console.log("seed: already present, skipped");
  await c.query("rollback");
  await c.end();
  process.exit(0);
}
const user = async (phone, name) =>
  (await c.query("insert into users(phone, full_name, is_test) values ($1,$2,true) returning id", [phone, name])).rows[0].id;
const owner = await user("+998900000001", "Test Platform Owner");
const admin = await user("+998900000002", "Test PRINTORA Admin");
await c.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER'), ($2,'PRINTORA_ADMIN')", [owner, admin]);
for (const [orgName, phone, person, prefix] of [
  ["Test markaz A", "+998900000011", "Test markaz A egasi", "TMA"],
  ["Test markaz B", "+998900000012", "Test markaz B egasi", "TMB"],
]) {
  // D-66 / Q-50: every organisation gets its order prefix at registration
  const org = (await c.query("insert into organizations(name, contact_phone, is_test, created_by, order_prefix) values ($1,$2,true,$3,$4) returning id", [orgName, phone, owner, prefix])).rows[0].id;
  const u = await user(phone, person);
  await c.query("insert into memberships(user_id, org_id, role) values ($1,$2,'OWNER')", [u, org]);
}
const books = [
  ["Ingliz tili A1 — ish daftari (TEST)", "Ingliz tili", "A1", 96, 3500000],
  ["Ingliz tili A2 — ish daftari (TEST)", "Ingliz tili", "A2", 112, 3800000],
  ["IELTS Reading praktikum (TEST)", "Ingliz tili", "B2", 160, 5500000],
  ["Matematika — 5-sinf mashqlari (TEST)", "Matematika", "5-sinf", 80, 3000000],
  ["Rus tili — boshlang'ich ish daftari (TEST)", "Rus tili", "Boshlang'ich", 72, 3200000],
  ["Kimyo — testlar to'plami (TEST)", "Kimyo", "DTM", 140, 2800000],
];
for (const [title, subject, level, pages, price] of books) {
  const b = (await c.query(
    "insert into books(title, subject, level, pages, price_tiyin, is_test, created_by, description) values ($1,$2,$3,$4,$5,true,$6,$7) returning id",
    [title, subject, level, pages, price, owner, "Sinov uchun test kitob. Haqiqiy katalog Product Owner ro'yxati bilan almashtiriladi."]
  )).rows[0].id;
  await c.query("insert into book_prices(book_id, price_tiyin, set_by) values ($1,$2,$3)", [b, price, owner]);
}
await c.query("commit");
await c.end();
console.log("seed: test data created");
