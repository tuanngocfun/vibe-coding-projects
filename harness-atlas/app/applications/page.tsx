import type { Metadata } from "next";
import Link from "next/link";
import { applications } from "@/data/applications";

export const metadata: Metadata = {
  title: "Applications",
  description: "Representative wire-harness protection zones across five mobility sectors.",
};

export default function ApplicationsPage() {
  return (
    <div className="shell">
      <header className="page-hero">
        <p className="eyebrow">Five application maps</p>
        <h1 className="page-title">Protection starts with the operating environment.</h1>
        <p className="lede">
          Each platform creates a different combination of heat, motion,
          contamination, electrical risk, service access, and regulatory context.
        </p>
      </header>
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="application-grid">
          {applications.map((application) => (
            <Link
              className="card application-card"
              href={`/applications/${application.slug}`}
              key={application.slug}
              style={
                { "--application-accent": application.accent } as React.CSSProperties
              }
            >
              <p className="card-kicker">{application.eyebrow}</p>
              <h3>{application.name}</h3>
              <p>{application.summary}</p>
              <div className="card-foot">
                <span>{application.standards.length} standard references</span>
                <span>Open map →</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
