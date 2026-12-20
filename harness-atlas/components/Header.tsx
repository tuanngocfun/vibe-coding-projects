import Link from "next/link";

const links = [
  { href: "/solutions", label: "Solutions" },
  { href: "/applications", label: "Applications" },
  { href: "/engineering", label: "Engineering" },
  { href: "/compare", label: "Compare" },
];

export function Header() {
  return (
    <header className="site-header">
      <div className="shell nav-bar">
        <Link className="brand" href="/" aria-label="Harness Atlas home">
          <span className="brand-mark" aria-hidden="true">
            HA
          </span>
          Harness Atlas
        </Link>
        <nav className="desktop-nav" aria-label="Primary navigation">
          {links.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
          <Link className="button" href="/consult">
            Start a consultation
          </Link>
        </nav>
        <details className="mobile-nav">
          <summary>Menu</summary>
          <nav aria-label="Mobile navigation">
            {links.map((link) => (
              <Link key={link.href} href={link.href}>
                {link.label}
              </Link>
            ))}
            <Link href="/consult">Start a consultation</Link>
          </nav>
        </details>
      </div>
    </header>
  );
}
