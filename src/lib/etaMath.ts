/** 060 (PO 1.12.2026): the date math of the ready-day estimate — no database, used in the browser too (cart). */
export const DEFAULT_DAYS = 3;

/** the date n working days (Mon–Sat) after the given day */
export function addWorkdays(ymd: string, n: number): string {
  const d = new Date(ymd + "T00:00:00Z");
  let left = Math.max(1, Math.ceil(n));
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() !== 0) left--; }
  return d.toISOString().slice(0, 10);
}

export interface EtaInputs { queueCopies: number; perDay: number; confirmHours: number | null }
/** working days an order of this many copies needs from now (confirmed: in the queue already; not: confirming first) */
export function etaDays(inp: EtaInputs, copies: number, confirmed: boolean): number {
  if (inp.perDay <= 0) return DEFAULT_DAYS + (confirmed ? 0 : 1);
  const make = (inp.queueCopies + (confirmed ? 0 : copies)) / inp.perDay;
  // usually confirmed within hours → no extra day; about a day or more → that many days
  const confirm = confirmed ? 0 : Math.round((inp.confirmHours ?? 24) / 24);
  return Math.max(1, Math.ceil(make + confirm));
}

