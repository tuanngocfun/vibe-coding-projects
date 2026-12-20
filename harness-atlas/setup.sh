#!/bin/bash
set -e  # Exit on any error

echo "=================================================="
echo "Harness Atlas - Automated Node.js Upgrade & Setup"
echo "=================================================="
echo ""

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${GREEN}✓${NC} $1"
}

print_error() {
    echo -e "${RED}✗${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}⚠${NC} $1"
}

echo "Step 1: Checking current Node.js version..."
CURRENT_NODE_VERSION=$(node -v 2>/dev/null || echo "not found")
echo "Current Node.js: $CURRENT_NODE_VERSION"

if [[ "$CURRENT_NODE_VERSION" == v2[2-9].* ]] || [[ "$CURRENT_NODE_VERSION" == v[3-9][0-9].* ]]; then
    print_status "Node.js version is already compatible (≥22.0.0)"
    SKIP_NODE_INSTALL=true
else
    print_warning "Node.js upgrade required (need ≥20.9.0)"
    SKIP_NODE_INSTALL=false
fi

echo ""
echo "Step 2: Detecting package manager..."
if command -v nvm &> /dev/null; then
    print_status "nvm detected"
    USE_NVM=true
else
    print_warning "nvm not found"
    USE_NVM=false
fi

echo ""
if [ "$SKIP_NODE_INSTALL" = false ]; then
    echo "Step 3: Installing Node.js 22 LTS..."

    if [ "$USE_NVM" = true ]; then
        echo "Using nvm to install Node.js 22..."
        nvm install 22
        nvm use 22
        nvm alias default 22
        print_status "Node.js 22 installed via nvm"
    else
        print_error "nvm not available. Please install Node.js manually:"
        echo ""
        echo "Option 1 - Install nvm first:"
        echo "  curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash"
        echo "  source ~/.bashrc"
        echo "  nvm install 22"
        echo ""
        echo "Option 2 - Use apt (Ubuntu/Debian with sudo):"
        echo "  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -"
        echo "  sudo apt-get install -y nodejs"
        echo ""
        echo "Then run this script again."
        exit 1
    fi
else
    print_status "Skipping Node.js installation"
fi

echo ""
echo "Step 4: Verifying Node.js version..."
NEW_NODE_VERSION=$(node -v)
echo "Node.js version: $NEW_NODE_VERSION"

MAJOR_VERSION=$(echo $NEW_NODE_VERSION | sed 's/v\([0-9]*\)\..*/\1/')
if [ "$MAJOR_VERSION" -lt 20 ]; then
    print_error "Node.js version is still too old (need ≥20.9.0)"
    exit 1
fi
print_status "Node.js version compatible"

echo ""
echo "Step 5: Installing pnpm..."
if ! command -v corepack &> /dev/null; then
    print_warning "corepack not available, trying npm install"
    npm install -g pnpm 2>/dev/null || {
        print_error "Failed to install pnpm globally"
        echo "Trying local installation..."
        npm install pnpm
        alias pnpm="npx pnpm"
    }
else
    corepack enable
    corepack prepare pnpm@latest --activate
fi

# Verify pnpm
if command -v pnpm &> /dev/null; then
    PNPM_VERSION=$(pnpm --version)
    print_status "pnpm installed (version $PNPM_VERSION)"
else
    print_error "pnpm installation failed"
    exit 1
fi

echo ""
echo "Step 6: Cleaning old dependencies..."
cd "$(dirname "$0")"
rm -rf node_modules package-lock.json pnpm-lock.yaml .next
print_status "Cleaned old files"

echo ""
echo "Step 7: Installing dependencies..."
pnpm install || {
    print_error "Dependency installation failed"
    exit 1
}
print_status "Dependencies installed"

echo ""
echo "Step 8: Running validation checks..."

echo "  → Running ESLint..."
pnpm run lint || {
    print_error "ESLint failed"
    exit 1
}
print_status "ESLint passed"

echo "  → Running TypeScript check..."
pnpm run typecheck || {
    print_error "TypeScript check failed"
    exit 1
}
print_status "TypeScript passed"

echo "  → Running unit tests..."
pnpm run test || {
    print_error "Unit tests failed"
    exit 1
}
print_status "Unit tests passed"

echo "  → Running production build..."
pnpm run build || {
    print_error "Build failed"
    exit 1
}
print_status "Build succeeded"

echo ""
echo "=================================================="
echo -e "${GREEN}✓ Setup Complete! All checks passed.${NC}"
echo "=================================================="
echo ""
echo "Next steps:"
echo "  1. Start dev server:  pnpm run dev"
echo "  2. Open browser:      http://localhost:3000"
echo "  3. Run E2E tests:     pnpm run test:e2e"
echo ""
echo "Useful commands:"
echo "  pnpm run dev          # Development server"
echo "  pnpm run build        # Production build"
echo "  pnpm run start        # Production server"
echo "  pnpm run verify       # All checks + E2E tests"
echo ""
