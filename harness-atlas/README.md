# Harness Atlas

An interactive 3D engineering catalog exploring wire-harness protection systems. Built as a learning project demonstrating procedural visualization, technical documentation architecture, and source-attributed product data.

![Status](https://img.shields.io/badge/status-complete-success)
![Node](https://img.shields.io/badge/node-%3E%3D20.9.0-blue)
![License](https://img.shields.io/badge/license-Educational-orange)

## Overview

Harness Atlas showcases how complex technical products can be explained through:
- **Procedural 3D visualization** using React Three Fiber
- **Transparent selection logic** with rule-based recommendations
- **Source-attributed specifications** linking claims to manufacturer data
- **Accessible fallbacks** for reduced-motion and no-WebGL contexts

This is an **independent portfolio project**, not affiliated with any manufacturer.

## Features

### ✅ Implemented & Working

- **🎨 Interactive 3D Scenes**
  - Procedural harness models (braided sleeving, wire bundles)
  - Product-specific variations (thermal, self-closing, impact, EMI)
  - Orbit controls, auto-rotation, lighting
  - WebGL detection with graceful fallbacks

- **📦 Product Catalog** (20 products across 5 families)
  - Real-time filtering by family, application, search query
  - Product cards with procedural visuals
  - Detailed product pages with specifications
  - Source attribution for all claims

- **🔧 Engineering Selector**
  - Rule-based recommendation engine
  - Threat assessment (thermal, EMI, abrasion, chemical, impact, fire)
  - Temperature range filtering
  - Results with confidence scoring

- **📊 Comparison Tool**
  - Side-by-side product comparison
  - Up to 6 products simultaneously
  - Sticky row headers for easy scanning
  - Spec-level comparison

- **📝 Consultation Form**
  - Project requirements capture
  - Client-side draft persistence (localStorage)
  - PDF generation for offline review
  - No server transmission (privacy-preserving demo)

- **🗺️ Application Maps**
  - Platform-specific protection zones (EV, construction, railway, trucks, agriculture)
  - Threat mapping per application context
  - Suggested product families per zone

- **📋 Source Documentation**
  - Complete source record listing
  - Manufacturer attribution
  - License tracking
  - Transparency policy

- **♿ Accessibility**
  - Semantic HTML structure
  - ARIA labels and live regions
  - Keyboard navigation support
  - Focus-visible indicators
  - Reduced-motion fallbacks
  - Skip-to-content link

- **📱 Responsive Design**
  - Mobile-first layout (390px+)
  - Tablet breakpoint (768px)
  - Desktop optimal (1200px)
  - WebGL disabled on mobile < 680px

## Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Framework | Next.js (App Router) | 16.2.7 |
| UI Library | React | 19.2.7 |
| 3D Engine | Three.js | 0.184.0 |
| 3D React | React Three Fiber | 9.6.1 |
| 3D Helpers | Drei | 10.7.7 |
| Animation | GSAP | 3.15.0 |
| Styling | Tailwind CSS | 4.3.0 |
| Type Safety | TypeScript | 5.9.3 |
| Testing | Vitest | 4.1.8 |
| E2E Testing | Playwright | 1.60.0 |
| Accessibility | axe-core | 4.12.0 |
| PDF Generation | jsPDF | 4.2.1 |
| Validation | Zod | 4.4.3 |

## Project Structure

```
├── app/                          # Next.js routes
│   ├── page.tsx                  # Homepage (hero, threats, families)
│   ├── solutions/                # Product catalog
│   │   ├── page.tsx              # Filterable product grid
│   │   └── [slug]/page.tsx       # Individual product detail
│   ├── applications/             # Application maps
│   │   ├── page.tsx              # Application index
│   │   └── [slug]/page.tsx       # Application detail with zones
│   ├── engineering/page.tsx      # Engineering selector
│   ├── compare/page.tsx          # Product comparison
│   ├── consult/page.tsx          # Consultation form
│   ├── sources/page.tsx          # Source documentation
│   └── layout.tsx                # Root layout
├── components/                   # React components
│   ├── three/                    # 3D scene components
│   │   ├── HarnessScene.tsx      # Main hero harness
│   │   └── ProductScene.tsx      # Product variations
│   ├── CatalogExplorer.tsx       # Product filtering UI
│   ├── ComparisonTool.tsx        # Comparison table
│   ├── ConsultationForm.tsx      # Form with validation
│   ├── EngineeringSelector.tsx   # Recommendation logic
│   ├── Header.tsx                # Site navigation
│   ├── Footer.tsx                # Site footer
│   └── SceneFrame.tsx            # WebGL wrapper with fallback
├── data/                         # Typed data records
│   ├── catalog.ts                # Products (20), families (5)
│   ├── applications.ts           # Application zones
│   └── threats.ts                # Threat definitions
├── lib/                          # Business logic
│   ├── catalog.ts                # Filtering & recommendations
│   ├── catalog-pdf.ts            # PDF generation
│   └── consultation.ts           # Persistence logic
├── tests/                        # Test suites
│   ├── catalog.test.ts           # Unit tests for logic
│   └── e2e.spec.ts               # Browser workflows
└── globals.css                   # Design system

Total: ~2,000 lines of code (excluding tests)
```

## Installation & Setup

### Prerequisites

**Critical:** Node.js **≥20.9.0** is required for Next.js 16.

Check your version:
```bash
node -v
```

If you have Node.js 18 or older, **upgrade first**:

#### Option 1: Using nvm (Recommended)
```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22
nvm alias default 22
```

#### Option 2: Using apt (Ubuntu/Debian)
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

See [UPGRADE_PATH.md](docs/setup/UPGRADE_PATH.md) for detailed upgrade instructions.

### Installation

```bash
# Clone the repository
cd /home/ngocnt/threeD-web

# Install pnpm (if not already installed)
corepack enable
corepack prepare pnpm@latest --activate

# Install dependencies
pnpm install

# Run development server
pnpm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Available Scripts

```bash
# Development
pnpm run dev          # Start dev server (localhost:3000)

# Production
pnpm run build        # Build for production
pnpm start            # Start production server

# Quality checks
pnpm run lint         # ESLint (code quality)
pnpm run typecheck    # TypeScript (type safety)
pnpm run test         # Vitest (unit tests)
pnpm run test:e2e     # Playwright (browser tests)
pnpm run verify       # All checks + build + e2e
```

## Testing

### Unit Tests
```bash
pnpm run test
```

Tests cover:
- Product filtering logic (family, application, query)
- Engineering recommendation engine
- Temperature range filtering
- Comparison limits (max 6 products)
- Form validation

### E2E Tests
```bash
pnpm run test:e2e
```

Workflows tested:
- Homepage navigation
- Product catalog search and filtering
- Product detail page
- Engineering selector recommendations
- Comparison tool (add, remove, compare)
- Consultation form submission
- Accessibility scan (axe-core)

Browsers: Chromium, Firefox

## Design System

### Color Palette
- **Paper:** `#f4f2eb` (off-white background)
- **Ink:** `#171714` (near-black text)
- **Ink Soft:** `#4e4e47` (secondary text)
- **Orange:** `#e45d22` (brand accent)
- **Night:** `#111311` (dark sections)
- **Lime:** `#d9ff61` (highlight accent)

### Typography
- **Display:** `clamp(3.3rem, 8vw, 7.4rem)` with `-0.075em` tracking
- **Section Title:** `clamp(2.5rem, 5vw, 5rem)` with `-0.055em` tracking
- **Body:** `clamp(1.05rem, 1.8vw, 1.3rem)` with `1.65` line-height
- **System Font:** Arial/Helvetica (reliable baseline)

### Layout
- **Max Width:** 1200px container
- **Grid:** CSS Grid for multi-column (not flexbox math)
- **Spacing:** `clamp(5rem, 10vw, 9rem)` section padding
- **Border Radius:** `1.5rem` (cards), `999px` (buttons)

### Motion
- **Reduced Motion:** Respects `prefers-reduced-motion: reduce`
- **Button Hover:** `translateY(-2px)` with 180ms ease
- **Button Active:** `translateY(0)` with shadow reduction
- **Card Hover:** `translateY(-4px)` with colored shadow
- **3D Auto-rotate:** `delta * 0.08` radians/frame

## Data Model

### Product Record
```typescript
{
  slug: string
  name: string
  family: "Mechanical" | "Thermal" | "Self-closing" | "Impact" | "EMI"
  visual: "mechanical" | "thermal" | "closure" | "impact" | "emi"
  protection: string[]
  tempMin: number
  tempMax: number
  material: string
  applications: string[]
  standards: string[]
  featured: boolean
  summary: string
  features: string[]
  source: SourceRecord
}
```

### Source Record
```typescript
{
  id: string
  type: "manufacturer_datasheet" | "standard_document" | "industry_handbook"
  title: string
  url: string
  accessed: string
  note?: string
}
```

## Quality Gates

Before any commit:
1. ✅ `pnpm run lint` — ESLint passes
2. ✅ `pnpm run typecheck` — TypeScript strict mode passes
3. ✅ `pnpm run test` — Unit tests pass
4. ✅ `pnpm run build` — Production build succeeds
5. ✅ `pnpm run test:e2e` — Browser workflows pass in Chromium + Firefox

## Accessibility Checklist

- [x] Semantic HTML (`<nav>`, `<main>`, `<section>`, `<article>`)
- [x] Skip-to-content link
- [x] ARIA labels on interactive controls
- [x] ARIA live regions for dynamic content
- [x] `:focus-visible` indicators (3px orange outline)
- [x] Keyboard navigation (Tab, Enter, Space)
- [x] Reduced-motion fallbacks
- [x] WebGL fallback (static graphic)
- [x] Color contrast WCAG AA (4.5:1 for text)
- [x] Alt text on meaningful images
- [x] Form validation with inline errors
- [x] No reliance on color alone for information

## Browser Support

| Browser | Version | Status |
|---|---|---|
| Chrome/Edge | 120+ | ✅ Fully supported |
| Firefox | 120+ | ✅ Fully supported |
| Safari | 17+ | ✅ Supported (WebGL may vary) |
| Mobile Safari | iOS 17+ | ⚠️ WebGL disabled < 680px |
| Mobile Chrome | Android 120+ | ⚠️ WebGL disabled < 680px |

**Note:** WebGL scenes are automatically disabled on:
- Screens < 680px wide (mobile)
- `prefers-reduced-motion: reduce`
- No WebGL2 support detected

A static fallback graphic is shown instead.

## Deployment

### Vercel (Recommended)
```bash
# Push to GitHub
git push origin main

# Deploy via Vercel CLI
npx vercel
```

### Self-Hosted
```bash
# Build static export
pnpm run build

# Output in .next/ directory
# Serve with any Node.js hosting
```

## License & Attribution

**Educational Project License** — This is a learning project and portfolio demonstration.

### Attribution Requirements
- All product names, specifications, and manufacturer references are attributed to their respective owners
- Procedural 3D visuals are original work (not digital twins of real products)
- Source records document all claims with URLs and access dates
- The project explicitly states it is unofficial and independent

### Disclaimers
1. **Not affiliated:** This project is not affiliated with, endorsed by, or representing any manufacturer
2. **No warranty:** Specifications are presented for educational purposes only
3. **Verification required:** Always confirm specifications directly with manufacturers before engineering decisions
4. **No liability:** The project maintainers assume no liability for decisions based on this catalog

## Contributing

This is a portfolio project not currently accepting contributions. However, you may:
- Fork the repository for learning purposes
- Use the architecture as a reference for your own projects
- Adapt the design system for non-commercial work

## Contact

**Project Type:** Educational portfolio demonstration  
**Status:** Complete (2026-06-07)  
**Maintainer:** Portfolio project (see Git history)

## Acknowledgments

- **Three.js Community** — 3D rendering engine
- **React Three Fiber** — React bindings for Three.js
- **Drei** — Useful helpers for R3F
- **Next.js Team** — React framework
- **Tailwind Labs** — CSS framework
- **Relats** — Manufacturer whose products inspired this study (not affiliated)

## Roadmap

This project is feature-complete for portfolio purposes. Potential future explorations:

- [ ] Interactive cross-section diagrams
- [ ] Augmented reality (AR) product viewer
- [ ] Multi-language support
- [ ] Advanced filtering (Boolean logic, range sliders)
- [ ] Comparison export (CSV, Excel)
- [ ] Dark mode theme
- [ ] Performance monitoring dashboard
- [ ] Server-side consultation storage (with auth)

---

**Current Status:** ✅ Complete & Ready for Production

**Last Updated:** 2026-06-07

**Node.js Requirement:** ≥20.9.0 ([Upgrade Guide](docs/setup/UPGRADE_PATH.md))
