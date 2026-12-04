#!/bin/bash
# package.sh — Build and package the OJET Dashboard for customer distribution.
#
# What this script does:
#   1. Installs all npm dependencies (frontend + backend)
#   2. Runs `vite build` to produce an optimised, minified frontend bundle
#   3. Assembles a clean distribution folder with no dev dependencies or secrets
#   4. Creates a zip file ready to send to the customer
#
# Usage:
#   ./scripts/package.sh [version]
#
# Output:
#   ojet-dashboard-<version>.zip  (in the project root)
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
VERSION="${1:-1.0.0}"
DIST_NAME="ojet-dashboard-${VERSION}"
DIST_DIR="$PROJECT_DIR/$DIST_NAME"
ZIP_OUT="$PROJECT_DIR/${DIST_NAME}.zip"

echo "=== OJET Dashboard — Packaging v${VERSION} ==="
echo ""

# ── Step 1: Install frontend deps and build ────────────────────────────────────
echo "[1/4] Building frontend..."
(cd "$PROJECT_DIR/frontend" && npm install && npm run build)
echo "      Frontend build complete → frontend/dist/"
echo ""

# ── Step 2: Install backend prod deps (validates package.json) ────────────────
echo "[2/4] Verifying backend dependencies..."
(cd "$PROJECT_DIR/backend" && npm install --omit=dev)
echo "      Backend deps OK"
echo ""

# ── Step 3: Assemble distribution folder ──────────────────────────────────────
echo "[3/4] Assembling distribution package..."

rm -rf "$DIST_DIR"
mkdir -p "$DIST_DIR/backend"
mkdir -p "$DIST_DIR/frontend/dist"
mkdir -p "$DIST_DIR/scripts"
mkdir -p "$DIST_DIR/logs"

# Backend: source + package files only (no node_modules — customer runs npm install)
cp "$PROJECT_DIR/backend/server.js"      "$DIST_DIR/backend/"
cp "$PROJECT_DIR/backend/metrics.js"     "$DIST_DIR/backend/"
cp "$PROJECT_DIR/backend/package.json"   "$DIST_DIR/backend/"
# Generate a clean lockfile if one doesn't exist yet
[ ! -f "$PROJECT_DIR/backend/package-lock.json" ] && \
  (cd "$PROJECT_DIR/backend" && npm install --package-lock-only --no-audit --no-fund --silent)
cp "$PROJECT_DIR/backend/package-lock.json" "$DIST_DIR/backend/"

# Frontend: only the built dist (no source code, no node_modules)
cp -r "$PROJECT_DIR/frontend/dist/." "$DIST_DIR/frontend/dist/"

# Scripts (production start + stop + pre-flight check)
cp "$PROJECT_DIR/scripts/start-prod.sh"  "$DIST_DIR/scripts/start.sh"
cp "$PROJECT_DIR/scripts/stop.sh"        "$DIST_DIR/scripts/stop.sh"
cp "$PROJECT_DIR/scripts/preflight.sh"   "$DIST_DIR/scripts/preflight.sh"
cp "$PROJECT_DIR"/scripts/Oracle_xstream_*_hc.sql "$DIST_DIR/scripts/"
cp "$PROJECT_DIR/scripts/Create_OJET_READER_user.sql" "$DIST_DIR/scripts/"
chmod +x "$DIST_DIR/scripts/start.sh"
chmod +x "$DIST_DIR/scripts/stop.sh"
chmod +x "$DIST_DIR/scripts/preflight.sh"

# Container support (optional — Docker / Kubernetes)
cp "$PROJECT_DIR/Dockerfile"             "$DIST_DIR/"
cp "$PROJECT_DIR/docker-compose.yml"     "$DIST_DIR/"
cp "$PROJECT_DIR/docker-entrypoint.sh"   "$DIST_DIR/"
cp "$PROJECT_DIR/.env.docker.example"    "$DIST_DIR/"
cp "$PROJECT_DIR/.dockerignore"          "$DIST_DIR/"
chmod +x "$DIST_DIR/docker-entrypoint.sh"

# Documentation
cp "$PROJECT_DIR/README.md" "$DIST_DIR/"

# Touch logs dir (placeholder so the directory is included in zip)
touch "$DIST_DIR/logs/.gitkeep"

echo "      Distribution folder ready: $DIST_NAME/"
echo ""

# ── Step 4: Create zip ─────────────────────────────────────────────────────────
# Zip from inside the dist folder so contents land at the root when unzipped
# with -d <target>: unzip ojet-dashboard-X.Y.Z.zip -d ojet-dashboard
echo "[4/4] Creating zip..."
rm -f "$ZIP_OUT"
cd "$DIST_DIR"
zip -r "$ZIP_OUT" . \
  --exclude "*.DS_Store" \
  --exclude ".env" \
  --exclude "config.json" \
  --exclude "logs/*.log" \
  --exclude "logs/*.pid" \
  --quiet
cd "$PROJECT_DIR"

echo "      Created: ${DIST_NAME}.zip"
echo ""

# Clean up staging dir
rm -rf "$DIST_DIR"

echo "=== Package ready ==="
echo ""
echo "  File:  ${ZIP_OUT}"
echo "  Size:  $(du -sh "$ZIP_OUT" | cut -f1)"
echo ""
echo "Customer installation:"
echo "  unzip ${DIST_NAME}.zip"
echo "  cd ${DIST_NAME}"
echo "  ./scripts/preflight.sh   # verify OS/Node.js compatibility first"
echo "  ./scripts/start.sh"
echo "  # Open http://localhost:3002"
