import type { Metadata } from "next";
import { Disclaimer } from "@/components/Disclaimer";
import { EngineeringSelector } from "@/components/EngineeringSelector";

export const metadata: Metadata = {
  title: "Engineering selector",
  description: "Build a transparent shortlist from route conditions and protection threats.",
};

export default function EngineeringPage() {
  return (
    <div className="shell">
      <header className="page-hero">
        <p className="eyebrow">Route-to-material workflow</p>
        <h1 className="page-title">Describe the environment. Build a shortlist.</h1>
        <p className="lede">
          This educational selector exposes its reasoning. It narrows the catalog;
          it does not replace an application engineer, test plan, or approved data
          sheet.
        </p>
      </header>
      <Disclaimer compact />
      <section className="section" style={{ paddingTop: "3rem" }}>
        <EngineeringSelector />
      </section>
    </div>
  );
}
