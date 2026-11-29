/** 042 (PO 29.11.2026): how many days are left until the due date (Tashkent days); negative = late */
export function daysLeft(dueYmd: string, today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date())): number {
  return Math.round((Date.parse(dueYmd + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
}
/** «late» when past, «soon» when 2 days or fewer are left */
export const dueLevel = (d: number): "late" | "soon" | "ok" => (d < 0 ? "late" : d <= 2 ? "soon" : "ok");
