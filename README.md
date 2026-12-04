# OJET Pipeline Dashboard — v2.2.0

Real-time monitoring dashboard for Striim OJET replication pipelines. Visualizes the full data-flow from Oracle archive logs through the OJET outbound server to the Striim consumer, highlights failures at each stage, and supports both **Primary** and **Primary + Downstream** capture topologies.

---

## Prerequisites

| Requirement | Minimum version | Notes |
|---|---|---|
| Node.js | **14.17** (18 LTS or 20 LTS recommended) | The Ubuntu/Debian system package (`apt install nodejs`) ships Node.js 10, which is too old. Install via [NodeSource](https://github.com/nodesource/distributions): `curl -fsSL https://deb.nodesource.com/setup_20.x \| sudo -E bash - && sudo apt-get install -y nodejs` |
| npm | 7+ | Bundled with Node.js 14+ |
| Oracle Instant Client | 19c+ | Required by `oracledb` v6 Thick mode |

---

## Resource Usage

When installed from the release package, a single Node.js process handles both the API and the pre-built frontend static files.

| Metric | Value |
|---|---|
| RAM | ~60 MB |
| CPU (idle / between polls) | < 1% |
| CPU (during a pipeline refresh) | Brief spike (1–2 s) while Oracle queries and Striim API calls run |
| Processes | 1 (`node server.js`) |

The dashboard is completely idle between poll intervals (default: configurable in the UI). It has negligible impact on the host system.

---

## Stack

| Layer | Technology |
|---|---|
| Backend | Node.js + Express (port 3002) |
| Frontend | React 18 + Vite (port 3003) |
| Oracle client | `oracledb` v6 (Thick mode — requires Oracle Instant Client) |

---

## Get the code

From GitHub (source checkout):

```bash
git clone https://github.com/diegopafumi/OJET_Troubleshooter.git ojet-dashboard
cd ojet-dashboard
./scripts/start.sh        # first run installs the npm dependencies, then starts backend + frontend
# open http://localhost:3003
```

Or download the ready-to-run package (frontend already built, no Vite needed) from the repository's **Releases** page:

```bash
unzip ojet-dashboard-2.2.0.zip -d ojet-dashboard
cd ojet-dashboard
./scripts/preflight.sh    # verifies OS / Node.js compatibility
./scripts/start.sh
# open http://localhost:3002
```

Docker is also supported — see [Running in Docker](#running-in-docker).

---

## Quick Start

```bash
./scripts/start.sh    # starts backend + frontend in background
./scripts/stop.sh     # stops both
./scripts/restart.sh  # stop + start
```

> **Important:** run these scripts from a terminal session (not by double-clicking in a file manager). The scripts rely on `node` and `npm` being available on your PATH, which is only set up when you open a proper terminal window.

Logs: `logs/backend.log` · `logs/frontend.log`

### Disabling DB Inventory (Fleet) mode

The dashboard always starts with DB Inventory mode enabled. To disable it and run in single-connection monitoring mode only, edit the startup line in `scripts/start.sh` (development) or `scripts/start-prod.sh` (production package) and remove `FLEET_MODE=true`, then restart.

---

## Pipeline Stages

| Stage | Source DB | What it monitors |
|---|---|---|
| `archive-logs` | Primary | Dictionary builds, log generation rate (24 h), sequence gaps, log availability vs capture SCN |
| `redo-shipping` | Downstream | Registered archive log status, shipping holes |
| `capture` | Primary / Downstream | XStream capture process state, lag, `REQUIRED_CHECKPOINT_SCN`, apply parameters |
| `streams-pool` | Primary / Downstream | Streams pool utilization, SGA and memory parameters, spilled transactions, SYSAUX autoextend status |
| `transactions` | Primary / Downstream | Large transactions (> 1 000 LCRs), long-running open transactions (> 2 h) |
| `outbound` | Primary / Downstream | Outbound server state, apply lag, `IN_TRANSIT` queue depth |
| `striim` | Striim REST API | App status, memory usage, open transactions, exceptions, spill-to-disk detection |

In **downstream** topology all compute stages (capture → outbound) run against the Downstream DB connection.

---

## Features

### DB Inventory Tab
Multi-connection health overview. Each connection shows a card with:
- Overall health color (green / yellow / red) derived from all checks combined
- **Capture** — XStream capture state and lag
- **Streams Pool** — pool usage % and free MB
- **Outbound (Apply)** — apply server state and any apply errors
- **Striim** — app status, exceptions, source lag

Fleet health checks run in parallel across all connections and auto-refresh every 60 seconds.

### Monitoring Tab
- Live pipeline diagram with per-stage health nodes (green / yellow / red)
- Expandable stage cards with full metric tables and per-card SQL viewer
- Auto-refresh: **1 min / 5 min / 10 min / 30 min / 1 hour / Manual**
- Alert feed and alert history with sparklines for lag and pool utilization
- CDB / Multitenant mode: routes `dba_*` / `v$*` queries to `CDB$ROOT` service automatically
- Oracle 11g compatibility mode (auto-detected on Test Connection)
- Connection config persisted to `backend/config.json` (passwords encrypted at rest)

### Validation Tab
Pre-flight check panel that verifies readiness before starting OJET replication:

**Oracle Primary checks**
- Database in ARCHIVELOG mode
- Supplemental logging MIN and PK enabled
- LogMiner dictionary builds available (count and last build timestamp)
- Streams pool size and `MAX_SGA_SIZE` vs `STREAMS_POOL_SIZE` ratio
- XStream privilege grants (`DBA_XSTREAM_AUTH`)
- Oracle version vs `compatible` parameter
- Apply errors (`DBA_APPLY_ERROR`)
- Max instantiation SCN from prepared tables
- Important parameters: `enable_goldengate_replication`, `log_archive_dest_*`, `undo_retention`, `streams_pool_size`, `sga_target`
- Long-running open transactions — yellow only when the oldest open transaction (`gv$transaction`) has been open for more than 1 hour; recent ones show green with their count and start time
- `FORCE LOGGING` mode (CDB root or PDB) — yellow when off, because `NOLOGGING` operations are not captured
- XStream administrator user exists (`DBA_XSTREAM_ADMINISTRATOR`)
- `AQ_TM_PROCESSES` not explicitly set to 0 (red when it disables the queue monitor)
- No overlapping XStream rules in `DBA_XSTREAM_RULES` (yellow, lists the overlapping rule pairs)
- Oracle patch level (`DBA_REGISTRY_SQLPATCH`)

The XStream administrator, `AQ_TM_PROCESSES` and overlapping-rules checks run on the database that hosts the capture: the Primary, or the Downstream database when the downstream topology is active. `FORCE LOGGING` always runs on the Primary (the redo source).

**Oracle Downstream checks** (when downstream topology is active)
- Oracle version vs `compatible` parameter
- Redo log shipping active
- Propagation receiver connected
- Important downstream parameters
- Oracle patch level

**Table readiness** (enter tables in the input field)
- Supplemental logging per table (`DBA_LOG_GROUPS`)
- `DBA_CAPTURE_PREPARED_TABLES` instantiation status

**Action buttons**
- **Run Dictionary Build** — executes `DBMS_LOGMNR_D.BUILD` directly from the UI
- **Run Instantiation** — executes `DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION` for each listed table and reports the resulting `STARTED_SCN`
- **Read-only user mode** — checkbox in Connection Panel greys out both action buttons when the connected user lacks `EXECUTE` on `DBMS_LOGMNR_D` / `DBMS_CAPTURE_ADM`

### Collect Stats Tab
Generates a comprehensive support bundle (`.txt` file) with all diagnostic data collected in a single pass. Download directly from the UI and share with the Striim support team.

**Oracle XStream Health Check script** — a second card on this tab detects the primary database version and offers Oracle's own XStream health check script for that release (`scripts/Oracle_xstream_11g_hc.sql`, `12c`, or `19c` for 19c and later). The dashboard does not run it: download it, copy it to the Oracle server and run `sqlplus /nolog @<file>` as the Oracle software owner (the script connects as SYSDBA itself). It produces an HTML report that Oracle Support asks for in XStream cases.

**Report header**
- Generated timestamp, Primary DB and Downstream DB connection info
- **Mining mode** — auto-detected from `DBA_CAPTURE` + `DBA_CAPTURE_PARAMETERS`:
  - `Real-time (Local)` — Primary-only OJET capture
  - `Real-time (Downstream SRL)` — Downstream capture with real-time mining on Standby Redo Logs
  - `Archived Log Mode` — Downstream capture mining from archived logs
- Striim URL, app, source, and target component names

**Oracle sections (same queries as the Monitoring tab)**
- Archive Logs (Primary) — dictionary builds, generation rate
- **Daily Log Switches — last 7 days (Primary)** — per-day log switch counts from `v$log_history`
- Redo Shipping (Downstream only)
- Capture Process
- Streams Pool + SYSAUX datafile autoextend status
- Transactions
- Outbound Server
- Capture Prepared Tables (`DBA_CAPTURE_PREPARED_TABLES`, last 20 days)
- **Oracle Version + Patch History** — `v$version` and `DBA_REGISTRY_SQLPATCH` (falls back to `DBA_REGISTRY_HISTORY` on 11g), reported for both Primary and Downstream
- **Alert Log entries — last 48 h** — OJET-relevant entries from `v$diag_alert_ext` filtered to WARNING and above (skipped on Oracle 11g). Covers: ORA-01291, ORA-01292, ORA-04036, ORA-04031, large txn, `long running txn detected` (with XID), missing Multi Version Data Dictionary (MVDD, `knll…` messages), multi-version, archive/sequence gaps, streams pool, spill, instantiation events

**Striim sections**
- `mon <app>` / `describe <app>`
- `mon <source>` / `show <source> status` / `show <source> status details`
- `show <source> memory` / `show <source> memory details`
- `show <source> opentransactions`
- `mon <target>` / `describe <target>` (when Target Component is configured)

### Alert.log Tab
Dedicated tab that queries `v$diag_alert_ext` on demand for the last 48 h. Filters to OJET-relevant entries only (archive gaps, large and long-running transactions, MVDD / multi-version issues, Streams Pool, instantiation errors). Two extra columns classify the new messages: `CATEGORY` (`LONG_TXN` or `MVDD`) and `XID` (the transaction id of a long-running transaction). Results displayed in a wide fixed-layout table with `MESSAGE_TEXT` filling the full available width.

### Reference Tab
- Inline guide for Archive Log Cleanup with environment-specific commands and thresholds
- Common OJET errors with diagnosis steps
- Health threshold reference table
- **README.md** — full rendered Markdown view of this file (lazy-loaded, collapsible)

### Sizing Calculator Tab
Interactive calculator that derives recommended OJET memory parameters from workload inputs:
- Peak LCR count per transaction
- Average row size (bytes)
- DML mix (INSERT / UPDATE / DELETE / mixed)
- Longest transaction duration (hours)

Outputs: `STREAMS_POOL_SIZE` (Oracle), `TransactionBufferSpilloverCount`, `MAX_SGA_SIZE`, `TransactionAgeSpilloverLimit` (Striim TQL parameters).

### Trx Analyzer Tab
Automated sizing analysis from WAEvent metadata captured in an Oracle table (populated by a Striim `OracleReader → FileWriter` application):

- **7 parallel queries** against a configurable `OWNER.TABLE`:
  1. Top 10 transactions by LCR count
  2. Top 15 tables by total LCRs with peak per transaction
  3. DML type breakdown (INSERT / UPDATE / DELETE / BEGIN / COMMIT)
  4. Duration of the top 3 transactions
  5. Average and maximum `SQLRedoLength` (byte proxy for LCR size)
  6. Transaction size distribution histogram
  7. Dataset summary (total rows, transactions, DMLs, distinct tables)

- **Automatic sizing derivation** — DML type auto-detected (> 70 % threshold), outputs `STREAMS_POOL_SIZE`, `TransactionBufferSpilloverCount`, `MAX_SGA_SIZE`, `TransactionAgeSpilloverLimit` with ready-to-use Oracle `ALTER SYSTEM` and Striim TQL snippets
- **Row size gap risk warning** — flags datasets where `max / avg ≥ 10` or `maxBytes ≥ 5 000`
- **→ Apply to Sizing Calculator** button — pre-fills the Sizing tab for manual fine-tuning

---

## Topology Modes

| Mode | Description |
|---|---|
| **Primary Only** | All stages query the single Primary DB |
| **Primary + Downstream** | Archive-log stage on Primary; all XStream compute stages on Downstream DB |

Downstream mode and CDB mode are disabled automatically when Oracle 11g is detected.

---

## Authentication

| System | Method |
|---|---|
| Oracle | Standard TCP or TCPS/SSL with Oracle Wallet |
| Striim | Username / password or API Token (Striim Cloud) |

### Oracle SSL / TCPS (Oracle Wallet)

Enable **Use SSL / TCPS** in the Connection Panel to connect through an encrypted channel. Two additional fields appear:

- **SSL Server Cert DN** — the server certificate distinguished name (e.g. `CN=192.168.1.100`)
- **Wallet Location** — absolute path to the Oracle wallet directory **on the machine running the dashboard** (e.g. `/opt/oracle/instantclient_21_6/network/wallet/my_wallet`)

Port auto-switches to **2484** when SSL is enabled. For RAC environments, enter multiple hosts comma-separated in the Host field (e.g. `172.22.0.51,172.22.0.52,172.22.0.53`); `load_balance=on&failover=on` are added automatically.

### Browser HTTPS Access

By default the dashboard is served over plain HTTP on port **3002**. To enable HTTPS (browser ↔ dashboard), edit `backend/.env`:

**Switch to HTTPS only**
```bash
SSL_MODE=https
SSL_CERT_FILE=/home/striim/certs/dashboard.crt
SSL_KEY_FILE=/home/striim/certs/dashboard.key
# HTTPS_PORT=3443   # optional — 3443 is the default
```
Access the dashboard at `https://<host>:3443`

**Run both HTTP and HTTPS simultaneously**
```bash
SSL_MODE=both
SSL_CERT_FILE=/home/striim/certs/dashboard.crt
SSL_KEY_FILE=/home/striim/certs/dashboard.key
```
HTTP on `http://<host>:3002` and HTTPS on `https://<host>:3443`

**Switch back to HTTP only**
```bash
SSL_MODE=http
```

After any change, restart the dashboard:
```bash
./scripts/stop.sh && ./scripts/start.sh
```

#### Generating a self-signed certificate

Run this once on the dashboard server (requires OpenSSL):
```bash
mkdir -p /home/striim/certs
openssl req -x509 -newkey rsa:4096 -keyout /home/striim/certs/dashboard.key \
  -out /home/striim/certs/dashboard.crt -sha256 -days 3650 -nodes \
  -subj "/CN=$(hostname -I | awk '{print $1}')"
```
> The browser will show a "Not Secure" warning for self-signed certificates. Click **Advanced → Proceed** to continue. For production environments, a CA-signed certificate eliminates the warning but requires a registered domain name.

> **Note:** Certificate files should live **outside** the install directory (e.g. `/home/striim/certs/`). When you upgrade, keep your `backend/.env`, `backend/config.json` and `backend/.key` and copy them into the new install, so your SSL settings and saved connections are not lost.

---

## Datadog Metrics (DogStatsD)

Optional and **off by default**. When enabled, the backend polls every saved connection on a timer — no browser needs to be open — and sends gauges to a Datadog Agent (or any StatsD-compatible listener) over UDP.

**Enable** in `backend/.env`, then restart:

```bash
STATSD_ENABLED=true
STATSD_HOST=127.0.0.1      # Datadog Agent host
STATSD_PORT=8125           # DogStatsD port
STATSD_PREFIX=ojet.
STATSD_INTERVAL_SEC=60     # minimum 15
```

The Datadog Agent must have DogStatsD enabled (default on 8125/UDP) and be reachable from the dashboard host. Every metric is tagged `connection:<name>` and `topology:<primary|downstream>`.

| Metric | Extra tag | Meaning |
|---|---|---|
| `ojet.health.overall` | — | 0 = green, 1 = yellow, 2 = red (2 also when a poll fails) |
| `ojet.health.oracle` | — | Same scale, Oracle stages only (excludes the Striim REST check) — use this for DBA paging |
| `ojet.stage.health` | `stage` | Same scale, per pipeline stage |
| `ojet.alerts.count` | — | Number of active dashboard alerts |
| `ojet.capture.checkpoint_gap_scn` | `capture` | CAPTURED_SCN − REQUIRED_CHECKPOINT_SCN |
| `ojet.capture.applied_diff_scn` | `capture` | CAPTURED_SCN − APPLIED_SCN |
| `ojet.capture.lag_seconds` / `memory_pct` / `enabled` | `capture` | Capture lag, memory, 1 if ENABLED |
| `ojet.logminer.memory_pct` | `session` | LogMiner session memory |
| `ojet.streams_pool.used_pct` / `free_mb` | `inst` | Streams Pool usage |
| `ojet.spill.txn_count` | — | Transactions spilled to disk |
| `ojet.sysaux.used_pct` | — | SYSAUX tablespace usage |
| `ojet.transactions.large_count` / `long_running_count` | — | Large / long-running open transactions |
| `ojet.outbound.lag_seconds` / `in_transit` | `server` | Outbound server lag and queue depth |
| `ojet.apply_reader.util_pct` | `apply` | Apply reader SGA utilization |
| `ojet.outbound.apply_errors` | — | Rows in DBA_APPLY_ERROR |
| `ojet.archive.sequence_gaps` | — | Archive log sequence gaps |
| `ojet.redo_shipping.holes` / `largest_hole` | — | Downstream redo holes and largest gap |
| `ojet.striim.source_lag_seconds` | — | Striim source read lag |

Suggested Datadog monitors: `ojet.health.oracle >= 2`, `ojet.capture.checkpoint_gap_scn` above your threshold, `ojet.streams_pool.used_pct > 90`, `ojet.spill.txn_count > 0`, `ojet.redo_shipping.holes > 0`, `ojet.apply_reader.util_pct > 90`.

Note: the poller queries each saved connection once per interval, in addition to any open browser sessions.

---

## Running in Docker

Optional. The regular install (`./scripts/start.sh`) is unchanged. The image contains **no Oracle client** — by default `oracledb` runs in Thin mode. If your databases need Thick mode, mount **your own** Oracle Instant Client.

```bash
docker compose up -d --build        # then open http://localhost:3002
```

- **Prerequisite:** `frontend/dist` must exist. The release zip already includes it; from a source checkout run `cd frontend && npm install && npm run build` first.
- **Saved data:** connections (`config.json`) and the encryption key (`.key`) live in the `ojet-data` volume (`/data`). Do not delete the volume, or saved connections and credentials are lost.
- **Settings:** copy `.env.docker.example` to `.env.docker` (same variables as `backend/.env`). Inside a container, `STATSD_HOST` must point at the Datadog Agent (for example `host.docker.internal`), not `127.0.0.1`.
- **Thick mode (optional):** uncomment the Instant Client volume in `docker-compose.yml` and set `ORACLE_CLIENT_LIB_DIR=/opt/oracle/instantclient` in `.env.docker`. The client must be the Linux build matching the container CPU (x86-64 or arm64).
- **HTTPS:** mount your certificates, set `SSL_MODE`, `SSL_CERT_FILE`, `SSL_KEY_FILE`, and publish port 3443.
- **DB Inventory (Fleet):** enabled by default in the container; set `FLEET_MODE=false` to disable.
- The container runs as a non-root user and exposes a health check on `/api/health`.

---

## Configuration

All connection fields are entered in the sidebar Connection Panel and saved automatically to `backend/config.json`. Passwords are **never** persisted to disk in plain text — they are encrypted with AES-256-GCM using a machine-specific key stored in `backend/.key`. On page load the saved config is restored; passwords must be re-entered each session.

### CDB Mode
Enable **CDB / Multitenant mode** when connecting to a CDB. Supply both the CDB Root service (`CDB$ROOT`) and the PDB service/SID. Queries that require `dba_*` / `v$*` views are routed to `CDB$ROOT`; PDB-level queries use the PDB service.

### Read-only User Mode
Check **Read-only user** in the Connection Panel when the Oracle user has no `EXECUTE` privilege on `DBMS_LOGMNR_D` or `DBMS_CAPTURE_ADM`. Both action buttons in the Validation tab are disabled.

A minimal privilege grant script is included at `scripts/Create_OJET_READER_user.sql`.

### Oracle TCPS wallet notes
- **Thin mode (default)** reads a PEM wallet: `ewallet.pem` must exist in the wallet location. Use it when the client only needs to trust the database server certificate.
- **Thick mode** (set `ORACLE_CLIENT_LIB_DIR` in `backend/.env`) reads `cwallet.sso` (auto-login) or `ewallet.p12`. It does not read PEM or Java keystores. `ORA-28759: failure to open file` means the Oracle client could not open the wallet: check the file type and that the OS user running the dashboard can read the folder and file.
- Java truststores used by Striim are not readable by either mode: export the CA certificate to `ewallet.pem`.

### Striim over HTTPS with a self-signed certificate
If the Striim REST API uses a self-signed or private-CA certificate, the Striim stage shows `self-signed certificate`. Start the dashboard with your CA trusted:

```bash
export NODE_EXTRA_CA_CERTS=/path/to/striim-ca.pem
./scripts/start.sh
```

---

## Health Thresholds

| Metric | Yellow | Red |
|---|---|---|
| Capture / Outbound lag | > 300 s | > 1 800 s |
| Streams pool usage | > 90 % | > 95 % or < 50 MB free |
| Capture memory | > 70 % | > 90 % |
| Transaction size | > 50 000 LCRs | > 250 000 LCRs |
| Long-running open txn (Transactions stage) | > 2 h | — |
| Long-running open txn (Validation check) | > 1 h | — |
| Striim app state | exceptions | CRASHED / DISABLED / STOPPED |
| Striim spill-to-disk | — | any spill field detected |
| Apply errors | any error | — |
| Striim source lag | > 300 s | > 1 800 s |

---

## Project Layout

```
backend/
  server.js          ← Express API: all Oracle queries and Striim REST calls
  metrics.js         ← optional Datadog (DogStatsD) emitter, loaded only when STATSD_ENABLED=true
  config.json        ← persisted connection config, passwords encrypted (auto-generated)
  .key               ← encryption key for config.json (auto-generated)
  .env               ← server settings: ports, SSL, Oracle client path, Datadog
  package.json

frontend/
  src/
    App.jsx                          ← state, polling, topology, tab routing
    components/
      ConnectionPanel.jsx            ← sidebar: DB + Striim config, topology toggle, SSL/TCPS, read-only mode
      ConnectionManager.jsx          ← sidebar: connection list with health dots, add/delete with confirmation
      PipelineDiagram.jsx            ← SVG pipeline visual with health nodes
      StageCard.jsx                  ← expandable metric card per stage
      AlertFeed.jsx                  ← active alerts across all stages
      AlertHistory.jsx               ← historical alert log with timestamps
      ValidationPanel.jsx            ← pre-flight checks + action buttons
      FleetView.jsx                  ← DB Inventory tab: fleet health card grid
      ReferencePage.jsx              ← Archive Log Cleanup guide + README viewer
      SizingCalculator.jsx           ← interactive OJET memory sizing calculator
      TrxAnalyzer.jsx                ← WAEvent-based automatic sizing analyzer
      CollectStats.jsx               ← support bundle generator
      OracleAlerts.jsx               ← Alert.log tab: on-demand v$diag_alert_ext query
    index.css
  package.json

Dockerfile, docker-compose.yml, docker-entrypoint.sh, .env.docker.example, .dockerignore
                     ← optional container support (see Running in Docker)

scripts/
  start.sh / stop.sh / restart.sh
  Create_OJET_READER_user.sql       ← minimal Oracle privilege grant script
```

---

## Ports

| Service | Default Port | Notes |
|---|---|---|
| Backend API / Dashboard (HTTP) | 3002 | Controlled by `PORT` in `backend/.env` |
| Backend API / Dashboard (HTTPS) | 3443 | Controlled by `HTTPS_PORT` in `backend/.env` |
| Frontend (Vite dev only) | 3003 | Development mode only — not present in production package |

---

## Changelog

### v2.2.0
- **Validation: new checks** (ported from the XStream Support Framework) — `FORCE LOGGING`, XStream administrator user (`DBA_XSTREAM_ADMINISTRATOR`), `AQ_TM_PROCESSES` explicitly set to 0, and overlapping XStream rules. The last three run on the capture host (Downstream in a downstream topology).
- **Validation: open transactions check reworked** — renamed to "Long-running open transactions". It used to turn yellow for any open transaction; it now warns only when the oldest one has been open for more than 1 hour, and shows the count and start time otherwise.
- **Alert log: long-running transactions and MVDD** — `long running txn detected` (with the XID) and the `knll…` MVDD messages are now matched, tagged in new `CATEGORY` / `XID` columns, and included in the Alert.log tab and the Collect Stats support bundle. The alert-log filter is now defined once and shared by the Alert.log tab, the support bundle and the (currently unused) alert-log stage.
- **Fix** — the alert-log stage summary said "24h" while the query covers 48 h.

### v2.1.1
- **Fix: TCPS wallet path** — the wallet location and server certificate DN were percent-encoded in the connection string (`/opt/...` became `%2Fopt%2F...`), so Thin mode failed with `NJS-512 ... ENOENT ... '%2Fopt%2F...'`. Values are now quoted, which works in Thin and Thick mode.
- **Oracle XStream Health Check script** — new card in the Collect Stats tab: detects the primary database version and offers Oracle's XStream health check script for that release (11g, 12c or 19c+), shipped in `scripts/`. Includes 11g support, which the endpoint lacked.
- **Docs** — Oracle TCPS wallet notes (Thin vs Thick) and the `NODE_EXTRA_CA_CERTS` tip for a Striim self-signed certificate.
- **Packaging** — the release zip now includes `scripts/Create_OJET_READER_user.sql`, which the README already referenced.

### v2.1.0
- **Datadog metrics (DogStatsD)** — optional server-side poller that sends ~25 `ojet.*` gauges for every saved connection to a Datadog Agent, even with no browser open. Off by default; enable with `STATSD_ENABLED=true` in `backend/.env`. Includes `ojet.health.oracle` (Oracle stages only, excludes the Striim REST check) for DBA paging. See [Datadog Metrics](#datadog-metrics-dogstatsd).
- **Docker support** — new `Dockerfile`, `docker-compose.yml` and `.env.docker.example`. The image bundles no Oracle client: Thin mode by default, or mount your own Instant Client for Thick mode. Saved connections and the encryption key live on a `/data` volume (new `DATA_DIR` setting). See [Running in Docker](#running-in-docker).
- **Fix: connection pool leak** — concurrent queries against the same database each created their own pool, leaking connections (90 pools for 6 databases in testing). Callers now share one pool per database.
- **Header version** — the sidebar now shows the real release version, read at build time instead of being hardcoded.
- The regular `./scripts/start.sh` install is unchanged.

### v1.9.3
- **Fleet note in README** — documents how to disable DB Inventory (Fleet) mode via `FLEET_MODE` in the start scripts.
- **Reference tab** — clarified wording in the "add new table(s)" steps.
- **Dev start script** — `scripts/start.sh` now sets `FLEET_MODE=true`, matching `start-prod.sh`.
- Package versions aligned to the release version.

### v1.9.2
- **Browser HTTPS support** — the dashboard can now be served over HTTPS. Configure `SSL_MODE`, `SSL_CERT_FILE`, and `SSL_KEY_FILE` in `backend/.env`. Supported modes: `http` (default), `https`, or `both` (HTTP and HTTPS simultaneously on separate ports). HTTPS defaults to port 3443. See [Browser HTTPS Access](#browser-https-access) for full instructions including self-signed certificate generation.

### v1.9.1
- **DB Inventory tab** — fleet health cards now include three additional checks: Streams Pool % (yellow > 90%, red > 95% or < 50 MB free), Apply errors (any error raises yellow on Outbound), and Striim source lag (yellow > 300 s, red > 1 800 s). 
- **DB Inventory:** manage and monitor up to 32 OJET connections simultaneously. A new DB Inventory tab shows a health card grid — one card per connection — with live Oracle capture status, Striim app status, health colors (green/yellow/red), and topology details. Cards auto-refresh every 60 seconds.
- **SSL / TCPS Oracle Wallet support** — all Oracle connections now support encrypted TCPS connections. Enable via the "Use SSL / TCPS" toggle in the Connection Panel; supply the SSL Server Cert DN and the wallet path (on the dashboard server). RAC multi-host supported via comma-separated hosts; port auto-defaults to 2484.
- **Delete connection confirmation** — clicking ✕ on a connection now shows a modal dialog before removing it.
- **SYSAUX autoextend info** — the Streams Pool stage card shows SYSAUX datafile autoextend status (`dba_data_files`); same data included in Collect Stats.
- **Streams Pool yellow threshold raised** — from > 85 % to > 90 % in Monitoring, DB Inventory, and the Reference threshold table.
- **README.md in Reference tab** — Reference tab now includes a collapsible README.md section rendered with full Markdown formatting (headings, tables, code blocks, inline styles).
- **Connection Manager:** the sidebar now lists all named connections with colored health indicators. Click a connection to switch to its detail view; use **+ Add** to create a new connection; the **✕** button removes it. Each connection stores its own Primary DB, Downstream DB, Striim config, topology, and poll interval.
- **Persistent multi-connection config:** connection settings (including encrypted passwords) are stored in a versioned `backend/config.json` (v2 schema). Old single-connection configs are automatically migrated on first load.
- **Backward compatible:** upgrading from v1.8.0 automatically wraps the existing single connection in the new multi-connection array — no manual reconfiguration needed.

### v1.8.0
- **Encrypted password storage:** passwords are now persisted in `backend/config.json` using AES-256-GCM encryption. A machine-specific key is generated on first run and stored in `backend/.key`. The connection form auto-populates saved passwords on page load — no need to re-enter credentials after a restart.
- **SYSAUX tablespace check in Sizing Calculator:** once sizing inputs are filled, the calculator queries the Primary DB for current SYSAUX allocated/used/free space and compares against the 16 GB minimum required for XStream. If below threshold, the exact `ALTER TABLESPACE SYSAUX ADD DATAFILE` command is shown.
- **Prerequisites section in README:** documents the Node.js ≥ 14.17 requirement (Ubuntu/Debian system package ships 10.x which is incompatible) with the NodeSource install command.
- **Resource usage section in README:** documents production memory (~60 MB RAM, <1% CPU idle, single process).

### v1.7.5
- **Removed Propagation stage:** XStream operates in Combined Capture Apply (CCA) mode by default — there is no network message propagation. The Propagation card, backend stage function, `/api/stage/propagation` endpoint, health checks, and all frontend references have been removed.

### v1.7.4
- **Collect Stats — `mon` output as tables:** all Striim `mon` commands now render as ASCII tables instead of raw JSON. `mon;` produces three tables (Striim Applications, Striim Cluster Nodes incl. **version**, ElasticSearch); `mon <app>` shows an application summary plus a component table; `mon <component>` and `mon -v` render as Field/Value tables. Verified against the tungsten REST shapes on Striim 5.4.0.2; the noisy nested `output` field is dropped.
- **Collect Stats — cluster & version section:** the report ends with a `STRIIM — CLUSTER & VERSION` block from a global `mon;`, capturing the Striim version and cluster nodes.
- **Trx Analyzer & Sizing — "Clean Up Screen" button:** each tab has a button (next to Re-run on Trx Analyzer; below the inputs on Sizing) that clears the current results/inputs.
- **Clear Session also clears Trx Analyzer & Sizing:** the sidebar *Clear Session* now resets those two tabs' data along with everything else.

### v1.7.3
- **Fix — remote/shared access (Network Error):** *Trx Analyzer* and *Collect Stats* now call the backend through a same-origin relative path instead of a hardcoded `http://localhost:3002`. Previously, any user opening a remote/shared dashboard hit **Network Error** on these two tabs unless they happened to be running a backend on their own machine's port 3002. All tabs now behave the same and work through the Vite proxy / serving host.
- **Collect Stats — multiple targets:** the *Target Component* field accepts several components separated by `;` (with or without surrounding spaces). The report runs one `mon` command per target (e.g. `DB_WRITER;FILE_WRITER` → `mon <ns>.DB_WRITER;` + `mon <ns>.FILE_WRITER;`).
- **Fix — Trx Analyzer bars not filling:** the `--accent` CSS variable was never defined, so the *Transaction Size Distribution* bars (and other accent-colored elements across Trx Analyzer, Sizing, Collect Stats and Reference) rendered transparent. Defined `--accent` and gave the bars a filled gradient with a visible minimum for small buckets.
- **Fix — Trx Analyzer size labels showing `?`:** the histogram query used a non-ASCII em-dash that Oracle returned as `?` (e.g. `1,000 ? 9,999`). Replaced with a plain hyphen → `1,000 - 9,999`.

### v1.7.2
- **Collect Stats reliability** — the support bundle no longer hangs indefinitely:
  - Every Oracle query now runs under a per-query round-trip timeout (`QUERY_CALL_TIMEOUT_MS`, default 60 s), so a slow view (e.g. `v$diag_alert_ext` on a busy database) can no longer stall the whole bundle. A query that exceeds the cap is recorded under `COLLECTION ERRORS` and the bundle is still written.
  - Client-side request timeout (5 min) with a clear message instead of an endless "Collecting data…" spinner.
- **Reference tab** — added `ORA-26696: no OJetServer data dictionary for object` to *Common Errors in OJET*, with identification query and full instantiation procedure.

### v1.7.1
- **Collect Stats tab** — one-click support bundle generator producing a downloadable `.txt` file
- **Auto-refresh intervals** updated to 1 min / 5 min / 10 min / 30 min / 1 hour / Manual only
- Alert log entries moved from Monitoring to Collect Stats only (eliminates `v$diag_alert_ext` overhead on every poll cycle)

### v1.6.1
- **Trx Analyzer tab** — automated OJET sizing analysis from WAEvent metadata (`OJET_TRX_ANALYZER` table)
- Transaction size distribution histogram, top-tables view with sizing concern badges
- Row size gap risk detection with worst-case memory estimate and `SendBeforeImage` explanation
- Apply to Sizing Calculator — one-click preset injection with confirmation banner
- State persistence across tab switches (always-mounted pattern)
- Executed queries + additional diagnostic queries displayed in collapsible sections
- **Read-only user mode** — checkbox disables BUILD and Instantiation buttons for users without `EXECUTE` on `DBMS_LOGMNR_D` / `DBMS_CAPTURE_ADM`

### v1.5.2
- Striim Cloud API token authentication mode
- 9 additional stage metrics across capture, streams-pool, and outbound
- Preflight check improvements

### v1.5.1 / v1.5.0
- Preflight validation tab with per-table readiness checks
- Run Dictionary Build and Run Instantiation action buttons
- Oracle 11g auto-detection and compatibility mode

### v1.3.3
- Preflight check improvements, Oracle 11g groundwork, Apply Reader threshold fix

### v1.3.2
- Sizing Calculator tab
- 9 new stage metrics
- Striim Cloud token authentication

### v1.3.0
- Archive Log Cleanup Guide (Reference tab)
- Full Phase 2b metrics

### v1.0
- Initial release: live pipeline diagram, stage cards, alert feed, alert history, CDB mode, auto-refresh
