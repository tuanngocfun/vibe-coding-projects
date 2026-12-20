export function Disclaimer({ compact = false }: { compact?: boolean }) {
  return (
    <aside className="notice" aria-label="Project disclaimer">
      <span aria-hidden="true">i</span>
      <div>
        <strong>Unofficial engineering study.</strong>{" "}
        {compact
          ? "Confirm every specification with the manufacturer before selection."
          : "Harness Atlas is an independent learning project, not a manufacturer or distributor. Product names belong to their respective owners. Confirm specifications, standards, variants, and suitability directly with the manufacturer before making an engineering decision."}
      </div>
    </aside>
  );
}
