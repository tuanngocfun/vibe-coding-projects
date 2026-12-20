import type { MetadataRoute } from "next";
import { applications } from "@/data/applications";
import { products } from "@/data/catalog";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://harness-atlas.example";
  const staticRoutes = [
    "",
    "/solutions",
    "/applications",
    "/engineering",
    "/compare",
    "/consult",
    "/sources",
  ];

  return [
    ...staticRoutes.map((route) => ({
      url: `${base}${route}`,
      lastModified: new Date("2026-06-06"),
    })),
    ...products.map((product) => ({
      url: `${base}/solutions/${product.slug}`,
      lastModified: new Date("2026-06-06"),
    })),
    ...applications.map((application) => ({
      url: `${base}/applications/${application.slug}`,
      lastModified: new Date("2026-06-06"),
    })),
  ];
}
