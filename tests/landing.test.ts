/** 037 (PO 27.11.2026): the landing page shows only the public catalog — never a hidden book or a customer's own book. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { closePool } from "@/lib/db";
import { getSiteSettings, publicCatalog, publicSite, publicTariff, saveSiteSettings, siteInput } from "@/lib/services/landing";
import { getTariff } from "@/lib/services/pricing";
import { listPaperTypes } from "@/lib/services/paper";
import { calculatePrice } from "@/lib/pricing";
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

  it("038: the Owner edits contacts and texts; visitors read them; a bad link is refused; prices can be hidden", async () => {
    expect(await publicSite()).toMatchObject({ phone: "+998 95 165 000 05", address: "Namangan sh., I.Karimov ko‘chasi", hours: "Du–Sha, 9:00–18:00", telegramUrl: "https://t.me/printora", showPrices: true });
    const I = { zone: "internal" as const, userId: f.admin };
    const before = await getSiteSettings(I);
    try {
      await saveSiteSettings(I, siteInput.parse({ phone: "+998 90 000 00 00", address: "Namangan", hours: "", telegramUrl: "https://t.me/printora", instagramUrl: "",
        heroTitle: "Kitoblaringizni chop etamiz", heroLead: "", showPrices: false }));
      expect(await publicSite()).toMatchObject({ phone: "+998 90 000 00 00", hours: null, heroTitle: "Kitoblaringizni chop etamiz", heroLead: null, showPrices: false });
      expect(siteInput.safeParse({ telegramUrl: "http://evil.example", showPrices: true }).success).toBe(false);
      expect(siteInput.safeParse({ instagramUrl: "javascript:alert(1)", showPrices: true }).success).toBe(false);
    } finally {
      await saveSiteSettings(I, siteInput.parse({ ...before, phone: before.phone ?? "", address: before.address ?? "", hours: before.hours ?? "", telegramUrl: before.telegramUrl ?? "",
        instagramUrl: before.instagramUrl ?? "", heroTitle: before.heroTitle ?? "", heroLead: before.heroLead ?? "" }));
    }
    await expect(saveSiteSettings({ zone: "workspace", orgId: f.orgA, userId: f.userA } as never, siteInput.parse({ showPrices: true }))).rejects.toThrow(/staff only/);
  });

  it("039: the visitors' calculator gets exactly what a customer's calculator gets — the same price", async () => {
    const A = { zone: "workspace" as const, orgId: f.orgA, userId: f.userA };
    const pub = await publicTariff();
    const mine = await getTariff(A);
    expect(pub.items).toEqual(mine.items.filter((i) => i.priceTiyin != null));
    expect(pub.rules).toEqual(mine.rules);
    const papers = (await listPaperTypes(A)).filter((p) => p.isActive).map((p) => p.id).sort();
    expect(pub.papers.map((p) => p.id).sort()).toEqual(papers);
    const page = pub.items.find((i) => i.kind === "PAGE");
    if (page) {
      const input = { pages: { [page.id]: 100 }, chosen: [], copies: 50, paper: null };
      expect(calculatePrice(pub.items, pub.rules, input)).toEqual(calculatePrice(mine.items, mine.rules, input));
    }
  });

  it("real mode shows no test books", async () => {
    vi.stubEnv("PRINTORA_LOCAL_TEST_MODE", "");
    expect((await publicCatalog()).all.map((b) => b.id)).not.toContain(f.book1);
  });
});
