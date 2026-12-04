#!/bin/bash
# Production start — single server on port 3002.
# The frontend has already been built (frontend/dist/ exists inside the package).
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo "=== OJET Dashboard — Starting (production) ==="

# Install backend dependencies (production only, no devDependencies)
if [ ! -d "$PROJECT_DIR/backend/node_modules" ]; then
  echo "Installing backend dependencies..."
  (cd "$PROJECT_DIR/backend" && npm install --omit=dev --no-audit --no-fund)
fi

# Verify the built frontend is present
if [ ! -f "$PROJECT_DIR/frontend/dist/index.html" ]; then
  echo "ERROR: frontend/dist/index.html not found."
  echo "The distribution package should include a pre-built frontend."
  echo "If you are running from source, build first: cd frontend && npm install && npm run build"
  exit 1
fi

mkdir -p "$PROJECT_DIR/logs"

# If ORACLE_CLIENT_LIB_DIR is set in backend/.env, add it to LD_LIBRARY_PATH so the
# OS dynamic linker can resolve libnnz21.so and other Instant Client dependencies.
ORACLE_LIB_DIR=$(grep '^ORACLE_CLIENT_LIB_DIR=' "$PROJECT_DIR/backend/.env" 2>/dev/null | cut -d= -f2-)
if [ -n "$ORACLE_LIB_DIR" ]; then
  export LD_LIBRARY_PATH="$ORACLE_LIB_DIR:${LD_LIBRARY_PATH:-}"
  echo "Oracle Instant Client: LD_LIBRARY_PATH set to $ORACLE_LIB_DIR"
fi

# Start the backend in production mode (serves frontend static files too)
echo "Starting server on port ${PORT:-3002}..."
(cd "$PROJECT_DIR/backend" && NODE_ENV=production FLEET_MODE=true node server.js \
  > "$PROJECT_DIR/logs/backend.log" 2>&1) &
echo $! > "$PROJECT_DIR/logs/backend.pid"

sleep 2

# Confirm it started
if kill -0 "$(cat "$PROJECT_DIR/logs/backend.pid")" 2>/dev/null; then
  echo ""
  echo "=== OJET Dashboard is running ==="
  echo "  Open: http://localhost:${PORT:-3002}"
  echo ""
  echo "Log:  $PROJECT_DIR/logs/backend.log"
  echo "Stop: $SCRIPT_DIR/stop.sh"
else
  echo "ERROR: Server failed to start. Check logs/backend.log for details."
  exit 1
fi
