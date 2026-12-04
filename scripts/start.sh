#!/bin/bash
set -e

FLEET_MODE=true

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo "=== OJET Dashboard — Starting ==="

# Install dependencies if needed
if [ ! -d "$PROJECT_DIR/backend/node_modules" ]; then
  echo "Installing backend dependencies..."
  (cd "$PROJECT_DIR/backend" && npm install)
fi

if [ ! -d "$PROJECT_DIR/frontend/node_modules" ]; then
  echo "Installing frontend dependencies..."
  (cd "$PROJECT_DIR/frontend" && npm install)
fi

mkdir -p "$PROJECT_DIR/logs"

# If ORACLE_CLIENT_LIB_DIR is set in backend/.env, add it to LD_LIBRARY_PATH
ORACLE_LIB_DIR=$(grep '^ORACLE_CLIENT_LIB_DIR=' "$PROJECT_DIR/backend/.env" 2>/dev/null | cut -d= -f2-)
if [ -n "$ORACLE_LIB_DIR" ]; then
  export LD_LIBRARY_PATH="$ORACLE_LIB_DIR:${LD_LIBRARY_PATH:-}"
  echo "Oracle Instant Client: LD_LIBRARY_PATH set to $ORACLE_LIB_DIR"
fi

# Start backend with FLEET_MODE enabled
echo "Starting backend (port 3002)..."
(cd "$PROJECT_DIR/backend" && FLEET_MODE=true npm start > "$PROJECT_DIR/logs/backend.log" 2>&1) &
echo $! > "$PROJECT_DIR/logs/backend.pid"

sleep 2

# Start frontend
echo "Starting frontend (port 3003)..."
(cd "$PROJECT_DIR/frontend" && npm run dev > "$PROJECT_DIR/logs/frontend.log" 2>&1) &
echo $! > "$PROJECT_DIR/logs/frontend.pid"

sleep 2

echo ""
echo "=== OJET Dashboard is running ==="
echo "  Frontend: http://localhost:3003"
echo "  Backend:  http://localhost:3002/api/health"
echo ""
echo "Logs: $PROJECT_DIR/logs/"
echo "Stop with: $SCRIPT_DIR/stop.sh"
