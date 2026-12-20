#!/bin/bash
set -e

echo "========================================"
echo "Harness Atlas - Health Check"
echo "========================================"
echo ""

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

print_pass() {
    echo -e "${GREEN}✓${NC} $1"
}

print_fail() {
    echo -e "${RED}✗${NC} $1"
}

print_warn() {
    echo -e "${YELLOW}⚠${NC} $1"
}

PASS_COUNT=0
FAIL_COUNT=0
WARN_COUNT=0

cd "$(dirname "$0")"

echo "1. Environment Checks"
echo "-----------------------------------"

# Node.js version
NODE_VERSION=$(node -v 2>/dev/null || echo "not found")
if [[ "$NODE_VERSION" == "not found" ]]; then
    print_fail "Node.js not installed"
    ((FAIL_COUNT++))
elif [[ "$NODE_VERSION" == v2[0-9].* ]] || [[ "$NODE_VERSION" == v[3-9][0-9].* ]]; then
    print_pass "Node.js $NODE_VERSION (compatible)"
    ((PASS_COUNT++))
else
    print_fail "Node.js $NODE_VERSION (need ≥20.9.0)"
    ((FAIL_COUNT++))
fi

# pnpm
if command -v pnpm &> /dev/null; then
    PNPM_VERSION=$(pnpm --version)
    print_pass "pnpm $PNPM_VERSION installed"
    ((PASS_COUNT++))
else
    print_fail "pnpm not installed"
    ((FAIL_COUNT++))
fi

# node_modules
if [ -d "node_modules" ]; then
    print_pass "Dependencies installed"
    ((PASS_COUNT++))
else
    print_fail "Dependencies not installed (run: pnpm install)"
    ((FAIL_COUNT++))
fi

echo ""
echo "2. File Structure Checks"
echo "-----------------------------------"

# Check critical files
CRITICAL_FILES=(
    "package.json"
    "next.config.ts"
    "app/layout.tsx"
    "app/page.tsx"
    "app/globals.css"
    "components/Header.tsx"
    "components/Footer.tsx"
    "data/catalog.ts"
    "lib/catalog.ts"
)

for file in "${CRITICAL_FILES[@]}"; do
    if [ -f "$file" ]; then
        print_pass "$file exists"
        ((PASS_COUNT++))
    else
        print_fail "$file missing"
        ((FAIL_COUNT++))
    fi
done

echo ""
echo "3. Route Checks"
echo "-----------------------------------"

ROUTES=(
    "app/solutions/page.tsx"
    "app/solutions/[slug]/page.tsx"
    "app/engineering/page.tsx"
    "app/compare/page.tsx"
    "app/consult/page.tsx"
    "app/applications/page.tsx"
    "app/applications/[slug]/page.tsx"
    "app/sources/page.tsx"
    "app/not-found.tsx"
)

for route in "${ROUTES[@]}"; do
    if [ -f "$route" ]; then
        print_pass "$route exists"
        ((PASS_COUNT++))
    else
        print_fail "$route missing"
        ((FAIL_COUNT++))
    fi
done

echo ""
echo "4. Component Checks"
echo "-----------------------------------"

COMPONENTS=(
    "components/CatalogExplorer.tsx"
    "components/ComparisonTool.tsx"
    "components/ConsultationForm.tsx"
    "components/EngineeringSelector.tsx"
    "components/ProductCard.tsx"
    "components/SceneFrame.tsx"
    "components/Reveal.tsx"
    "components/Disclaimer.tsx"
    "components/DownloadCatalogButton.tsx"
    "components/three/HarnessScene.tsx"
    "components/three/ProductScene.tsx"
)

for component in "${COMPONENTS[@]}"; do
    if [ -f "$component" ]; then
        print_pass "$component exists"
        ((PASS_COUNT++))
    else
        print_fail "$component missing"
        ((FAIL_COUNT++))
    fi
done

echo ""
echo "5. Code Quality Checks"
echo "-----------------------------------"

if [ $FAIL_COUNT -eq 0 ] && [ -d "node_modules" ]; then
    # ESLint
    if pnpm run lint &> /dev/null; then
        print_pass "ESLint validation passed"
        ((PASS_COUNT++))
    else
        print_fail "ESLint validation failed"
        ((FAIL_COUNT++))
    fi

    # TypeScript
    if pnpm run typecheck &> /dev/null; then
        print_pass "TypeScript validation passed"
        ((PASS_COUNT++))
    else
        print_fail "TypeScript validation failed"
        ((FAIL_COUNT++))
    fi
else
    print_warn "Skipping code quality checks (dependencies not ready)"
    ((WARN_COUNT+=2))
fi

echo ""
echo "6. Build Artifacts"
echo "-----------------------------------"

if [ -d ".next" ]; then
    print_pass ".next build directory exists"
    ((PASS_COUNT++))
else
    print_warn ".next not found (run: pnpm run build)"
    ((WARN_COUNT++))
fi

echo ""
echo "========================================"
echo "Health Check Summary"
echo "========================================"
echo ""
echo -e "${GREEN}Passed:${NC} $PASS_COUNT"
echo -e "${YELLOW}Warnings:${NC} $WARN_COUNT"
echo -e "${RED}Failed:${NC} $FAIL_COUNT"
echo ""

if [ $FAIL_COUNT -eq 0 ]; then
    echo -e "${GREEN}✓ All critical checks passed!${NC}"
    echo ""
    if [ $WARN_COUNT -gt 0 ]; then
        echo "Warnings detected. Suggested actions:"
        if [ ! -d ".next" ]; then
            echo "  - Run: pnpm run build"
        fi
    else
        echo "Application is ready to run:"
        echo "  pnpm run dev    # Start development server"
        echo "  pnpm run start  # Start production server"
    fi
    exit 0
else
    echo -e "${RED}✗ Critical issues found!${NC}"
    echo ""
    echo "Required actions:"
    if [[ "$NODE_VERSION" == "not found" ]] || [[ ! "$NODE_VERSION" == v2[0-9].* ]]; then
        echo "  - Upgrade Node.js to ≥20.9.0 (run: ./setup.sh)"
    fi
    if ! command -v pnpm &> /dev/null; then
        echo "  - Install pnpm (run: ./setup.sh)"
    fi
    if [ ! -d "node_modules" ]; then
        echo "  - Install dependencies (run: pnpm install)"
    fi
    echo ""
    echo "Or run automated setup:"
    echo "  ./setup.sh"
    exit 1
fi
