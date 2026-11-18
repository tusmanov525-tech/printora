"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import Icon from "./Icon";

/**
 * PO 18.11.2026: the admin menu in sections — only the section names are shown; a click opens the pages inside.
 * The section of the current page is open. On a phone: one row of sections, the open one's pages below it.
 * `tab`: for a page with tabs (Moliya) the link is active only on its own tab ("" = the first tab).
 */
export interface NavItem { href: string; label: string; icon: string; exact?: boolean; tab?: string }
export interface NavGroup { key: string; label: string; icon: string; items: NavItem[] }

export default function AdminNav({ groups, label }: { groups: NavGroup[]; label: string }) {
  const path = usePathname();
  const sp = useSearchParams();
  const isActive = (i: NavItem) => {
    const base = i.href.split("?")[0];
    const onPage = path === base || (!i.exact && path.startsWith(base + "/"));
    if (!onPage) return false;
    if (i.tab === undefined) return true;
    const cur = sp.get("tab") ?? "";
    return i.tab === "" ? !["income", "expense", "report"].includes(cur) : cur === i.tab;
  };
  const current = groups.find((g) => g.items.some(isActive))?.key ?? null;
  const [open, setOpen] = useState<string[]>(current ? [current] : []);
  const [mobileOpen, setMobileOpen] = useState<string | null>(current);
  const toggle = (k: string) => {
    setOpen(open.includes(k) ? open.filter((x) => x !== k) : [...open, k]);
    setMobileOpen(mobileOpen === k ? null : k);
  };
  const link = (i: NavItem, cls = "") => {
    const a = isActive(i);
    return <Link key={i.href} href={i.href} className={[cls, a ? "active" : ""].filter(Boolean).join(" ") || undefined} aria-current={a ? "page" : undefined}><Icon name={i.icon} /><span>{i.label}</span></Link>;
  };
  const sub = groups.find((g) => g.key === mobileOpen && g.items.length > 1);
  return (
    <nav className="admin-nav" aria-label={label}>
      {groups.map((g) => {
        if (g.items.length === 1) return <div key={g.key} className={`nav-sec sec-${g.key}`}>{link(g.items[0], "nav-top")}</div>;
        const isOpen = open.includes(g.key);
        const has = g.key === current;
        return (
          <div key={g.key} className={`nav-sec sec-${g.key}${isOpen ? " open" : ""}${mobileOpen === g.key ? " m-open" : ""}`}>
            <button type="button" className={`nav-head${has ? " has-active" : ""}`} aria-expanded={isOpen} onClick={() => toggle(g.key)}>
              <Icon name={g.icon} /><span>{g.label}</span><span className="nav-caret" aria-hidden>›</span>
            </button>
            {isOpen && <div className="nav-items">{g.items.map((i) => link(i))}</div>}
          </div>
        );
      })}
      {sub && <div className="nav-items-mobile">{sub.items.map((i) => link(i))}</div>}
    </nav>
  );
}
