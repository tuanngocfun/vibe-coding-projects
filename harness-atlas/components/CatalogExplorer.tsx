"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useTransition } from "react";
import { ProductCard } from "@/components/ProductCard";
import { families, products, type ProductFamily } from "@/data/catalog";
import { filterProducts } from "@/lib/catalog";

const applications = ["All", "Automotive", "EV", "Railway", "Construction", "Trucks", "Agriculture"];

export function CatalogExplorer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const query = searchParams.get("q") ?? "";
  const familyParam = searchParams.get("family") ?? "All";
  const family = (families.includes(familyParam as ProductFamily)
    ? familyParam
    : "All") as ProductFamily | "All";
  const application = applications.includes(searchParams.get("application") ?? "")
    ? (searchParams.get("application") as string)
    : "All";

  const results = useMemo(
    () => filterProducts(products, { query, family, application }),
    [query, family, application],
  );

  function update(key: string, value: string) {
    const next = new URLSearchParams(searchParams.toString());
    if (!value || value === "All") next.delete(key);
    else next.set(key, value);
    startTransition(() => router.replace(`/solutions?${next.toString()}`, { scroll: false }));
  }

  return (
    <>
      <div className="catalog-toolbar" aria-busy={isPending}>
        <input
          className="search-field"
          type="search"
          aria-label="Search products"
          placeholder="Search material, protection, standard…"
          value={query}
          onChange={(event) => update("q", event.target.value)}
        />
        <select
          className="select-field"
          aria-label="Filter by application"
          value={application}
          onChange={(event) => update("application", event.target.value)}
        >
          {applications.map((item) => (
            <option value={item} key={item}>
              {item === "All" ? "All applications" : item}
            </option>
          ))}
        </select>
        <div className="filter-tabs" aria-label="Filter by product family">
          {(["All", ...families] as const).map((item) => (
            <button
              className="filter-tab"
              type="button"
              aria-pressed={family === item}
              onClick={() => update("family", item)}
              key={item}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <p className="result-count" aria-live="polite">
        {results.length} {results.length === 1 ? "reference" : "references"} shown
      </p>
      <div className="product-grid">
        {results.map((item) => (
          <ProductCard product={item} key={item.slug} />
        ))}
        {results.length === 0 && (
          <div className="empty-state">
            <h2>No references match those filters.</h2>
            <p>Try a broader material, family, or application term.</p>
            <button
              className="button-secondary"
              type="button"
              onClick={() => router.replace("/solutions")}
            >
              Clear filters
            </button>
          </div>
        )}
      </div>
    </>
  );
}
