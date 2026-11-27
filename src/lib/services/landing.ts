import { withContext } from "@/lib/db";
import { localTestMode } from "@/lib/testMode";

/** PO 27.11.2026 (037): the shop window of the landing page — only what visitors may see (no customer data). */
export interface PublicBook { id: string; title: string; subject: string; level: string | null; pages: number | null; priceTiyin: number }

export async function publicCatalog(q = ""): Promise<{ books: PublicBook[]; all: PublicBook[] }> {
  const rows = await withContext({ zone: "auth" }, async (db) =>
    (await db.query("select id, title, subject, level, pages, price_tiyin from public_catalog($1, 120)", [localTestMode()])).rows);
  const all: PublicBook[] = rows.map((r) => ({ id: r.id, title: r.title, subject: r.subject, level: r.level ?? null, pages: r.pages ?? null, priceTiyin: Number(r.price_tiyin) }));
  const needle = q.trim().toLowerCase().slice(0, 80);
  return { all, books: needle ? all.filter((b) => b.title.toLowerCase().includes(needle) || b.subject.toLowerCase().includes(needle)) : all };
}
