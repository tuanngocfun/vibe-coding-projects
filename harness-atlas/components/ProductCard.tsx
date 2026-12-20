import Link from "next/link";
import type { Product } from "@/data/catalog";

export function ProductCard({ product }: { product: Product }) {
  return (
    <article className="card product-card">
      <div className="product-visual" data-visual={product.visual} aria-hidden="true" />
      <div className="card-body">
        <p className="card-kicker">{product.family}</p>
        <h3>
          <Link href={`/solutions/${product.slug}`}>{product.name}</Link>
        </h3>
        <p>{product.tagline}</p>
        <div className="tag-row">
          <span className="tag">{product.temperature}</span>
          <span className="tag">{product.expansion}</span>
        </div>
        <div className="card-foot">
          <span>{product.protection.slice(0, 2).join(" + ")}</span>
          <Link href={`/solutions/${product.slug}`} aria-label={`Explore ${product.name}`}>
            Explore →
          </Link>
        </div>
      </div>
    </article>
  );
}
