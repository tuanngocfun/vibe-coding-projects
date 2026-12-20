import type { Metadata } from "next";
import { Suspense } from "react";
import { CatalogExplorer } from "@/components/CatalogExplorer";
import { Disclaimer } from "@/components/Disclaimer";
import { DownloadCatalogButton } from "@/components/DownloadCatalogButton";

export const metadata: Metadata = {
  title: "Product catalog",
  description: "Search and filter twenty attributed wire-harness protection references.",
};

export default function SolutionsPage() {
  return (
    <div className="shell">
      <header className="page-hero">
        <p className="eyebrow">20 attributed references</p>
        <h1 className="page-title">Protection systems, organized by failure mode.</h1>
        <p className="lede">
          Search by family, application, material, protection need, or standard.
          Use each result as a starting point, then verify its current manufacturer
          data sheet.
        </p>
        <div className="hero-actions">
          <DownloadCatalogButton className="button" />
          <a className="button-secondary" href="/compare">
            Compare up to six
          </a>
        </div>
      </header>
      <Disclaimer compact />
      <section className="section" style={{ paddingTop: "3rem" }}>
        <Suspense fallback={<p>Loading catalog filters…</p>}>
          <CatalogExplorer />
        </Suspense>
      </section>
    </div>
  );
}
