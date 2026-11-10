import Brand from "./Brand";
import NavLink from "./NavLink";
import LogoutButton from "./LogoutButton";

export default function Shell({ sub, links, who, children }: {
  sub: string;
  links: { href: string; label: string }[];
  who: { name: string; context: string };
  children: React.ReactNode;
}) {
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Brand sub={sub} />
          <nav className="nav">{links.map((l) => <NavLink key={l.href} href={l.href}>{l.label}</NavLink>)}</nav>
          <div className="who">
            <span className="name"><strong>{who.name}</strong> · {who.context}</span>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
