#!/bin/bash
cd "$(dirname "$0")" || exit 1
# Run this to complete the setup

echo "Completing installation..."

# Approve build scripts
pnpm approve-builds --all

echo ""
echo "Running validation checks..."

# Lint
echo "→ ESLint..."
pnpm run lint

# TypeScript
echo "→ TypeScript..."
pnpm run typecheck

# Tests
echo "→ Unit tests..."
pnpm run test

# Build
echo "→ Production build..."
pnpm run build

echo ""
echo "=================================================="
echo "✓ Setup Complete!"
echo "=================================================="
echo ""
echo "Start development server:"
echo "  pnpm run dev"
echo ""
echo "Then open: http://localhost:3000"
