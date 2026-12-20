import Link from "next/link";
import { applications } from "@/data/applications";
import { families, products } from "@/data/catalog";
import { threats } from "@/data/threats";
import { Disclaimer } from "@/components/Disclaimer";
import { DownloadCatalogButton } from "@/components/DownloadCatalogButton";
import { ProductCard } from "@/components/ProductCard";
import { Reveal } from "@/components/Reveal";
import { SceneFrame } from "@/components/SceneFrame";
import { HarnessScene } from "@/components/three/HarnessScene";
import { InteractiveThreat } from "@/components/InteractiveThreat";

const familyCopy = {
  Mechanical: "Expandable textile systems for bundling, vibration, and abrasion.",
  Thermal: "Fiberglass and silicone systems for heat, flame, and insulation.",
  "Self-closing": "Post-assembly protection without removing connectors.",
  Impact: "Reinforced systems for debris, crush, and severe contact.",
  EMI: "Conductive braid systems for signal integrity near power electronics.",
};

export default function HomePage() {
  const featured = products.filter((product) => product.featured).slice(0, 6);

  return (
    <>
      <section className="hero">
        <div className="shell hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">Interactive wire protection study</p>
            <h1 className="display">See the risk. Engineer the layer.</h1>
            <p className="lede">
              Explore how material, construction, and installation method change
              the way a vehicle harness survives heat, abrasion, impact,
              chemicals, electromagnetic interference, and fire.
            </p>
            <div className="hero-actions">
              <Link className="button" href="/engineering">
                Start selector
              </Link>
              <Link className="button-secondary" href="/solutions">
                View catalog
              </Link>
            </div>
            <div className="hero-meta" aria-label="Catalog summary">
              <div>
                <strong>20</strong>
                <span>Products mapped</span>
              </div>
              <div>
                <strong>5</strong>
                <span>Protection families</span>
              </div>
              <div>
                <strong>100%</strong>
                <span>Procedural visuals</span>
              </div>
            </div>
          </div>
          <SceneFrame label="Drag to inspect · procedural model">
            <HarnessScene />
          </SceneFrame>
        </div>
      </section>

      <section className="section">
        <div className="shell">
          <Disclaimer />
          <div className="section-head" style={{ marginTop: "5rem" }}>
            <div>
              <h2 className="section-title">One route. Multiple failure modes.</h2>
            </div>
            <p className="lede">
              Harness protection is a zoning problem. The right system depends on
              temperature, motion, exposure, voltage, installation stage, and the
              applicable standard—not on one universal sleeve.
            </p>
          </div>
          <div className="stats">
            <div className="stat">
              <strong>−73°C</strong>
              <span>Lowest draft operating range</span>
            </div>
            <div className="stat">
              <strong>+347°C</strong>
              <span>Highest draft continuous range</span>
            </div>
            <div className="stat">
              <strong>6</strong>
              <span>Threat categories evaluated</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section section-dark">
        <div className="shell threat-layout">
          <div className="threat-intro">
            <p className="eyebrow">Threat map</p>
            <h2 className="section-title">Every harness lives in a combined environment.</h2>
            <p className="lede">
              Use the threat map to describe the route before choosing material.
              A protection family should answer a documented failure mode.
            </p>
            <Link className="button" href="/engineering">
              Start selector
            </Link>
          </div>
          <div className="threat-list">
            {threats.map((threat) => (
              <Reveal key={threat.id}>
                <InteractiveThreat threat={threat} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="shell">
          <div className="section-head">
            <div>
              <h2 className="section-title">Five families. Different jobs.</h2>
            </div>
            <p className="lede">
              Compare families by the problem they solve, then inspect individual
              product references and source records.
            </p>
          </div>
          <div className="family-grid">
            {families.map((family, index) => (
              <Link
                className="card family-card"
                href={`/solutions?family=${encodeURIComponent(family)}`}
                key={family}
              >
                <span className="family-index">0{index + 1}</span>
                <h3>{family}</h3>
                <p>{familyCopy[family]}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="featured-products">
        <div className="shell">
          <div className="section-head">
            <div>
              <h2 className="section-title" id="featured-products">
                Start with the route.
              </h2>
            </div>
            <div>
              <p className="lede">
                Product data remains attributable and traceable. Each detail page
                separates explanation from source-backed specifications.
              </p>
              <Link className="button-quiet" href="/solutions">
                View complete catalog →
              </Link>
            </div>
          </div>
          <div className="product-grid">
            {featured.map((item) => (
              <ProductCard product={item} key={item.slug} />
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="shell">
          <div className="section-head">
            <div>
              <h2 className="section-title">The environment changes by platform.</h2>
            </div>
            <p className="lede">
              Explore representative protection zones for e-mobility, machinery,
              railway, commercial vehicles, and agriculture.
            </p>
          </div>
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
                  <span>{application.zones.length} mapped zones</span>
                  <span>Explore →</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="shell cta">
          <div>
            <h2 className="section-title">Turn route conditions into a shortlist.</h2>
          </div>
          <div>
            <p>
              Use a transparent rule-based selector, compare up to six references,
              and create a local consultation draft. No lead is transmitted in the
              public portfolio build.
            </p>
            <div className="hero-actions">
              <Link className="button" href="/engineering">
                Start selector
              </Link>
              <DownloadCatalogButton />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
