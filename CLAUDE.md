# OJET Dashboard — Project Context

## What this is
Real-time monitoring dashboard for Striim OJET applications backed by Oracle XStreams. Visualizes the full data-flow pipeline, highlights failures at each stage, and supports two topologies: **Primary-only** and **Primary + Downstream capture**.

Stack: Node.js + Express backend (port 3002), React 18 + Vite frontend (port 3003).

## Start / Stop
```bash
./scripts/start.sh   # starts both servers in background
./scripts/stop.sh    # stops both
```
Logs: `logs/backend.log`, `logs/frontend.log`

## Architecture
```
backend/server.js        ← Express API, all Oracle queries and Striim API calls
frontend/src/App.jsx     ← state, polling, topology mode
frontend/src/components/
  ConnectionPanel.jsx    ← DB + Striim config form, topology toggle
  PipelineDiagram.jsx    ← pipeline visual with health nodes
  StageCard.jsx          ← expandable metric card per stage; getCellClass() thresholds
  AlertFeed.jsx          ← active alerts across all stages
```

## Pipeline stages
| Key | DB | Notes |
|---|---|---|
| `archive-logs` | Primary | Dictionary builds, log rate, sequence gaps, log availability vs capture SCN |
| `redo-shipping` | Downstream | Registered archive log status, holes |
| `capture` | Primary or Downstream | Includes REQUIRED_CHECKPOINT_SCN; also queries dba_apply_parameters |
| `streams-pool` | Primary or Downstream | Pool stats + SGA/memory parameters from v$parameter |
| `transactions` | Primary or Downstream | Large XStream txns (>1000 msgs), long-running open txns (>2h) |
| `outbound` | Primary or Downstream | Outbound server state, lag, IN_TRANSIT queue |
| `striim` | Striim REST API | status, mon, memory, opentransactions, exceptions; spill-to-disk detection |

In **downstream** topology, all compute stages (capture through outbound) run against the Downstream DB connection.

## Key patterns in server.js
- `getOrCreatePool(config)` — connection pool management (oracledb)
- `runQuery(dbConfig, sql)` — execute and return rows as plain objects
- `stageResult(stage, health, summary, metrics, alerts, sql)` — uniform stage response shape
- `resolveCdb(dbConfig)` — routes CDB-mode connections to CDB$ROOT service
- Striim auth: POST `/security/authenticate` → token → POST `/api/v2/tungsten` with `STRIIM-TOKEN` header
- `detectSpills(obj)` — recursive scan of Striim memory output for spill fields

## Health thresholds
- Lag: >1800s = red, >300s = yellow
- Streams pool: >95% or <50MB free = red, >85% = yellow
- Capture memory: >90% = red, >70% = yellow
- Transactions: >250k msgs = red, >50k = yellow; long-running >2h = yellow
- Striim: CRASHED/DISABLED/STOPPED = red; spill-to-disk = red; exceptions = yellow

## CDB mode
When `cdbMode: true`, Oracle queries that require `dba_*` / `v$*` views run against the CDB$ROOT service (`cdbSid` field). The frontend ConnectionPanel exposes a CDB toggle.

## Ports
Backend: 3002 | Frontend: 3003  
(No conflict with OJET_Troubleshooter which uses 3001/3000)
