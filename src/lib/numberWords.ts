/** Amount in Uzbek (Latin) words for invoices: 1 375 000 → "bir million uch yuz yetmish besh ming". */
const UNITS = ["", "bir", "ikki", "uch", "to‘rt", "besh", "olti", "yetti", "sakkiz", "to‘qqiz"];
const TENS = ["", "o‘n", "yigirma", "o‘ttiz", "qirq", "ellik", "oltmish", "yetmish", "sakson", "to‘qson"];
const SCALES = ["", "ming", "million", "milliard", "trillion"];

function triple(n: number): string[] {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
  return [h ? `${UNITS[h]} yuz` : "", TENS[t], UNITS[u]].filter(Boolean);
}

export function numberToUzWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) throw new Error("non-negative number expected");
  n = Math.floor(n);
  if (n === 0) return "nol";
  const parts: string[] = [];
  for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) {
    const g = n % 1000;
    if (g) parts.unshift([...triple(g), SCALES[i]].filter(Boolean).join(" "));
  }
  return parts.join(" ");
}

/** tiyin → "bir million ... so‘m" (+ " 50 tiyin" when there are tiyin). */
export function somInWords(tiyin: number): string {
  const som = Math.floor(tiyin / 100), rest = tiyin % 100;
  const w = numberToUzWords(som);
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} so‘m${rest ? ` ${String(rest).padStart(2, "0")} tiyin` : ""}`;
}
