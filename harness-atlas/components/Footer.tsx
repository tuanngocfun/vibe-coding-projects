import Link from "next/link";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="shell">
        <div className="footer-grid">
          <div className="footer-brand">
            <Link className="brand" href="/">
              <span className="brand-mark" aria-hidden="true">
                HA
              </span>
              Harness Atlas
            </Link>
            <p>
              An independent learning project exploring how complex technical
              products can be explained through procedural 3D and rigorous
              interface engineering.
            </p>
          </div>
          <div className="footer-links">
            <strong>Explore</strong>
            <Link href="/solutions">Product catalog</Link>
            <Link href="/applications">Applications</Link>
            <Link href="/engineering">Engineering selector</Link>
            <Link href="/compare">Compare products</Link>
          </div>
          <div className="footer-links">
            <strong>Project</strong>
            <Link href="/sources">Sources & licenses</Link>
            <Link href="/consult">Consultation demo</Link>
            <a href="https://relats.com" rel="noreferrer" target="_blank">
              Manufacturer website ↗
            </a>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 Harness Atlas — independent portfolio study.</span>
          <span>Not affiliated with or endorsed by Relats.</span>
        </div>
      </div>
    </footer>
  );
}
