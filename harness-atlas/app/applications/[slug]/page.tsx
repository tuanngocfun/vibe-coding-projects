import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getApplication } from "@/data/applications";
import { products } from "@/data/catalog";
import { ProductCard } from "@/components/ProductCard";
import { Disclaimer } from "@/components/Disclaimer";

interface ApplicationPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: ApplicationPageProps): Promise<Metadata> {
  const application = getApplication((await params).slug);
  if (!application) return {};
  return { title: application.name, description: application.summary };
}

export default async function ApplicationPage({ params }: ApplicationPageProps) {
  const application = getApplication((await params).slug);
  if (!application) notFound();

  const terms =
    application.slug === "electric-vehicles"
      ? ["EV"]
      : application.slug === "buses-and-trucks"
        ? ["Trucks"]
        : application.slug === "construction-machines"
          ? ["Construction"]
          : [application.name.replace(" vehicles", "")];

  const related = products
    .filter((product) => product.applications.some((item) => terms.includes(item)))
    .slice(0, 3);

  return (
    <div className="shell">
      <header
        className="page-hero application-hero"
        style={
          { "--application-accent": application.accent } as React.CSSProperties
        }
      >
        <p className="eyebrow" style={{ color: "white" }}>
          {application.eyebrow}
        </p>
        <h1 className="page-title">{application.name}</h1>
        <p className="lede">{application.summary}</p>
      </header>
      <section className="section content-grid">
        <div>
          <p className="eyebrow">Design challenge</p>
          <h2 className="section-title">Map the zone before the material.</h2>
        </div>
        <div>
          <p className="lede">{application.challenge}</p>
          <div className="tag-row">
            {application.standards.map((standard) => (
              <span className="tag" key={standard}>
                {standard}
              </span>
            ))}
          </div>
        </div>
      </section>
      <section style={{ paddingBottom: "5rem" }}>
        <div className="zone-grid">
          {application.zones.map((zone, index) => (
            <article className="zone" key={zone.name}>
              <span>Zone 0{index + 1} / {zone.family}</span>
              <h3>{zone.name}</h3>
              <p>{zone.need}</p>
            </article>
          ))}
        </div>
      </section>
      <Disclaimer compact />
      <section className="section">
        <div className="section-head">
          <div>
            <p className="eyebrow">Reference shortlist</p>
            <h2 className="section-title">Products mapped to this sector.</h2>
          </div>
          <div>
            <p className="lede">
              These are educational starting points, not approved selections.
            </p>
            <Link
              className="button-quiet"
              href={`/solutions?application=${encodeURIComponent(terms[0])}`}
            >
              See all matching references →
            </Link>
          </div>
        </div>
        <div className="product-grid">
          {related.map((product) => (
            <ProductCard product={product} key={product.slug} />
          ))}
        </div>
      </section>
    </div>
  );
}
