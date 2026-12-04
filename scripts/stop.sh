#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo "=== OJET Dashboard — Stopping ==="

# Kill by PID file (current session)
for svc in backend frontend; do
  PID_FILE="$PROJECT_DIR/logs/$svc.pid"
  if [ -f "$PID_FILE" ]; then
    PID=$(cat "$PID_FILE")
    if kill -0 "$PID" 2>/dev/null; then
      echo "Stopping $svc (PID $PID)..."
      kill "$PID"
    fi
    rm -f "$PID_FILE"
  fi
done

# Kill any lingering processes by path (catches zombie sessions from previous starts)
pkill -f "$PROJECT_DIR/frontend/node_modules/.bin/vite" 2>/dev/null && echo "Killed stale Vite process(es)"
pkill -f "$PROJECT_DIR/backend/server.js"               2>/dev/null && echo "Killed stale backend process(es)"

# Also free ports 3002 and 3003 by force if anything is still listening
for PORT in 3002 3003; do
  PIDS=$(lsof -ti :"$PORT" 2>/dev/null)
  if [ -n "$PIDS" ]; then
    echo "Force-killing process(es) on port $PORT: $PIDS"
    echo "$PIDS" | xargs kill -9 2>/dev/null
  fi
done

echo "Done."
