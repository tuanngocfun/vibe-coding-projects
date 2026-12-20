import type { Metadata } from "next";
import { Disclaimer } from "@/components/Disclaimer";
import { sources } from "@/data/catalog";

export const metadata: Metadata = {
  title: "Sources and licenses",
  description: "Source register, visual asset policy, and legal context for Harness Atlas.",
};

export default function SourcesPage() {
  return (
    <div className="shell">
      <header className="page-hero">
        <p className="eyebrow">Evidence and ownership</p>
        <h1 className="page-title">Sources, licenses, and project boundaries.</h1>
        <p className="lede">
          This page records where technical references came from and what the
          project does—and does not—claim.
        </p>
      </header>
      <Disclaimer />
      <section className="section content-grid">
        <div>
          <p className="eyebrow">Identity</p>
          <h2 className="section-title">Independent by design.</h2>
        </div>
        <div>
          <p className="lede">
            Harness Atlas is a working portfolio name. Trademark clearance has not
            been performed. It is not affiliated with, sponsored by, or endorsed by
            Relats or any named standards body.
          </p>
          <p>
            Manufacturer product names are used nominatively to identify the
            references being studied. Standards are listed as catalog context, not
            as certification claims by Harness Atlas.
          </p>
        </div>
      </section>
      <section>
        <p className="eyebrow">Technical source register</p>
        <div className="product-grid" style={{ marginTop: "2rem" }}>
          {sources.map((source) => (
            <article className="card source-card" key={source.id}>
              <p className="card-kicker">{source.publisher}</p>
              <h2>{source.title}</h2>
              <p>{source.note}</p>
              <code>Accessed {source.accessed}</code>
              <p>
                <a href={source.url} target="_blank" rel="noreferrer">
                  Open source ↗
                </a>
              </p>
            </article>
          ))}
        </div>
      </section>
      <section className="section content-grid">
        <div>
          <p className="eyebrow">Visual asset policy</p>
          <h2 className="section-title">No borrowed product imagery.</h2>
        </div>
        <div>
          <ul className="feature-list">
            <li>All 3D geometry is generated procedurally in the project code.</li>
            <li>No manufacturer logos, product photos, stock video, or GLB models are included.</li>
            <li>Procedural scenes are conceptual explanations, not dimensional product twins.</li>
            <li>Future external assets require title, creator, source, and license records.</li>
          </ul>
        </div>
      </section>
      <section className="section" style={{ paddingTop: 0 }}>
        <p className="eyebrow">Learning reference</p>
        <h2>Creative Commons attribution practice</h2>
        <p className="lede">
          When a future asset permits reuse, record Title, Author, Source, and
          License, preserve modification notices, and avoid implying endorsement.
        </p>
        <a
          className="button-secondary"
          href="https://creativecommons.org/reusing-cc-licensed-content/"
          target="_blank"
          rel="noreferrer"
        >
          Read Creative Commons guidance ↗
        </a>
      </section>
    </div>
  );
}
