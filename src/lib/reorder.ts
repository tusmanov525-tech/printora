/**
 * Repeat order (PO 14.11.2026): which lines of an old order go into the cart. Pure.
 * Only books the customer can order today are taken; a book listed twice is added up; quantity is capped like the cart.
 * Nothing is ordered here — the customer reviews the cart and confirms; prices are today's prices.
 */
export const REORDER_MAX_QTY = 10000;

export function reorderLines(items: { bookId: string; quantity: number }[], availableIds: Iterable<string>): { lines: { bookId: string; quantity: number }[]; skipped: number } {
  const ok = new Set(availableIds);
  const sum = new Map<string, number>();
  let skipped = 0;
  for (const i of items) {
    if (!ok.has(i.bookId) || !(i.quantity > 0)) { skipped++; continue; }
    sum.set(i.bookId, Math.min((sum.get(i.bookId) ?? 0) + Math.floor(i.quantity), REORDER_MAX_QTY));
  }
  return { lines: [...sum].map(([bookId, quantity]) => ({ bookId, quantity })), skipped };
}
