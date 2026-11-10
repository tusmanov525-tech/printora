// Creates roles and databases. Runs once as superuser (local only).
import pg from "pg";
import { adminUrl, dbName } from "./env.mjs";
const e = process.env;
const admin = new pg.Client({ connectionString: adminUrl() });
await admin.connect();
const q = (s) => admin.query(s);
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const roles = await admin.query("select rolname from pg_roles where rolname in ('printora_migrator','printora_app')");
const have = new Set(roles.rows.map((r) => r.rolname));
if (!have.has("printora_migrator"))
  await q(`create role printora_migrator login password ${lit(e.DB_MIGRATOR_PASSWORD)} nosuperuser nobypassrls nocreaterole nocreatedb`);
if (!have.has("printora_app"))
  await q(`create role printora_app login password ${lit(e.DB_APP_PASSWORD)} nosuperuser nobypassrls nocreaterole nocreatedb noinherit`);
for (const test of [false, true]) {
  const name = dbName(test);
  const ex = await admin.query("select 1 from pg_database where datname=$1", [name]);
  if (!ex.rowCount) await q(`create database ${name} owner printora_migrator`);
  const c = new pg.Client({ connectionString: adminUrl().replace(/\/[^/]*$/, "/" + name) });
  await c.connect();
  await c.query("revoke all on schema public from public");
  await c.query("alter schema public owner to printora_migrator");
  await c.query("revoke all on database " + name + " from public");
  await c.query("grant connect on database " + name + " to printora_app");
  // K-18: only the test database carries the marker that allows `npm run verify` to drop it.
  await c.query(`comment on database ${name} is ${test ? "'PRINTORA_TEST_DATABASE'" : "null"}`);
  await c.end();
  console.log("database ready:", name);
}
await admin.end();
