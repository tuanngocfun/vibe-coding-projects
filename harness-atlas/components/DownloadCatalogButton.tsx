"use client";

import { useState } from "react";

export function DownloadCatalogButton({
  className = "button-secondary",
}: {
  className?: string;
}) {
  const [status, setStatus] = useState<"idle" | "working" | "error">("idle");

  async function download() {
    setStatus("working");
    try {
      const { downloadCatalog } = await import("@/lib/catalog-pdf");
      downloadCatalog();
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  return (
    <button className={className} disabled={status === "working"} onClick={download}>
      {status === "working"
        ? "Preparing PDF…"
        : status === "error"
          ? "PDF failed — retry"
          : "Download catalog PDF"}
    </button>
  );
}
