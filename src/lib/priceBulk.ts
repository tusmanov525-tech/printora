/** 068 (PO 02.12.2026): the new price of a book after a change by a percent, rounded — the same on the page and on the server. */
export const ROUNDINGS = [100, 500, 1000] as const; // so'm
export function bulkNewPrice(oldTiyin: number, pct: number, roundSom: number): number {
  const step = roundSom * 100;
  const raw = (oldTiyin * (100 + pct)) / 100;
  return Math.max(step, Math.round(raw / step) * step);
}
export const marginOf = (priceTiyin: number, costTiyin: number) => (priceTiyin > 0 ? Math.round(((priceTiyin - costTiyin) / priceTiyin) * 1000) / 10 : null);
