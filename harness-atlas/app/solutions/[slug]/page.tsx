import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Disclaimer } from "@/components/Disclaimer";
import { SceneFrame } from "@/components/SceneFrame";
import { ProductScene } from "@/components/three/ProductScene";
import { getProduct, getSource } from "@/data/catalog";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const product = getProduct((await params).slug);
  if (!product) return {};
  return {
    title: product.name,
    description: product.summary,
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const product = getProduct((await params).slug);
  if (!product) notFound();
  const sourceRecords = product.sourceIds.map(getSource).filter(Boolean);

  return (
    <>
      <div className="shell">
        <section className="page-hero product-hero-grid">
          <div>
            <p className="eyebrow">{product.family} protection</p>
            <h1 className="page-title">{product.name}</h1>
            <p className="lede">{product.summary}</p>
            <div className="product-facts">
              <div className="product-fact">
                <span>Material</span>
                <strong>{product.material}</strong>
              </div>
              <div className="product-fact">
                <span>Draft range</span>
                <strong>{product.temperature}</strong>
              </div>
              <div className="product-fact">
                <span>Construction</span>
                <strong>{product.expansion}</strong>
              </div>
              <div className="product-fact">
                <span>Applications</span>
                <strong>{product.applications.join(", ")}</strong>
              </div>
            </div>
            <div className="hero-actions" style={{ marginTop: "1.5rem" }}>
              <Link
                className="button"
                href={`/consult?product=${encodeURIComponent(product.slug)}`}
              >
                Add to consultation
              </Link>
              <Link className="button-secondary" href={`/compare?products=${product.slug}`}>
                Compare
              </Link>
            </div>
          </div>
          <SceneFrame
            className="product-scene"
            label="Drag and zoom · conceptual procedural model"
          >
            <ProductScene visual={product.visual} />
          </SceneFrame>
        </section>
        <Disclaimer compact />
        <section className="section content-grid">
          <div>
            <p className="eyebrow">Design intent</p>
            <h2 className="section-title">What this reference is meant to solve.</h2>
            <ul className="feature-list">
              {product.highlights.map((highlight) => (
                <li key={highlight}>{highlight}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="eyebrow">Technical context</p>
            <h2 style={{ fontSize: "2rem" }}>Protection and standards</h2>
            <div className="tag-row">
              {product.protection.map((item) => (
                <span className="tag" key={item}>
                  {item}
                </span>
              ))}
            </div>
            <ul className="feature-list">
              {product.standards.map((standard) => (
                <li key={standard}>{standard} — verify variant applicability</li>
              ))}
            </ul>
          </div>
        </section>
        <section className="section" style={{ paddingTop: 0 }}>
          <p className="eyebrow">Evidence trail</p>
          <h2 className="section-title">Sources used for this record.</h2>
          <ul className="source-list" style={{ marginTop: "2rem" }}>
            {sourceRecords.map((source) =>
              source ? (
                <li key={source.id}>
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title} ↗
                  </a>
                  <br />
                  <small>
                    {source.publisher} · accessed {source.accessed} · {source.note}
                  </small>
                </li>
              ) : null,
            )}
          </ul>
        </section>
      </div>
    </>
  );
}
