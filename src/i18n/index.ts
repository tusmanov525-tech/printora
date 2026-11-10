import uzLatn from "./messages/uz-Latn";
import uzCyrl from "./messages/uz-Cyrl";
import ru from "./messages/ru";
import en from "./messages/en";

export const LOCALES = ["uz-Latn", "uz-Cyrl", "ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];
/** v0.1: Uzbek Latin only (D-09, A-01). */
export const ACTIVE_LOCALE: Locale = "uz-Latn";

const dicts: Record<Locale, unknown> = { "uz-Latn": uzLatn, "uz-Cyrl": uzCyrl, ru, en };

function lookup(dict: unknown, key: string): string | undefined {
  let cur: unknown = dict;
  for (const part of key.split(".")) {
    if (cur && typeof cur === "object" && part in (cur as object)) cur = (cur as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof cur === "string" ? cur : undefined;
}

export function t(key: string, vars?: Record<string, string | number>, locale: Locale = ACTIVE_LOCALE): string {
  const s = lookup(dicts[locale], key) ?? lookup(uzLatn, key) ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? "")) : s;
}
