#!/bin/bash
# preflight.sh — Pre-installation compatibility check for OJET Dashboard
# Run this before ./scripts/start.sh on any new host.
# Checks: OS glibc version, Node.js, npm, network ports.

set -euo pipefail

PASS=0; WARN=0; FAIL=0
REQUIRED_NODE_MAJOR=18
REQUIRED_NPM_MAJOR=9
REQUIRED_GLIBC="2.17"

# ── colour helpers ────────────────────────────────────────────────────────────
RED='\033[0;31m'; YELLOW='\033[0;33m'; GREEN='\033[0;32m'
BOLD='\033[1m'; RESET='\033[0m'
ok()   { echo -e "  ${GREEN}✓${RESET} $*"; PASS=$((PASS+1)); }
warn() { echo -e "  ${YELLOW}⚠${RESET} $*"; WARN=$((WARN+1)); }
fail() { echo -e "  ${RED}✗${RESET} $*"; FAIL=$((FAIL+1)); }

echo ""
echo -e "${BOLD}=== OJET Dashboard — Pre-flight Check ===${RESET}"
echo ""

# ── 1. OS / glibc ─────────────────────────────────────────────────────────────
echo -e "${BOLD}[1] Operating System & glibc${RESET}"

# Detect OS
if [ -f /etc/oracle-release ]; then
  OS_NAME=$(cat /etc/oracle-release)
elif [ -f /etc/redhat-release ]; then
  OS_NAME=$(cat /etc/redhat-release)
elif [ -f /etc/os-release ]; then
  OS_NAME=$(. /etc/os-release && echo "$PRETTY_NAME")
else
  OS_NAME="Unknown"
fi
echo "  OS: $OS_NAME"

# Check glibc version
GLIBC_VER=$(ldd --version 2>/dev/null | head -1 | grep -oE '[0-9]+\.[0-9]+$' || echo "unknown")
if [ "$GLIBC_VER" = "unknown" ]; then
  warn "Could not determine glibc version. Node.js 18+ requires glibc >= ${REQUIRED_GLIBC}."
else
  echo "  glibc: $GLIBC_VER"
  # Compare versions: split into major.minor
  GLIBC_MAJOR=$(echo "$GLIBC_VER" | cut -d. -f1)
  GLIBC_MINOR=$(echo "$GLIBC_VER" | cut -d. -f2)
  REQ_MAJOR=$(echo "$REQUIRED_GLIBC" | cut -d. -f1)
  REQ_MINOR=$(echo "$REQUIRED_GLIBC" | cut -d. -f2)

  if [ "$GLIBC_MAJOR" -gt "$REQ_MAJOR" ] || \
     ([ "$GLIBC_MAJOR" -eq "$REQ_MAJOR" ] && [ "$GLIBC_MINOR" -ge "$REQ_MINOR" ]); then
    ok "glibc $GLIBC_VER >= ${REQUIRED_GLIBC} — compatible"
  else
    fail "glibc $GLIBC_VER < ${REQUIRED_GLIBC} — Node.js 18 binaries WILL NOT RUN on this OS."
    echo ""
    echo -e "  ${RED}${BOLD}CRITICAL: This OS is not compatible with the OJET Dashboard.${RESET}"
    echo ""
    echo "  Node.js 18+ requires glibc >= 2.17. This system has glibc $GLIBC_VER."
    echo "  Oracle Linux 6 / CentOS 6 ship with glibc 2.12 (EOL since 2020)."
    echo ""
    echo "  Options:"
    echo "    A) Install the dashboard on Oracle Linux 7/8 or RHEL 7+ (glibc 2.17+)."
    echo "       The dashboard only needs TCP access to Oracle port 1521 — it does"
    echo "       not have to run on the database server itself."
    echo ""
    echo "    B) Upgrade this host to Oracle Linux 7 or 8."
    echo "       Oracle provides in-place upgrade paths: https://docs.oracle.com/en/operating-systems/"
    echo ""
    echo -e "  ${BOLD}Pre-flight aborted.${RESET} Resolve the glibc issue before continuing."
    echo ""
    exit 1
  fi
fi
echo ""

# ── 2. Node.js ────────────────────────────────────────────────────────────────
echo -e "${BOLD}[2] Node.js${RESET}"
if command -v node &>/dev/null; then
  NODE_VER=$(node --version 2>/dev/null | tr -d 'v')
  NODE_MAJOR=$(echo "$NODE_VER" | cut -d. -f1)
  echo "  node: v$NODE_VER"
  if [ "$NODE_MAJOR" -ge "$REQUIRED_NODE_MAJOR" ]; then
    ok "Node.js v$NODE_VER >= v${REQUIRED_NODE_MAJOR} — OK"
  else
    fail "Node.js v$NODE_VER is too old. Required: v${REQUIRED_NODE_MAJOR} or later."
    echo ""
    echo "  Install Node.js 18 LTS via NVM:"
    echo "    curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash"
    echo "    source ~/.bashrc"
    echo "    nvm install 18 && nvm use 18"
    echo ""
  fi
else
  fail "Node.js not found. Required: v${REQUIRED_NODE_MAJOR} or later."
  echo ""
  echo "  Install Node.js 18 LTS via NVM:"
  echo "    curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash"
  echo "    source ~/.bashrc"
  echo "    nvm install 18 && nvm use 18"
  echo ""
fi
echo ""

# ── 3. npm ────────────────────────────────────────────────────────────────────
echo -e "${BOLD}[3] npm${RESET}"
if command -v npm &>/dev/null; then
  NPM_VER=$(npm --version 2>/dev/null)
  NPM_MAJOR=$(echo "$NPM_VER" | cut -d. -f1)
  echo "  npm: v$NPM_VER"
  if [ "$NPM_MAJOR" -ge "$REQUIRED_NPM_MAJOR" ]; then
    ok "npm v$NPM_VER >= v${REQUIRED_NPM_MAJOR} — OK"
  else
    warn "npm v$NPM_VER is older than recommended (v${REQUIRED_NPM_MAJOR}+). Consider: npm install -g npm@latest"
  fi
else
  fail "npm not found. It should be bundled with Node.js — re-install Node.js."
fi
echo ""

# ── 4. curl (used for Striim API calls) ───────────────────────────────────────
echo -e "${BOLD}[4] curl${RESET}"
if command -v curl &>/dev/null; then
  CURL_VER=$(curl --version 2>/dev/null | head -1 | awk '{print $2}')
  ok "curl $CURL_VER found"
else
  warn "curl not found. Not required to run the dashboard, but useful for connectivity tests."
fi
echo ""

# ── 5. Ports ──────────────────────────────────────────────────────────────────
echo -e "${BOLD}[5] Port availability${RESET}"
for PORT in 3002 3003; do
  if command -v ss &>/dev/null; then
    IN_USE=$(ss -tlnp 2>/dev/null | grep ":${PORT} " || true)
  elif command -v netstat &>/dev/null; then
    IN_USE=$(netstat -tlnp 2>/dev/null | grep ":${PORT} " || true)
  else
    IN_USE=""
  fi

  if [ -n "$IN_USE" ]; then
    warn "Port $PORT is already in use — $(echo "$IN_USE" | awk '{print $NF}' | head -1)"
    echo "       To use a different port, set PORT=<n> in backend/.env"
  else
    ok "Port $PORT is available"
  fi
done
echo ""

# ── 6. Oracle Instant Client (optional — needed for 11g / NJS-138) ────────────
echo -e "${BOLD}[6] Oracle Instant Client${RESET} (optional — required for Oracle 11g or NJS-138)"
ENV_FILE="$(dirname "$0")/../backend/.env"
OIC_DIR=""
if [ -f "$ENV_FILE" ]; then
  OIC_DIR=$(grep '^ORACLE_CLIENT_LIB_DIR=' "$ENV_FILE" 2>/dev/null | cut -d= -f2- || true)
fi

if [ -n "$OIC_DIR" ]; then
  if [ -d "$OIC_DIR" ]; then
    ok "ORACLE_CLIENT_LIB_DIR set and directory exists: $OIC_DIR"
    if ls "$OIC_DIR"/libclntsh.so* &>/dev/null; then
      ok "libclntsh.so found — Thick mode will be enabled"
    else
      warn "ORACLE_CLIENT_LIB_DIR set but libclntsh.so not found in $OIC_DIR"
    fi
  else
    fail "ORACLE_CLIENT_LIB_DIR is set but directory not found: $OIC_DIR"
  fi
else
  ok "No ORACLE_CLIENT_LIB_DIR set — Thin mode (pure Node.js, no client required). Oracle 12.1+ only."
  echo "     If you see NJS-138 at runtime, set ORACLE_CLIENT_LIB_DIR in backend/.env"
fi
echo ""

# ── Summary ──────────────────────────────────────────────────────────────────
echo -e "${BOLD}=== Summary ===${RESET}"
echo -e "  ${GREEN}✓ Passed:${RESET}  $PASS"
[ $WARN -gt 0 ] && echo -e "  ${YELLOW}⚠ Warnings:${RESET} $WARN"
[ $FAIL -gt 0 ] && echo -e "  ${RED}✗ Failed:${RESET}  $FAIL"
echo ""

if [ $FAIL -gt 0 ]; then
  echo -e "${RED}${BOLD}Pre-flight FAILED.${RESET} Resolve the issues above before running ./scripts/start.sh"
  echo ""
  exit 1
elif [ $WARN -gt 0 ]; then
  echo -e "${YELLOW}Pre-flight passed with warnings.${RESET} Review the warnings above — the dashboard may start but some functionality could be affected."
  echo ""
  exit 0
else
  echo -e "${GREEN}${BOLD}All checks passed.${RESET} Ready to start: ${BOLD}./scripts/start.sh${RESET}"
  echo ""
  exit 0
fi
