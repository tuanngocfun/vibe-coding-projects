import type { Metadata } from "next";
import { Suspense } from "react";
import { ConsultationForm } from "@/components/ConsultationForm";

export const metadata: Metadata = {
  title: "Consultation draft",
  description: "Create and save a local engineering consultation draft.",
};

export default function ConsultPage() {
  return (
    <div className="shell">
      <header className="page-hero">
        <p className="eyebrow">Local portfolio workflow</p>
        <h1 className="page-title">Capture the engineering context.</h1>
        <p className="lede">
          A credible recommendation starts with route conditions, not a generic
          contact message. This demonstration validates and saves a structured
          draft locally; it does not send a lead.
        </p>
      </header>
      <section className="section form-layout" style={{ paddingTop: 0 }}>
        <aside>
          <h2>Include what changes selection.</h2>
          <ul className="feature-list">
            <li>Continuous and peak temperature</li>
            <li>Bundle diameter and connector envelope</li>
            <li>Movement, vibration, and contact points</li>
            <li>Chemical and exterior exposure</li>
            <li>Voltage, EMI, and electrical insulation need</li>
            <li>Applicable standard and qualification stage</li>
          </ul>
        </aside>
        <Suspense fallback={<p>Loading consultation form…</p>}>
          <ConsultationForm />
        </Suspense>
      </section>
    </div>
  );
}
