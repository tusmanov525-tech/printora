/** 021 (PO 18.11.2026): times the admin may choose for an automatic message — 06:00 … 22:00 every 15 minutes, Tashkent time. */
export const SEND_TIMES: string[] = Array.from({ length: (22 - 6) * 4 + 1 }, (_, i) =>
  `${String(6 + Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
