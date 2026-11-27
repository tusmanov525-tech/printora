/** 037 (PO 27.11.2026): the landing page shows only the public catalog — never a hidden book or a customer's own book. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { publicCatalog } from "@/lib/services/landing";
import { fixtures, migratorUrl, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
beforeEach(async () => {
  vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "1");
  await resetDb(); f = await fixtures();
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  await c.query("update books set is_active = false where id = $1", [f.book2]);  // hidden
  await c.query("insert into books(title, subject, price_tiyin, is_test, org_id) values ('Mijozning o‘z kitobi (TEST)', 'Maxfiy', 100, true, $1)", [f.orgA]);
  await c.end();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await resetDb(); await closePool(); });

describe("landing page catalog", () => {
  it("visitors see active PRINTORA books only, without «(TEST)»; search by title or subject", async () => {
    const { all } = await publicCatalog();
    const ids = all.map((b) => b.id);
    expect(ids).toContain(f.book1);
    expect(ids).not.toContain(f.book2);
    expect(all.some((b) => b.subject === "Maxfiy")).toBe(false);
    expect(all.every((b) => !/\(TEST\)$/.test(b.title))).toBe(true);
    expect(Object.keys(all[0]).sort()).toEqual(["id", "level", "pages", "priceTiyin", "subject", "title"]);
    const one = all.find((b) => b.id === f.book1)!;
    expect((await publicCatalog(one.subject.toUpperCase())).books.map((b) => b.id)).toContain(f.book1);
    expect((await publicCatalog("yo‘q-bunday-kitob")).books).toHaveLength(0);
  });

  it("real mode shows no test books", async () => {
    vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "");
    expect((await publicCatalog()).all.map((b) => b.id)).not.toContain(f.book1);
  });
});
