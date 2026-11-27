// PO 27.11.2026 (034): read a PRINTORA backup file and restore it into an EMPTY database (all migrations applied).
// Usage (on the server or this computer):  node scripts/backup-restore.mjs <file.prbk> [--test]
//   * the password comes from BACKUP_PASSWORD (never typed on the command line);
//   * the target is this project's database (DB_NAME, or DB_NAME_test with --test), written as the database admin
//     (DB_ADMIN_URL) — triggers and checks are paused while the rows go in, then identity counters are set;
//   * refuses a database that already has orders or users (nothing is ever overwritten).
import fs from "node:fs";
import { createDecipheriv, scryptSync } from "node:crypto";
import { gunzipSync } from "node:zlib";
import pg from "pg";

const MAGIC = "PRBK1";

export function openBackup(file, password) {
  if (file.subarray(0, 5).toString("ascii") !== MAGIC) throw new Error("bu PRINTORA zaxira fayli emas");
  const salt = file.subarray(5, 21), iv = file.subarray(21, 33), tag = file.subarray(33, 49), body = file.subarray(49);
  const d = createDecipheriv("aes-256-gcm", scryptSync(password, salt, 32), iv);
  d.setAuthTag(tag);
  let plain;
  try { plain = Buffer.concat([d.update(body), d.final()]); } catch { throw new Error("parol noto‘g‘ri yoki fayl buzilgan"); }
  const data = JSON.parse(gunzipSync(plain).toString("utf8"));
  if (data.format !== "printora-backup" || data.version !== 1) throw new Error("zaxira fayli versiyasi noma’lum");
  return data;
}

/** client: connected as a superuser to the empty target database */
export async function restoreBackup(client, data, { allowNonEmpty = false } = {}) {
  const has = async (t) => Number((await client.query(`select count(*) from "${t}"`)).rows[0].count);
  if (!allowNonEmpty && ((await has("orders")) > 0 || (await has("users")) > 0)) throw new Error("ma’lumotlar bazasi bo‘sh emas — tiklash to‘xtatildi");
  const target = new Set((await client.query("select tablename from pg_tables where schemaname = 'public'")).rows.map((r) => r.tablename));
  const missing = Object.keys(data.tables).filter((t) => !target.has(t));
  if (missing.length) throw new Error("bazada yo‘q jadvallar: " + missing.join(", ") + " — avval migratsiyalarni qo‘llang");
  const ident = (await client.query(
    "select table_name, column_name from information_schema.columns where table_schema = 'public' and identity_generation is not null")).rows;
  const counts = {};
  await client.query("begin");
  try {
    await client.query("set local session_replication_role = replica"); // FKs and triggers paused while copying
    for (const [t, rows] of Object.entries(data.tables)) {
      // rows that exist after migrations (seeded settings, positions …) are replaced by the backup's
      if (rows.length) await client.query(`delete from "${t}"`);
      const over = ident.some((i) => i.table_name === t) ? "overriding system value" : "";
      for (let i = 0; i < rows.length; i += 500) {
        await client.query(`insert into "${t}" ${over} select * from json_populate_recordset(null::"${t}", $1::json)`, [JSON.stringify(rows.slice(i, i + 500))]);
      }
      counts[t] = rows.length;
    }
    // order numbers continue after the restored ones
    if (target.has("order_number_counters")) {
      await client.query("delete from order_number_counters");
      await client.query("insert into order_number_counters(org_id, last_number) select org_id, max(org_number) from orders group by org_id");
    }
    for (const i of ident) {
      await client.query(`select setval(pg_get_serial_sequence('"${i.table_name}"', '${i.column_name}'), coalesce((select max("${i.column_name}") from "${i.table_name}"), 0) + 1, false)`);
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  }
  return counts;
}

// command line
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const file = process.argv[2];
  if (!file) { console.error("Foydalanish: node scripts/backup-restore.mjs <fayl.prbk> [--test]"); process.exit(2); }
  const { adminUrl } = await import("./env.mjs");
  const password = process.env.BACKUP_PASSWORD;
  if (!password) { console.error("BACKUP_PASSWORD topilmadi (.env)"); process.exit(2); }
  const db = process.argv.includes("--test") ? `${process.env.DB_NAME}_test` : process.env.DB_NAME;
  const u = new URL(adminUrl()); u.pathname = "/" + db;
  const c = new pg.Client({ connectionString: u.toString() });
  await c.connect();
  try {
    const counts = await restoreBackup(c, openBackup(fs.readFileSync(file), password));
    console.log("tiklandi:", Object.entries(counts).filter(([, n]) => n).map(([t, n]) => `${t} ${n}`).join(", "));
  } finally { await c.end(); }
}
