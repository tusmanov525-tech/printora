import { requireWorkspace } from "@/lib/auth/server";
import { listCatalog } from "@/lib/services/books";
import { getOrgName } from "@/lib/services/customers";
import { formatPhone } from "@/lib/phone";
import CartView from "./CartView";

export const dynamic = "force-dynamic";
export default async function CartPage({ searchParams }: { searchParams: Promise<{ from?: string; skipped?: string }> }) {
  const sp = await searchParams;
  const from = /^[A-Z]{2,4}-\d{6}$/.test(sp.from ?? "") ? sp.from! : null;
  const skipped = Math.min(Math.max(parseInt(sp.skipped ?? "0", 10) || 0, 0), 50);
  const s = await requireWorkspace();
  const ctx = { zone: "workspace" as const, userId: s.userId, orgId: s.activeOrgId };
  const { books } = await listCatalog(ctx, {});
  const org = await getOrgName(ctx, s.activeOrgId);
  return (
    <CartView orgId={s.activeOrgId} reorder={from ? { code: from, skipped } : null}
      books={books.map((b) => ({ id: b.id, title: b.title, subject: b.subject, level: b.level, priceTiyin: b.priceTiyin }))}
      profile={{ name: s.fullName, phone: formatPhone(s.phone), address: (org?.address as string) ?? "" }} />
  );
}
