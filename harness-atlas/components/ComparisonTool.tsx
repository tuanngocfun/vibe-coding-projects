"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { products } from "@/data/catalog";
import { normalizeCompareSlugs } from "@/lib/catalog";

export function ComparisonTool() {
  const searchParams = useSearchParams();
  const initialSelected = normalizeCompareSlugs(
    (searchParams.get("products") ?? "").split(",").filter(Boolean),
  );
  const [selected, setSelected] = useState(initialSelected);
  const selectedProducts = selected
    .map((slug) => products.find((product) => product.slug === slug))
      .filter(Boolean);

  useEffect(() => {
    const syncFromLocation = () => {
      const params = new URLSearchParams(window.location.search);
      setSelected(
        normalizeCompareSlugs(
          (params.get("products") ?? "").split(",").filter(Boolean),
        ),
      );
    };
    window.addEventListener("popstate", syncFromLocation);
    return () => window.removeEventListener("popstate", syncFromLocation);
  }, []);

  function toggle(slug: string) {
    const next = selected.includes(slug)
      ? selected.filter((item) => item !== slug)
      : selected.length < 6
        ? [...selected, slug]
        : selected;
    setSelected(next);
    const url = next.length
      ? `/compare?products=${next.join(",")}`
      : "/compare";
    window.history.replaceState(null, "", url);
  }

  const rows = [
    ["Family", (slug: string) => products.find((item) => item.slug === slug)?.family],
    ["Material", (slug: string) => products.find((item) => item.slug === slug)?.material],
    ["Temperature", (slug: string) => products.find((item) => item.slug === slug)?.temperature],
    ["Construction", (slug: string) => products.find((item) => item.slug === slug)?.expansion],
    [
      "Protection",
      (slug: string) => products.find((item) => item.slug === slug)?.protection.join(", "),
    ],
    [
      "Standards",
      (slug: string) => products.find((item) => item.slug === slug)?.standards.join(", "),
    ],
  ] as const;

  return (
    <>
      <p className="result-count" aria-live="polite">
        {selected.length} of 6 products selected
      </p>
      <div className="compare-picker">
        {products.map((product) => {
          const checked = selected.includes(product.slug);
          const disabled = !checked && selected.length >= 6;
          return (
            <label className="check-card" key={product.slug}>
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggle(product.slug)}
              />
              <span>
                <strong>{product.name}</strong>
                <br />
                <small>{product.family}</small>
              </span>
            </label>
          );
        })}
      </div>
      {selectedProducts.length ? (
        <div className="comparison-wrap">
          <table className="comparison-table">
            <caption className="sr-only">Selected product comparison</caption>
            <thead>
              <tr>
                <th scope="col">Property</th>
                {selectedProducts.map((product) => (
                  <th scope="col" key={product?.slug}>
                    {product?.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {selected.map((slug) => (
                    <td key={slug}>{value(slug)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state" style={{ marginTop: "2rem" }}>
          <h2>Select two or more references to compare.</h2>
          <p>The URL updates as you select products, so this comparison can be shared.</p>
        </div>
      )}
    </>
  );
}
