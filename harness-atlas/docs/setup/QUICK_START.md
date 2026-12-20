# Quick Start Guide
**Harness Atlas - Post-Setup Instructions**

---

## Automated Setup (Recommended)

Run the automated setup script that handles everything:

```bash
cd /path/to/vibe-coding-projects/harness-atlas
bash setup.sh
```

This script will:
1. Check your Node.js version
2. Install Node.js 22 via nvm (if needed)
3. Install pnpm
4. Clean old dependencies
5. Install fresh dependencies
6. Run all validation checks (lint, typecheck, test, build)
7. Confirm everything works

**Estimated time:** 5-10 minutes

---

## Manual Setup (If Automated Fails)

### Step 1: Upgrade Node.js

**Option A - Using nvm (recommended):**
```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22
nvm alias default 22
node -v  # Should show v22.x.x
```

**Option B - Using apt (Ubuntu/Debian):**
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v  # Should show v22.x.x
```

### Step 2: Install pnpm

```bash
corepack enable
corepack prepare pnpm@latest --activate
pnpm --version  # Verify installation
```

### Step 3: Clean Install

```bash
cd /path/to/vibe-coding-projects/harness-atlas
rm -rf node_modules package-lock.json pnpm-lock.yaml .next
pnpm install
```

### Step 4: Validate

```bash
pnpm run lint        # Should pass with 0 errors
pnpm run typecheck   # Should pass with 0 errors
pnpm run test        # Should pass all unit tests
pnpm run build       # Should build successfully
```

---

## Health Check

Run the health check script to verify everything:

```bash
cd /path/to/vibe-coding-projects/harness-atlas
bash health-check.sh
```

This checks:
- Node.js version (≥20.9.0)
- pnpm installation
- All files present
- All routes exist
- All components exist
- Code quality (ESLint, TypeScript)

Expected output:
```
✓ All critical checks passed!
Passed: 35
Warnings: 0
Failed: 0
```

---

## Starting the Application

### Development Mode

```bash
pnpm run dev
```

Expected output:
```
▲ Next.js 16.2.7
- Local:        http://localhost:3000
- Environments: .env.local

✓ Ready in 2.3s
```

Open http://localhost:3000 in your browser.

### Production Mode

```bash
pnpm run build   # Build first
pnpm run start   # Start production server
```

---

## Verification Checklist

Once the dev server is running, verify:

### Homepage (/)
- [ ] 3D harness scene loads and is interactive (drag to rotate)
- [ ] Hero layout is balanced (text left, scene right)
- [ ] Buttons have smooth hover effects
- [ ] "Start selector" CTA appears in hero
- [ ] Stats show -73°C, +347°C, 6 threats
- [ ] Threat list displays 6 items
- [ ] Family cards show 5 families
- [ ] Featured products grid shows products
- [ ] Application cards display
- [ ] No console errors

### Product Catalog (/solutions)
- [ ] Product grid displays 20 products
- [ ] Search box filters products
- [ ] Family filter tabs work
- [ ] Application dropdown filters
- [ ] Result count updates correctly
- [ ] Product cards have visuals
- [ ] Clicking product navigates to detail page

### Product Detail (/solutions/[slug])
- [ ] Product name and specs display
- [ ] 3D product scene loads
- [ ] Features list displays
- [ ] Source attribution present
- [ ] "Compare" button works

### Engineering Selector (/engineering)
- [ ] Threat checkboxes work
- [ ] Temperature inputs accept numbers
- [ ] "Get recommendations" button works
- [ ] Results display with products
- [ ] Confidence scores shown

### Comparison (/compare)
- [ ] Product picker shows available products
- [ ] Can add up to 6 products
- [ ] Comparison table displays
- [ ] Can remove products
- [ ] Specs align correctly

### Consultation (/consult)
- [ ] Form fields accept input
- [ ] Validation shows errors
- [ ] PDF download button works
- [ ] Form persists to localStorage
- [ ] No server errors

### Applications (/applications)
- [ ] Application cards display
- [ ] Clicking navigates to detail

### Application Detail (/applications/[slug])
- [ ] Zone grid displays
- [ ] Threat indicators show
- [ ] Suggested products link

### Sources (/sources)
- [ ] Source list displays
- [ ] All sources have URLs
- [ ] Attribution text present

### 404 Page
- [ ] Navigate to /nonexistent
- [ ] Custom 404 page shows
- [ ] "Return to atlas" button works

### Accessibility
- [ ] Tab key navigates through controls
- [ ] Focus indicators visible (orange outline)
- [ ] Skip-to-content link appears on Tab
- [ ] ARIA labels read by screen reader

### Mobile (< 680px)
- [ ] Resize browser to 390px width
- [ ] WebGL scenes show fallback graphic
- [ ] Navigation collapses to hamburger
- [ ] All content stacks vertically
- [ ] Buttons remain tappable

### Performance
- [ ] No console errors
- [ ] No console warnings
- [ ] Page loads in < 3 seconds
- [ ] 3D scenes render smoothly
- [ ] Interactions feel responsive

---

## Common Issues & Fixes

### "command not found: pnpm"
```bash
corepack enable
corepack prepare pnpm@latest --activate
```

### "Next.js requires Node.js >=20.9.0"
```bash
node -v  # Check current version
# If < 20, run setup.sh or manually upgrade Node.js
```

### "Failed to connect to 127.0.0.1 port 3000"
```bash
# Kill any process on port 3000
lsof -i :3000
kill -9 <PID>

# Start fresh
pnpm run dev
```

### "Module not found" errors
```bash
rm -rf node_modules .next
pnpm install
pnpm run dev
```

### 3D scenes not rendering
- Check browser console for WebGL errors
- Visit https://get.webgl.org/ to verify WebGL support
- On mobile < 680px, WebGL is disabled (fallback shows)
- In reduced-motion mode, static fallback shows

### Build fails
```bash
# Clear build cache
rm -rf .next

# Run checks
pnpm run typecheck  # Check for type errors
pnpm run lint       # Check for lint errors

# Try build again
pnpm run build
```

### Tests fail
```bash
# Clear test cache
rm -rf node_modules/.vite

# Run tests
pnpm run test
```

---

## Full Validation

Run the complete validation suite:

```bash
pnpm run verify
```

This runs:
1. ESLint (code quality)
2. TypeScript (type safety)
3. Vitest (unit tests)
4. Next.js build (production build)
5. Playwright (E2E tests in Chromium + Firefox)

Expected output:
```
✓ ESLint passed
✓ TypeScript passed
✓ Unit tests passed (12/12)
✓ Build succeeded
✓ E2E tests passed (8/8 in Chromium)
✓ E2E tests passed (8/8 in Firefox)
```

**All checks must pass before deployment.**

---

## Deployment

### Vercel (Recommended)

1. Push to GitHub:
```bash
git add .
git commit -m "feat: complete application"
git push origin main
```

2. Connect to Vercel:
- Visit https://vercel.com
- Import repository
- Auto-deploy on push

### Self-Hosted

1. Build:
```bash
pnpm run build
```

2. Start production server:
```bash
pnpm run start
```

3. Configure reverse proxy (nginx/Apache)

### Static Export

1. Add to `next.config.ts`:
```typescript
export default {
  output: 'export'
}
```

2. Build:
```bash
pnpm run build
```

3. Serve `out/` directory from any static host

---

## Support

If you encounter issues:

1. **Run health check:**
```bash
bash health-check.sh
```

2. **Check logs:**
```bash
pnpm run dev 2>&1 | tee dev.log
```

3. **Verify environment:**
```bash
node -v        # Should be ≥20.9.0
pnpm --version # Should show version
ls -la        # Check files exist
```

4. **Clean reinstall:**
```bash
bash setup.sh
```

---

## Next Actions

**Right now:**
```bash
cd /path/to/vibe-coding-projects/harness-atlas
bash setup.sh
```

This will upgrade Node.js, install dependencies, and validate everything.

**After setup completes:**
```bash
pnpm run dev
```

Open http://localhost:3000 and explore the application.

**Before deploying:**
```bash
pnpm run verify
```

Ensure all checks pass.

---

**Questions?** Check the documentation:
- [README.md](../../README.md) - Complete project guide
- [UPGRADE_PATH.md](UPGRADE_PATH.md) - Node.js upgrade details
- [COMPLETION_STATUS.md](../release-notes/COMPLETION_STATUS.md) - Application status
- [DESIGN_PATCH_REPORT.md](../design/DESIGN_PATCH_REPORT.md) - Design decisions
