"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { applications } from "@/data/applications";
import { products } from "@/data/catalog";
import { consultationSchema } from "@/lib/consultation";

type FieldErrors = Record<string, string>;

export function ConsultationForm() {
  const searchParams = useSearchParams();
  const initialProducts = useMemo(() => {
    const values = [
      searchParams.get("product") ?? "",
      ...(searchParams.get("products") ?? "").split(","),
    ].filter(Boolean);
    return Array.from(new Set(values))
      .filter((slug) => products.some((product) => product.slug === slug))
      .slice(0, 6);
  }, [searchParams]);

  const initialApplication = searchParams.get("application") ?? "";
  const [selected, setSelected] = useState(initialProducts);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<
    { state: "idle" | "working" | "success" | "error"; message: string }
  >({ state: "idle", message: "" });

  function toggleProduct(slug: string) {
    setSelected((current) =>
      current.includes(slug)
        ? current.filter((item) => item !== slug)
        : current.length < 6
          ? [...current, slug]
          : current,
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus({ state: "working", message: "Saving consultation draft…" });
    const data = new FormData(event.currentTarget);
    const payload = {
      name: data.get("name"),
      email: data.get("email"),
      company: data.get("company"),
      application: data.get("application"),
      temperature: data.get("temperature"),
      requirements: data.get("requirements"),
      products: selected,
      createdAt: new Date().toISOString(),
    };
    const parsed = consultationSchema.safeParse(payload);
    if (!parsed.success) {
      const fieldErrors: FieldErrors = {};
      parsed.error.issues.forEach((issue) => {
        const key = String(issue.path[0] ?? "form");
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      });
      setErrors(fieldErrors);
      setStatus({
        state: "error",
        message: "The draft was not saved. Correct the marked fields and try again.",
      });
      return;
    }

    setErrors({});
    try {
      if (process.env.NEXT_PUBLIC_LOCAL_INBOX === "true") {
        const response = await fetch("/api/consultations", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(parsed.data),
        });
        if (!response.ok) throw new Error("Local inbox rejected the draft.");
        setStatus({
          state: "success",
          message:
            "Draft saved to the local JSONL inbox. It was not emailed or transmitted to a company.",
        });
      } else {
        localStorage.setItem(
          "harness-atlas-consultation",
          JSON.stringify(parsed.data),
        );
        setStatus({
          state: "success",
          message:
            "Draft saved in this browser only. Nothing was sent to Harness Atlas, Relats, or any third party.",
        });
      }
    } catch (error) {
      setStatus({
        state: "error",
        message:
          error instanceof Error
            ? `The draft was not saved: ${error.message}`
            : "The draft was not saved.",
      });
    }
  }

  return (
    <form className="form-panel" noValidate onSubmit={submit}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="name">Name</label>
          <input className="text-field" id="name" name="name" autoComplete="name" />
          {errors.name && <span className="error">{errors.name}</span>}
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            className="text-field"
            id="email"
            name="email"
            type="email"
            autoComplete="email"
          />
          {errors.email && <span className="error">{errors.email}</span>}
        </div>
        <div className="field">
          <label htmlFor="company">Company or project (optional)</label>
          <input
            className="text-field"
            id="company"
            name="company"
            autoComplete="organization"
          />
        </div>
        <div className="field">
          <label htmlFor="application">Application</label>
          <select
            className="select-field"
            id="application"
            name="application"
            defaultValue={
              applications.some(
                (application) =>
                  application.name === initialApplication ||
                  application.name.startsWith(initialApplication),
              )
                ? applications.find(
                    (application) =>
                      application.name === initialApplication ||
                      application.name.startsWith(initialApplication),
                  )?.name
                : ""
            }
          >
            <option value="">Select an application</option>
            {applications.map((application) => (
              <option value={application.name} key={application.slug}>
                {application.name}
              </option>
            ))}
          </select>
          {errors.application && <span className="error">{errors.application}</span>}
        </div>
        <div className="field field-full">
          <label htmlFor="temperature">Maximum operating temperature</label>
          <input
            className="text-field"
            id="temperature"
            name="temperature"
            placeholder="Example: 180°C continuous, 220°C peak"
          />
          {errors.temperature && <span className="error">{errors.temperature}</span>}
        </div>
        <fieldset className="field field-full" style={{ border: 0, padding: 0 }}>
          <legend>Product references (optional, maximum six)</legend>
          <div className="compare-picker">
            {products.map((product) => {
              const checked = selected.includes(product.slug);
              return (
                <label className="check-card" key={product.slug}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && selected.length >= 6}
                    onChange={() => toggleProduct(product.slug)}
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
        </fieldset>
        <div className="field field-full">
          <label htmlFor="requirements">Route and protection requirements</label>
          <textarea
            className="text-area"
            id="requirements"
            name="requirements"
            placeholder="Describe routing, movement, fluids, voltage, diameter, standards, and the failure mode you are trying to prevent."
          />
          {errors.requirements && <span className="error">{errors.requirements}</span>}
        </div>
      </div>
      <p className="form-help">
        Public demo behavior: the validated draft is stored in your browser. It is
        not a real request and no company receives it.
      </p>
      <button className="button" type="submit" disabled={status.state === "working"}>
        {status.state === "working" ? "Saving draft…" : "Save consultation draft"}
      </button>
      {status.state !== "idle" && (
        <div
          className="form-status"
          data-state={status.state === "working" ? "success" : status.state}
          role={status.state === "error" ? "alert" : "status"}
        >
          {status.message}
        </div>
      )}
    </form>
  );
}
