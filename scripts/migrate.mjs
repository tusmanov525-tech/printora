// Applies db/migrations/*.sql in order, as printora_migrator. Each file in its own transaction.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { url, isTest } from "./env.mjs";
const c = new pg.Client({ connectionString: url("printora_migrator", isTest) });
await c.connect();
await c.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
const done = new Set((await c.query("select name from schema_migrations")).rows.map((r) => r.name));
const dir = "db/migrations";
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(f)) continue;
  const sql = fs.readFileSync(path.join(dir, f), "utf8");
  try {
    await c.query("begin");
    await c.query(sql);
    await c.query("insert into schema_migrations(name) values ($1)", [f]);
    await c.query("commit");
    console.log("applied", f);
  } catch (err) {
    await c.query("rollback");
    console.error("FAILED", f, err.message);
    process.exit(1);
  }
}
await c.end();
