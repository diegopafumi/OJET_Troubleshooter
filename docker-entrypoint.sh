#!/bin/sh
# If a customer-provided Oracle Instant Client is mounted, make its libraries resolvable.
set -e
if [ -n "$ORACLE_CLIENT_LIB_DIR" ]; then
  if [ ! -d "$ORACLE_CLIENT_LIB_DIR" ]; then
    echo "[ERROR] ORACLE_CLIENT_LIB_DIR=$ORACLE_CLIENT_LIB_DIR does not exist inside the container."
    echo "        Mount your Instant Client directory there (see README: Running in Docker)."
    exit 1
  fi
  export LD_LIBRARY_PATH="$ORACLE_CLIENT_LIB_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
cd /app/backend
exec "$@"
