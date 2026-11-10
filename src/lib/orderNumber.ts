/** D-66: displayed order number = organisation prefix + per-organisation sequence, e.g. TMA-000001. */
export function orderCode(prefix: string, orgNumber: number): string {
  return `${prefix}-${String(orgNumber).padStart(6, "0")}`; // never truncated: 1 000 000 → TMA-1000000
}

/** Q-50: 2–4 capital Latin letters (input is upper-cased first). */
export const ORDER_PREFIX_RE = /^[A-Z]{2,4}$/;
