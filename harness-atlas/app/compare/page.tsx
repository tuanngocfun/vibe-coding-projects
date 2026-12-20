import type { Metadata } from "next";
import { Suspense } from "react";
import { ComparisonTool } from "@/components/ComparisonTool";
import { Disclaimer } from "@/components/Disclaimer";

export const metadata: Metadata = {
  title: "Compare products",
  description: "Compare up to six wire-harness protection references.",
};

export default function ComparePage() {
  return (
    <div className="shell">
      <header className="page-hero">
        <p className="eyebrow">Side-by-side reference</p>
        <h1 className="page-title">Compare the properties that shape selection.</h1>
        <p className="lede">
          Add up to six products. This view compares catalog metadata, not approved
          equivalence or application suitability.
        </p>
      </header>
      <Disclaimer compact />
      <section className="section" style={{ paddingTop: "3rem" }}>
        <Suspense fallback={<p>Loading comparison…</p>}>
          <ComparisonTool />
        </Suspense>
      </section>
    </div>
  );
}
