/**
 * PRINTORA staff rights (PO decision 14.11.2026, migration 018 — replaces the two fixed roles of K-24).
 * Every staff member has a position (lavozim); the Owner decides in the app what each position may see and do.
 * The Owner position has every right, including the only one that cannot be given to other positions:
 * "staff.manage" (staff and positions).
 */
export type InternalRole = "PLATFORM_OWNER" | "PRINTORA_ADMIN" | "STAFF";

/** Rights an Owner can switch on or off for a position — the same list as the CHECK in 018_staff_positions.sql. */
export const GRANTABLE_PERMISSIONS = [
  "dashboard.view",
  "orders.view", "orders.manage", "orders.delete",
  "production.view", "production.manage", "production.assign", "production.unassign", // 032 (PO 25.11.2026): «Ish taqsimlash»
  "books.view", "books.manage",
  "customers.view", "customers.register",
  "payments.manage", "payments.delete", "debts.view", "reports.view",
  "prices.view", "prices.manage",
  "messages.manage",
  "finance.view", "finance.manage", "finance.delete", // 022 (PO 18.11.2026): «Moliya»
  "warehouse.view", "warehouse.manage", "warehouse.delete", // 023 (PO 18.11.2026): «Ombor»
  "payroll.view", "payroll.manage", "payroll.delete", // 030 (PO 25.11.2026): «Ish haqi»
  // 036 (PO 27.11.2026): «*.delete» / production.unassign — cancelling or voiding is its own right («O‘chirish»)
] as const;
export type GrantablePermission = (typeof GRANTABLE_PERMISSIONS)[number];
export type Permission = GrantablePermission | "staff.manage";
export const ALL_PERMISSIONS: Permission[] = [...GRANTABLE_PERMISSIONS, "staff.manage"];

/** Rights of a position row. Unknown strings are dropped; an Owner has everything. */
export function permissionsOf(position: { isOwner: boolean; permissions: readonly string[] } | null | undefined): Permission[] {
  if (!position) return [];
  if (position.isOwner) return [...ALL_PERMISSIONS];
  return GRANTABLE_PERMISSIONS.filter((p) => position.permissions.includes(p));
}

/** Does this person (a loaded session) have the right? No session, a customer, or a position without it: no. */
export function hasPermission(who: { permissions: readonly Permission[] } | null | undefined, perm: Permission): boolean {
  return !!who && Array.isArray(who.permissions) && who.permissions.includes(perm);
}

/** Internal pages in menu order with the right each one needs — also decides where a staff member lands after login. */
export const STAFF_PAGES: { href: string; perm: Permission }[] = [
  { href: "/internal", perm: "dashboard.view" },
  { href: "/internal/orders", perm: "orders.view" },
  { href: "/internal/production", perm: "production.view" },
  { href: "/internal/books", perm: "books.view" },
  { href: "/internal/customers", perm: "customers.view" },
  { href: "/internal/requests", perm: "books.manage" },
  { href: "/internal/pricing", perm: "prices.view" },
  { href: "/internal/debts", perm: "debts.view" },
  { href: "/internal/reports", perm: "reports.view" },
  { href: "/internal/finance", perm: "finance.view" },
  { href: "/internal/warehouse", perm: "warehouse.view" },
  { href: "/internal/payroll", perm: "payroll.view" },
  { href: "/internal/messages", perm: "messages.manage" },
  { href: "/internal/staff", perm: "staff.manage" },
];
/** First page this person may open; a position with no rights at all gets an explanation page. */
export function staffHome(who: { permissions: readonly Permission[] }): string {
  return STAFF_PAGES.find((p) => who.permissions.includes(p.perm))?.href ?? "/internal/noaccess";
}
