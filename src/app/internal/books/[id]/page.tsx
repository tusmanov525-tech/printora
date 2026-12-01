import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireInternal } from "@/lib/auth/server";
import { getBook, listAllBooks } from "@/lib/services/books";
import { listCustomers } from "@/lib/services/customers";
import { formatUZS } from "@/lib/money";
import { t } from "@/i18n";
import { formatDateTime } from "@/lib/date";
import BookForm from "../BookForm";
import RecipePanel from "./RecipePanel";
import AnnounceBox from "./AnnounceBox";
import { bookAudience } from "@/lib/services/bookAnnounce";
import { telegramConfigured } from "@/lib/services/telegram";
import { hasPermission } from "@/lib/auth/permissions";
import { getBookCost } from "@/lib/services/bookCost";
import { listPaperTypes } from "@/lib/services/paper";

export const dynamic = "force-dynamic";
export default async function BookEditPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireInternal("books.manage");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = { zone: "internal" as const, userId: s.userId };
  const data = await getBook(ctx, id);
  if (!data) notFound();
  const subjects = [...new Set((await listAllBooks(ctx)).map((b) => b.subject))];
  const b = data.book;
  // 025: cost price — seen with the warehouse or finance right, edited with warehouse.manage
  const seeCost = hasPermission(s, "warehouse.view") || hasPermission(s, "finance.view");
  const cost = seeCost ? await getBookCost(ctx, b.id) : null;
  const papers = (await listPaperTypes(ctx)).filter((p) => p.isActive).map((p) => ({ id: p.id, name: `${p.formatCode} · ${p.name}`, isDefault: p.isDefault && p.formatCode === "A4" }));
  const orgs = (await listCustomers(ctx)).filter((o) => o.status === "ACTIVE" || o.id === b.orgId).map((o) => ({ id: o.id, name: o.name }));
  return (
    <>
      <p className="small"><Link href="/internal/books">← {t("books.back")}</Link></p>
      <div className="page-head"><h1>{b.title}</h1></div>
      <div className="split">
        <div className="card">
          <BookForm id={b.id} subjects={subjects} orgs={orgs} papers={papers} initial={{
            title: b.title, subject: b.subject, level: b.level ?? "", pages: b.pages ? String(b.pages) : "",
            price: String(b.priceTiyin / 100), description: b.description ?? "", isActive: b.isActive, orgId: b.orgId ?? "", paperTypeId: b.paperTypeId ?? "",
          }} />
        </div>
        <div className="card">
          <h2>{t("books.priceHistory")}</h2>
          <table>
            <tbody>
              {data.priceHistory.map((p, i) => (
                <tr key={i}>
                  <td className="small muted">{formatDateTime(p.validFrom)}<br />{p.setBy ?? ""}</td>
                  <td className="num">{formatUZS(p.priceTiyin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {/* 062 (PO 02.12.2026): tell the customers about this book */}
      {hasPermission(s, "messages.manage") && b.isActive && await bookAudience(ctx, b.id).then((aud) => aud && <AnnounceBox bookId={b.id} aud={aud} configured={telegramConfigured()} />)}
      {cost && <RecipePanel bookId={b.id} pages={b.pages} priceTiyin={b.priceTiyin} cost={cost} materials={cost.materials} otherBooks={cost.otherBooks}
        canEdit={hasPermission(s, "warehouse.manage")} />}
    </>
  );
}
