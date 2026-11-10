// K-16: independent local verification in one command.
// Recreates the TEST database from scratch, applies all migrations, runs tests, typecheck and build,
// and writes the result to docs/LOCAL_VERIFY_<date>.txt. Touches only <DB_NAME>_test, never the main DB.
import { execSync } from "node:child_process";
import fs from "node:fs";
import pg from "pg";
import { adminUrl, dbName, url } from "./env.mjs";
import { checkTestDb, checkTestDbName } from "./verify-guard.mjs";

const out = [];
const log = (s) => { out.push(s); console.log(s); };
const run = (cmd) => {
  try { return { ok: true, text: execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
  catch (e) { return { ok: false, text: (e.stdout ?? "") + (e.stderr ?? "") }; }
};

const test = dbName(true);
const nameProblem = checkTestDbName(process.env.DB_NAME, test);
if (nameProblem) { console.error("REFUSED:", nameProblem); process.exit(2); }
// Inspect the existing test DB (if any) before dropping it.
{
  const c = new pg.Client({ connectionString: url("printora_migrator", true) });
  try {
    await c.connect();
    const problems = await checkTestDb(c);
    if (problems.length) { console.error("REFUSED:\n - " + problems.join("\n - ")); process.exit(2); }
  } catch (e) {
    if (!/does not exist/.test(e.message)) { console.error("REFUSED: cannot inspect test database:", e.message); process.exit(2); }
  } finally { await c.end().catch(() => {}); }
}
const admin = new pg.Client({ connectionString: adminUrl() });
await admin.connect();
log(`PRINTORA local verification — ${new Date().toISOString()}`);
log(`Node: ${process.version}`);
log(`PostgreSQL: ${(await admin.query("select version()")).rows[0].version}`);
await admin.query(`drop database if exists ${test}`);
await admin.end();

const steps = [
  ["db:setup (fresh test DB)", "npm run -s db:setup"],
  ["db:migrate --test", "npm run -s db:migrate -- --test"],
  ["test", "npx vitest run"],
  ["typecheck", "npx tsc --noEmit"],
  ["build", "npx next build"],
];
let allOk = true;
for (const [name, cmd] of steps) {
  const r = run(cmd);
  allOk &&= r.ok;
  const tail = r.text.replace(/\x1b\[[0-9;]*m/g, "").trim().split("\n").filter((l) => /applied|Tests |Test Files|Compiled|error|Error|FAIL|×/.test(l)).slice(-8);
  log(`\n[${r.ok ? "OK" : "FAILED"}] ${name}`);
  tail.forEach((l) => log("  " + l.trim()));
}
log(`\nRESULT: ${allOk ? "ALL PASSED" : "SOMETHING FAILED"}`);
const file = `docs/LOCAL_VERIFY_${new Date().toISOString().slice(0, 10)}.txt`;
fs.writeFileSync(file, out.join("\n") + "\n");
console.log(`\nSaved: ${file}`);
process.exit(allOk ? 0 : 1);
