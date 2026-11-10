/** Normalises Uzbek mobile numbers to +998XXXXXXXXX. Returns null if invalid. */
export function normalizePhone(input: string): string | null {
  const digits = String(input ?? "").replace(/\D/g, "");
  let local: string;
  if (digits.length === 12 && digits.startsWith("998")) local = digits.slice(3);
  else if (digits.length === 9) local = digits;
  else return null;
  return "+998" + local;
}

export function formatPhone(e164: string): string {
  const d = e164.replace(/^\+998/, "");
  return `+998 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`;
}
