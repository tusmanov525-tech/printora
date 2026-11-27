/**
 * 034_backup (PO 27.11.2026): «Dasturga Back Up olib turadigan joyini qo'shishimiz kerak.» + «Ha, A variant».
 * The point of a backup is the restore: take one, wipe the database, restore it, and every row must be back.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { changeOrderStatus, orderInput, placeOrder, statusInput } from "@/lib/services/orders";
import { paymentInput, recordPayment } from "@/lib/services/payments";
import { applyPayrollAction, payrollAction, getLineWork } from "@/lib/services/payroll";
import { buildBackup, NOT_BACKED_UP, runNightlyBackup } from "@/lib/services/backup";
import { todayTashkent } from "@/lib/services/messages";
// @ts-expect-error — a plain script module, also used from the command line
import { openBackup, restoreBackup } from "../scripts/backup-restore.mjs";
import { appUrl, fixtures, migratorUrl, resetDb } from "./helpers";

const PASSWORD = "test-backup-password-0123456789";
let f: Awaited<ReturnType<typeof fixtures>>;
let owner: string;
let sent: { url: string; form: FormData | null; body: string | null }[];
const adminTestUrl = () => { const u = new URL(process.env.DB_ADMIN_URL!); u.pathname = "/" + process.env.DB_NAME; return u.toString(); };

beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  vi.stubEnv("BACKUP_PASSWORD", PASSWORD);
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token-not-real");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "printora_uz_bot");
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: unknown }) => {
    sent.push({ url, form: init?.body instanceof FormData ? init.body : null, body: typeof init?.body === "string" ? init.body : null });
    return new Response("{}", { status: 200 });
  }));
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("begin"); await c.query("select set_config('app.zone','internal',true)");
  owner = (await c.query("insert into users(phone, full_name, is_test) values ('+998900000070','Tolib',true) returning id")).rows[0].id;
  await c.query("insert into internal_roles(user_id, role) values ($1,'PLATFORM_OWNER')", [owner]);
  await c.query("insert into telegram_links(user_id, org_id, chat_id) values ($1, null, 700)", [owner]);
  await c.query(`insert into pay_rates(stage, format_code, rate_tiyin) select s, fm, 1000 from unnest(array['PRINT','COVER','BIND','CUT','HEAD','TYPO']) s, unnest(array['A4','A5']) fm on conflict do nothing`);
  await c.query("update books set pages = 100 where id = $1", [f.book1]);
  await c.query("delete from backup_runs");
  await c.query("commit"); await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await resetDb(); await closePool(); });

const O = () => ({ zone: "internal" as const, userId: owner });
const A = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });

async function someWork() {
  const { id } = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 5 }] }));
  await changeOrderStatus(O(), id, statusInput.parse({ from: "NEW", to: "CONFIRMED" }));
  await changeOrderStatus(O(), id, statusInput.parse({ from: "CONFIRMED", to: "PRINTING" }));
  await recordPayment(O(), id, paymentInput.parse({ amount: "50 000", method: "CASH", paidOn: todayTashkent() }));
  const item = (await getLineWork(O(), [id])).lines[0].orderItemId;
  await applyPayrollAction(O(), payrollAction.parse({ action: "markStage", orderItemId: item, stage: "PRINT", workerId: owner }), { production: true, payroll: true, finance: true });
  return id;
}

async function snapshot(c: pg.Client) {
  const names = (await c.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.tablename as string)
    .filter((n) => !NOT_BACKED_UP.includes(n));
  const out: Record<string, string> = {};
  for (const n of names) out[n] = JSON.stringify((await c.query(`select coalesce(json_agg(t order by t::text), '[]') as j from "${n}" t`)).rows[0].j);
  return out;
}

describe("backup", () => {
  it("take one → wipe everything → restore: every row of every table is back, order numbers go on", async () => {
    const orderId = await someWork();
    const b = await buildBackup(O());
    expect(b.file.subarray(0, 5).toString()).toBe("PRBK1");
    expect(b.file.toString("latin1")).not.toContain("Tolib"); // encrypted, not readable
    const admin = new pg.Client({ connectionString: adminTestUrl() });
    await admin.connect();
    try {
      const before = await snapshot(admin);
      const counter = (await admin.query("select last_number from order_number_counters where org_id = $1", [f.orgA])).rows[0].last_number;
      // a wrong password opens nothing
      expect(() => openBackup(b.file, "wrong-password-xxxxxxxx")).toThrow(/parol/);
      const data = openBackup(b.file, PASSWORD);
      expect(data.tables.orders.length).toBeGreaterThan(0);
      expect(Object.keys(data.tables)).not.toContain("sessions");
      // a database with data is never overwritten
      await expect(restoreBackup(admin, data)).rejects.toThrow(/bo‘sh emas/);
      // wipe and restore
      const all = (await admin.query("select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'")).rows.map((r) => `"${r.tablename}"`);
      await admin.query(`truncate ${all.join(", ")} cascade`);
      const counts = await restoreBackup(admin, data);
      expect(counts.orders).toBe(data.tables.orders.length);
      expect(await snapshot(admin)).toEqual(before);
      expect((await admin.query("select last_number from order_number_counters where org_id = $1", [f.orgA])).rows[0].last_number).toBe(counter);
    } finally { await admin.end(); }
    // the app works on the restored data: the order is there, a new one gets the next number
    expect((await getLineWork(O(), [orderId])).lines).toHaveLength(1);
    const next = await placeOrder(A(), f.orgA, orderInput.parse({ items: [{ bookId: f.book1, quantity: 1 }] }));
    expect(next.id).toBeTruthy();
  });

  it("nightly: once a night, the file to the Owner's own Telegram; no password — nothing; the scheduler only", async () => {
    await someWork();
    const r = await runNightlyBackup("2026-11-28");
    expect(r).toMatchObject({ recipients: 1, failed: 0 });
    expect(sent.filter((s) => s.url.endsWith("/sendDocument"))).toHaveLength(1);
    const doc = sent.find((s) => s.url.endsWith("/sendDocument"))!.form!;
    expect(doc.get("chat_id")).toBe("700");
    expect(String(doc.get("caption"))).toMatch(/zaxira nusxasi/);
    expect(await runNightlyBackup("2026-11-28")).toBeNull(); // never twice the same night
    vi.stubEnv("BACKUP_PASSWORD", "");
    expect(await runNightlyBackup("2026-11-29")).toBeNull();
    await expect(buildBackup(O())).rejects.toThrow(/paroli/);
    await expect(buildBackup(A())).rejects.toThrow(/xodimi/);
    const m = new pg.Client({ connectionString: appUrl() });
    try {
      await m.connect();
      await expect(m.query("select * from backup_start(current_date)")).rejects.toThrow(/cron only/);
    } finally { await m.end().catch(() => {}); }
  });
});
