/** UZS is the base currency (D-61); amounts are stored as integer tiyin (1 so'm = 100 tiyin). */
export function formatUZS(tiyin: number | string | bigint): string {
  const t = BigInt(tiyin);
  const som = t / 100n;
  const rest = t % 100n;
  const grouped = som.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return rest === 0n ? `${grouped} so‘m` : `${grouped},${rest.toString().padStart(2, "0")} so‘m`;
}

/** Parses "35000", "35 000", "35000,50", "35000.5" (so'm) into tiyin. Returns null if invalid. */
export function parseSomToTiyin(input: string): number | null {
  const s = String(input ?? "").replace(/[\s ]/g, "").replace(",", ".");
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}

/** Max catalogue price: 100 000 000 so'm (K-12; DB check books_price_cap). Keeps all order sums < 2^53. */
export const MAX_PRICE_TIYIN = 10_000_000_000;
