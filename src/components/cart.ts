"use client";
import { useSyncExternalStore } from "react";

/**
 * Per-viewer cart, kept in the browser only (a convenience, not a record).
 * The order itself is created on the server with database prices.
 */
export type Cart = Record<string, number>; // bookId -> quantity
const key = (orgId: string) => `printora.cart.${orgId}`;
const EVT = "printora-cart";
const EMPTY: Cart = {};
const cache = new Map<string, { raw: string | null; value: Cart }>();

function read(orgId: string): Cart {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(key(orgId)); } catch { /* storage unavailable */ }
  const c = cache.get(orgId);
  if (c && c.raw === raw) return c.value;
  let value: Cart = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    value = Object.fromEntries(Object.entries(parsed).filter(([, q]) => Number.isInteger(q) && (q as number) > 0)) as Cart;
  } catch { value = EMPTY; }
  cache.set(orgId, { raw, value });
  return value;
}

function write(orgId: string, cart: Cart) {
  try { window.localStorage.setItem(key(orgId), JSON.stringify(cart)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVT));
}

export function setQty(orgId: string, bookId: string, qty: number) {
  const next = { ...read(orgId) };
  if (qty > 0) next[bookId] = Math.min(qty, 10000); else delete next[bookId];
  write(orgId, next);
}
export function clearCart(orgId: string) { write(orgId, {}); }

export function useCart(orgId: string): Cart {
  return useSyncExternalStore(
    (cb) => { window.addEventListener(EVT, cb); window.addEventListener("storage", cb); return () => { window.removeEventListener(EVT, cb); window.removeEventListener("storage", cb); }; },
    () => read(orgId),
    () => EMPTY,
  );
}

// ---- 026 (PO 19.11.2026): the paper chosen for each book (bookId -> paper type id), also kept in the browser only ----
export type Papers = Record<string, string>;
const pkey = (orgId: string) => `printora.paper.${orgId}`;
const pcache = new Map<string, { raw: string | null; value: Papers }>();
function readPapers(orgId: string): Papers {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(pkey(orgId)); } catch { /* storage unavailable */ }
  const c = pcache.get(orgId);
  if (c && c.raw === raw) return c.value;
  let value: Papers = {};
  try { const p = raw ? JSON.parse(raw) : {}; value = Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === "string")) as Papers; } catch { value = {}; }
  pcache.set(orgId, { raw, value });
  return value;
}
export function setPaper(orgId: string, bookId: string, paperId: string) {
  const next = { ...readPapers(orgId), [bookId]: paperId };
  try { window.localStorage.setItem(pkey(orgId), JSON.stringify(next)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVT));
}
const NO_PAPERS: Papers = {};
export function usePapers(orgId: string): Papers {
  return useSyncExternalStore(
    (cb) => { window.addEventListener(EVT, cb); window.addEventListener("storage", cb); return () => { window.removeEventListener(EVT, cb); window.removeEventListener("storage", cb); }; },
    () => readPapers(orgId),
    () => NO_PAPERS,
  );
}
