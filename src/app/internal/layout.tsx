import AdminShell from "@/components/AdminShell";
import { requireInternal } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function InternalLayout({ children }: { children: React.ReactNode }) {
  const s = await requireInternal();
  // 018: the header shows the person's position; the menu shows only what that position may open
  return <AdminShell who={{ name: s.fullName, role: s.positionName ?? "" }} permissions={s.permissions}>{children}</AdminShell>;
}
