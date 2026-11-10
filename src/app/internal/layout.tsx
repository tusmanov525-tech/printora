import AdminShell from "@/components/AdminShell";
import { requireInternal } from "@/lib/auth/server";

export const dynamic = "force-dynamic";
const ROLE_LABEL = { PLATFORM_OWNER: "Platform Owner", PRINTORA_ADMIN: "PRINTORA Admin" } as const;

export default async function InternalLayout({ children }: { children: React.ReactNode }) {
  const s = await requireInternal();
  return <AdminShell who={{ name: s.fullName, role: ROLE_LABEL[s.internalRole!] }}>{children}</AdminShell>;
}
