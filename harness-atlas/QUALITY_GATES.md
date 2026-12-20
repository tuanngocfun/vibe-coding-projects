# Quality Gates

## Automated
- ESLint with Next.js core web vitals rules
- Strict TypeScript
- Unit tests for filtering, recommendations, validation, and compare limits
- Playwright workflows in Chromium and Firefox
- Axe accessibility scan on representative routes
- Production build

## Visual
- 1440 x 900 desktop
- 1024 x 768 tablet
- 390 x 844 mobile
- Reduced-motion mode
- WebGL-disabled fallback

## Failure Conditions
- Dead navigation, fake submission success, hydration failure, uncaught console
  error, missing attribution, inaccessible primary action, or nonfunctional
  keyboard flow.
