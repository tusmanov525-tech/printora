/**
 * Book price calculation (PO 14.11.2026). Pure — used by the server and by the calculator in the browser.
 * Amounts are integer tiyin. Per copy = Σ(pages × page price) + Σ(chosen per-copy services);
 * subtotal = per copy × copies; discount = the highest percent among the rules reached; notes from every rule reached.
 */
export type PriceKind = "PAGE" | "COVER" | "EXTRA";
export interface TariffItem { id: string; kind: PriceKind; name: string; priceTiyin: number | null; /** 041: a page price's format (A4 / A5); null = any */ formatCode?: string | null }
export interface TariffRule { id: string; minCopies: number; discountPercent: number; note: string | null }
/** 026/027 (PO 19.11.2026): the chosen paper adds its per-page surcharge for every page of the copy (30.11: inside the page line) */
export interface CalcInput { pages: Record<string, number>; chosen: string[]; copies: number; paper?: { name: string; perPageTiyin: number } | null }
export interface CalcLine { name: string; qty: number; unitTiyin: number; totalTiyin: number }
export interface CalcResult {
  lines: CalcLine[]; perCopyTiyin: number; copies: number; subtotalTiyin: number;
  discountPercent: number; discountTiyin: number; totalTiyin: number; perCopyAfterDiscountTiyin: number; notes: string[];
}

export const MAX_PAGES = 5000;
export const MAX_COPIES = 1_000_000;
const int = (n: unknown, max: number) => Math.min(Math.max(Math.floor(Number(n) || 0), 0), max);

export function calculatePrice(items: TariffItem[], rules: TariffRule[], input: CalcInput): CalcResult {
  const copies = int(input.copies, MAX_COPIES);
  const lines: CalcLine[] = [];

  for (const it of items) {
    if (it.priceTiyin == null) continue; // no price entered yet — cannot be used
    if (it.kind === "PAGE") {
      const pages = int(input.pages[it.id], MAX_PAGES);
      // PO 30.11.2026: the chosen paper is part of the page price — one line, so it never looks like two papers per book
      const extra = input.paper && input.paper.perPageTiyin > 0 ? input.paper.perPageTiyin : 0;
      const unit = it.priceTiyin + extra;
      if (pages > 0) { lines.push({ name: extra ? `${it.name} · ${input.paper!.name}` : it.name, qty: pages, unitTiyin: unit, totalTiyin: pages * unit }); }
    } else if (input.chosen.includes(it.id)) {
      lines.push({ name: it.name, qty: 1, unitTiyin: it.priceTiyin, totalTiyin: it.priceTiyin });
    }
  }
  const perCopyTiyin = lines.reduce((s, l) => s + l.totalTiyin, 0);
  const subtotalTiyin = perCopyTiyin * copies;
  const reached = rules.filter((r) => copies >= r.minCopies).sort((a, b) => a.minCopies - b.minCopies);
  const discountPercent = reached.reduce((m, r) => Math.max(m, r.discountPercent), 0);
  const discountTiyin = Math.round((subtotalTiyin * discountPercent) / 100);
  const totalTiyin = subtotalTiyin - discountTiyin;
  return {
    lines, perCopyTiyin, copies, subtotalTiyin, discountPercent, discountTiyin, totalTiyin,
    perCopyAfterDiscountTiyin: copies > 0 ? Math.round(totalTiyin / copies) : 0,
    notes: reached.map((r) => r.note).filter((n): n is string => !!n),
  };
}
