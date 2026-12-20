"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { recommendProducts } from "@/lib/catalog";

const threatOptions = [
  ["abrasion", "Abrasion"],
  ["heat", "Heat"],
  ["impact", "Impact"],
  ["emi", "EMI"],
  ["noise", "Noise / vibration"],
  ["fire", "Fire"],
] as const;

export function EngineeringSelector() {
  const [temperature, setTemperature] = useState(150);
  const [installStage, setInstallStage] = useState<"new" | "terminated">("new");
  const [application, setApplication] = useState("Automotive");
  const [threats, setThreats] = useState<string[]>(["abrasion"]);

  const recommendations = useMemo(
    () =>
      recommendProducts({
        maxTemperature: temperature,
        installStage,
        application,
        threats,
      }),
    [temperature, installStage, application, threats],
  );

  function toggleThreat(value: string) {
    setThreats((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  const compareQuery = recommendations
    .slice(0, 4)
    .map((item) => item.product.slug)
    .join(",");

  return (
    <div className="selector-layout">
      <form className="selector-panel" onSubmit={(event) => event.preventDefault()}>
        <h2>Route conditions</h2>
        <div className="field" style={{ marginTop: "1.5rem" }}>
          <label htmlFor="temperature">
            Maximum continuous temperature: {temperature}°C
          </label>
          <input
            id="temperature"
            type="range"
            min="80"
            max="350"
            step="5"
            value={temperature}
            onChange={(event) => setTemperature(Number(event.target.value))}
          />
        </div>
        <div className="field" style={{ marginTop: "1.5rem" }}>
          <label htmlFor="application">Application</label>
          <select
            id="application"
            className="select-field"
            value={application}
            onChange={(event) => setApplication(event.target.value)}
          >
            {["Automotive", "EV", "Railway", "Construction", "Trucks", "Agriculture"].map(
              (item) => (
                <option key={item}>{item}</option>
              ),
            )}
          </select>
        </div>
        <fieldset className="field" style={{ marginTop: "1.5rem", border: 0, padding: 0 }}>
          <legend>Installation stage</legend>
          <label className="check-card">
            <input
              type="radio"
              name="stage"
              checked={installStage === "new"}
              onChange={() => setInstallStage("new")}
            />
            New harness / connectors accessible
          </label>
          <label className="check-card">
            <input
              type="radio"
              name="stage"
              checked={installStage === "terminated"}
              onChange={() => setInstallStage("terminated")}
            />
            Terminated harness / retrofit
          </label>
        </fieldset>
        <fieldset className="field" style={{ marginTop: "1.5rem", border: 0, padding: 0 }}>
          <legend>Primary threats</legend>
          {threatOptions.map(([value, label]) => (
            <label className="check-card" key={value}>
              <input
                type="checkbox"
                checked={threats.includes(value)}
                onChange={() => toggleThreat(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
      </form>
      <section className="results-panel" aria-live="polite">
        <p className="eyebrow">Transparent rule-based result</p>
        <h2>{recommendations.length} references shortlisted</h2>
        <p className="form-help">
          The score checks draft temperature range, application tags, installation
          stage, and threat coverage. It does not validate diameter, chemistry,
          electrical class, or certification scope.
        </p>
        <ol className="source-list">
          {recommendations.map((item) => (
            <li key={item.product.slug}>
              <strong>{item.product.name}</strong> · score {item.score}
              <br />
              <small>{item.reasons.slice(0, 4).join(" · ")}</small>
              <br />
              <Link href={`/solutions/${item.product.slug}`}>Inspect reference →</Link>
            </li>
          ))}
        </ol>
        {recommendations.length > 0 && (
          <div className="hero-actions" style={{ marginTop: "1.5rem" }}>
            <Link className="button" href={`/compare?products=${compareQuery}`}>
              Compare top results
            </Link>
            <Link
              className="button-secondary"
              href={`/consult?products=${compareQuery}&application=${application}`}
            >
              Create consultation draft
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
