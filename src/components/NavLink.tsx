"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
export default function NavLink({ href, children, exact, className }: { href: string; children: React.ReactNode; exact?: boolean; className?: string }) {
  const path = usePathname();
  const active = path === href || (!exact && path.startsWith(href + "/"));
  return <Link href={href} className={[className, active ? "active" : ""].filter(Boolean).join(" ") || undefined} aria-current={active ? "page" : undefined}>{children}</Link>;
}
