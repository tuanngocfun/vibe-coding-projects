import { describe, expect, it } from "vitest";
import { products } from "@/data/catalog";
import {
  filterProducts,
  normalizeCompareSlugs,
  recommendProducts,
} from "@/lib/catalog";

describe("catalog filtering", () => {
  it("filters by family, application, and free text", () => {
    const result = filterProducts(products, {
      family: "Thermal",
      application: "EV",
      query: "silicone",
    });

    expect(result.length).toBeGreaterThan(0);
    expect(result.every((item) => item.family === "Thermal")).toBe(true);
    expect(result.every((item) => item.applications.includes("EV"))).toBe(true);
  });

  it("returns an empty list for an impossible query", () => {
    expect(filterProducts(products, { query: "not-a-real-material" })).toEqual([]);
  });
});

describe("engineering recommendations", () => {
  it("prioritizes self-closing products for terminated harnesses", () => {
    const result = recommendProducts({
      maxTemperature: 140,
      installStage: "terminated",
      application: "Automotive",
      threats: ["abrasion", "noise"],
    });

    expect(result.length).toBeGreaterThan(0);
    expect(["Self-closing", "Mechanical"]).toContain(result[0].product.family);
    expect(
      result.some((item) =>
        item.reasons.includes("can be installed after termination"),
      ),
    ).toBe(true);
  });

  it("excludes products below the requested continuous temperature", () => {
    const result = recommendProducts({
      maxTemperature: 300,
      installStage: "new",
      application: "Construction",
      threats: ["heat"],
    });

    expect(result.every((item) => item.product.maxTemp >= 300)).toBe(true);
  });
});

describe("comparison normalization", () => {
  it("removes duplicates, invalid values, and caps the list at six", () => {
    const values = [
      products[0].slug,
      products[0].slug,
      "invalid",
      ...products.slice(1, 9).map((item) => item.slug),
    ];
    const result = normalizeCompareSlugs(values);

    expect(result).toHaveLength(6);
    expect(new Set(result).size).toBe(6);
    expect(result).not.toContain("invalid");
  });
});
