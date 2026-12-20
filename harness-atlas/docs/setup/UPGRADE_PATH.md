# Node.js Upgrade Path & Bug Fixes

## Critical Issue: Node.js Version

**Current:** Node.js 18.19.1  
**Required:** Node.js ≥20.9.0 for Next.js 16.2.7  
**Recommended:** Node.js 22 LTS

### Why This Matters

- Dev server fails to start (connection refused errors)
- Build command exits immediately
- Test suite cannot run (missing `styleText` export)
- pnpm requires Node.js ≥22.13

## Upgrade Options

### Option 1: Using nvm (Recommended)

```bash
# Install nvm if not present
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc

# Install and use Node 22 LTS
nvm install 22
nvm use 22
nvm alias default 22

# Verify
node -v  # Should show v22.x.x
```

### Option 2: Using apt (Ubuntu/Debian)

```bash
# Add NodeSource repository
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -

# Install Node.js
sudo apt-get install -y nodejs

# Verify
node -v  # Should show v22.x.x
```

### Option 3: Using n (Node version manager)

```bash
# Install n globally
sudo npm install -g n

# Install Node 22 LTS
sudo n lts

# Verify
node -v  # Should show v22.x.x
```

## After Node Upgrade

### 1. Install pnpm

```bash
# Using corepack (built into Node 22)
corepack enable
corepack prepare pnpm@latest --activate

# Or using npm
npm install -g pnpm

# Verify
pnpm --version
```

### 2. Clean install dependencies

```bash
cd /path/to/vibe-coding-projects/harness-atlas

# Remove old node_modules and lock files
rm -rf node_modules package-lock.json

# Install with pnpm
pnpm install
```

### 3. Verify everything works

```bash
# Run all checks
pnpm run lint           # ESLint
pnpm run typecheck      # TypeScript
pnpm run test           # Vitest unit tests
pnpm run build          # Production build

# Start dev server
pnpm run dev
# Then open http://localhost:3000
```

## Expected Results After Upgrade

- ✅ Dev server starts on port 3000
- ✅ Hot reload works
- ✅ All tests pass
- ✅ Production build completes
- ✅ No connection errors

## Rollback Plan

If issues arise:

```bash
# Switch back to Node 18 (using nvm)
nvm use 18
nvm alias default 18

# Reinstall dependencies
rm -rf node_modules
npm install
```

Then file an issue with the specific error message.
