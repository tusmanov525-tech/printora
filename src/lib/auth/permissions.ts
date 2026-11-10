/**
 * PRINTORA internal roles (ADR role dictionary, D-64).
 * PRINTORA_ADMIN permission set is a v0.1 default, replaceable once a permission matrix is approved.
 */
export type InternalRole = "PLATFORM_OWNER" | "PRINTORA_ADMIN";
export type Permission = "customers.register" | "books.manage" | "orders.manage" | "payments.manage";

const ROLE_PERMISSIONS: Record<InternalRole, Permission[] | "*"> = {
  PLATFORM_OWNER: "*",
  // payments.manage (step 4, D-41): record / void customer payments — v0.1 technical default, same two roles as K-24
  PRINTORA_ADMIN: ["customers.register", "books.manage", "orders.manage", "payments.manage"],
};

/**
 * K-24 (PO decision 2026-11-09): orders.manage only for PLATFORM_OWNER and PRINTORA_ADMIN.
 * Any role not listed above (unknown value, customer role, prototype key) has no permission.
 */
export function hasPermission(role: InternalRole | null | undefined, perm: Permission): boolean {
  if (!role || !Object.hasOwn(ROLE_PERMISSIONS, role)) return false;
  const p = ROLE_PERMISSIONS[role];
  return p === "*" || p.includes(perm);
}
