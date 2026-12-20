# Architecture

Harness Atlas is a statically rendered Next.js catalog with small client
islands for filters, procedural WebGL scenes, comparison, and consultation.

- `app/`: routes, metadata, API endpoints, and route composition.
- `components/`: reusable interface, catalog, form, and 3D components.
- `data/`: typed product, application, threat, and source records.
- `lib/`: filtering, recommendation, validation, and PDF helpers.
- `tests/`: deterministic logic tests and browser workflows.

Product claims point to a `SourceRecord`. Visuals are original procedural
representations and are not digital twins of manufacturer products.
