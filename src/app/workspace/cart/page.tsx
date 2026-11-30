import { requireWorkspace } from "@/lib/auth/server";
import { getOrgDiscount } from "@/lib/services/orders";
import { listCatalog } from "@/lib/services/books";
import { getOrgName } from "@/lib/services/customers";
import { publicSite } from "@/lib/services/landing";
import { payTermsFor } from "@/lib/services/payTermsFor";
import { etaInputsDb } from "@/lib/services/eta";
import { withContext } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import CartView from "./CartView";
import { listFormats, listPaperTypes } from "@/lib/services/paper";

export const dynamic = "force-dynamic";
export default async function CartPage({ searchParams }: { searchParams: Promise<{ from?: string; skipped?: string }> }) {
  const sp = await searchParams;
  const from = /^[A-Z]{2,4}-\d{6}$/.test(sp.from ?? "") ? sp.from! : null;
  const skipped = Math.min(Math.max(parseInt(sp.skipped ?? "0", 10) || 0, 0), 50);
  const s = await requireWorkspace();
  const ctx = { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId };
  const { books } = await listCatalog(ctx, {});
  const org = await getOrgName(ctx, s.activeOrgId);
  const papers = (await listPaperTypes(ctx)).filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, perPageTiyin: p.surchargePerPageTiyin, isDefault: p.isDefault, formatId: p.formatId }));
  const formats = (await listFormats(ctx)).filter((f) => f.isActive).map((f) => ({ id: f.id, code: f.code, pricePct: f.pricePct, isDefault: f.isDefault, coverTiyin: f.coverTiyin ?? 0 }));
  return (
    <CartView eta={await withContext(ctx, (db) => etaInputsDb(db, ctx))} site={{ deliveryFreeFrom: (await publicSite()).deliveryFreeFrom, creditMarkupPct: (await payTermsFor(ctx, s.activeOrgId))?.markupPct ?? 0, fastPayDays: (await payTermsFor(ctx, s.activeOrgId))?.days ?? 7 }} orgId={s.activeOrgId} discountPct={await getOrgDiscount({ zone: "workspace", userId: s.userId, orgId: s.activeOrgId }, s.activeOrgId)} reorder={from ? { code: from, skipped } : null}
      books={books.map((b) => ({ id: b.id, title: b.title, subject: b.subject, level: b.level, priceTiyin: b.priceTiyin, pages: b.pages, paperTypeId: b.paperTypeId }))} papers={papers} formats={formats}
      profile={{ name: s.fullName, phone: formatPhone(s.phone), address: (org?.address as string) ?? "" }} />
  );
}
