import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import oracledb from 'oracledb';
import axios from 'axios';
import http from 'http';
import https from 'https';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { randomBytes, createCipheriv, createDecipheriv } from 'crypto';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);

// ─── Oracle Thick mode (optional) ────────────────────────────────────────────
// Required when the environment returns NJS-138 (Thin mode not supported).
// Set ORACLE_CLIENT_LIB_DIR in backend/.env to the Oracle Instant Client path.
// Example: ORACLE_CLIENT_LIB_DIR=/opt/oracle/instantclient_21_13
if (process.env.ORACLE_CLIENT_LIB_DIR) {
  try {
    oracledb.initOracleClient({ libDir: process.env.ORACLE_CLIENT_LIB_DIR });
    console.log('[INFO] Oracle Thick mode enabled:', process.env.ORACLE_CLIENT_LIB_DIR);
  } catch (err) {
    console.error('[ERROR] initOracleClient failed:', err.message);
    console.error('[ERROR] Verify ORACLE_CLIENT_LIB_DIR path and that libclntsh.so is present.');
    process.exit(1);
  }
}

const app = express();
const PORT = process.env.PORT || 3002;
const isDev = process.env.NODE_ENV !== 'production';

app.use(cors());
app.use(express.json());

const log = {
  info:  (...args) => console.log('[INFO]', ...args),
  error: (...args) => console.error('[ERROR]', ...args),
  debug: (...args) => { if (isDev) console.log('[DEBUG]', ...args); }
};

// ─── Connection pool management (same pattern as OJET_Troubleshooter) ────────

// Per-query round-trip ceiling (ms). Prevents any single Oracle query from
// hanging the request indefinitely (e.g. slow V$DIAG_ALERT_EXT scans in Collect Stats).
const QUERY_CALL_TIMEOUT_MS = Number(process.env.QUERY_CALL_TIMEOUT_MS) || 60000;

const connectionPools = new Map();

function getPoolKey(config) {
  const ssl = config.ssl ? `|tcps|${config.sslDn || ''}|${config.walletLocation || ''}` : '';
  return `${config.host}:${config.port}/${config.sid}/${config.username}/${config.password}${ssl}`;
}

function buildConnectString(c) {
  if (!c.ssl) return `${c.host}:${c.port}/${c.sid}`;

  // TCPS / Oracle Wallet — Easy Connect Plus format
  // Multiple hosts (RAC) are comma-separated in the host field
  const hosts   = c.host.split(',').map(h => h.trim()).filter(Boolean);
  const hostStr = hosts.join(',');
  // Values are double-quoted, NOT percent-encoded: Thin mode does not decode %2F / %3D, so an
  // encoded wallet path is opened literally and fails with ENOENT. Quoted values work in Thin and Thick.
  const q = (v) => `"${String(v).trim().replace(/"/g, '')}"`;
  const params = [];
  if (hosts.length > 1) params.push('load_balance=on', 'failover=on');
  if (c.sslDn)          params.push(`ssl_server_cert_dn=${q(c.sslDn)}`);
  if (c.walletLocation) params.push(`wallet_location=${q(c.walletLocation)}`);
  return `tcps://${hostStr}:${c.port}/${c.sid}?${params.join('&')}`;
}

async function getOrCreatePool(config) {
  const c = {
    host:           (config.host           || '').trim(),
    port:           (config.port           || '').trim(),
    sid:            (config.sid            || '').trim(),
    username:       (config.username       || '').trim(),
    password:       (config.password       || ''),
    ssl:            !!(config.ssl),
    sslDn:          (config.sslDn          || '').trim(),
    walletLocation: (config.walletLocation || '').trim(),
  };
  const key = getPoolKey(c);
  // Cache the in-flight promise so concurrent callers share one pool instead of each creating their own.
  if (connectionPools.has(key)) return connectionPools.get(key);

  const connectString = buildConnectString(c);
  const poolPromise = oracledb.createPool({
    user: c.username,
    password: c.password,
    connectString,
    poolMin: 0,
    poolMax: 5,
    poolIncrement: 1
  }).then(pool => {
    log.info(`Pool created for ${connectString.replace(/password=[^&]*/i, 'password=***')}`);
    return pool;
  }).catch(err => {
    connectionPools.delete(key);
    throw err;
  });
  connectionPools.set(key, poolPromise);
  return poolPromise;
}

function isValidOracleIdentifier(name) {
  return /^[A-Z_$#][A-Z0-9_$#]*$/i.test(name);
}

// ─── Helper: run a query and return rows as plain objects ─────────────────────

async function runQuery(dbConfig, sql, binds = [], callTimeout = QUERY_CALL_TIMEOUT_MS) {
  const pool = await getOrCreatePool(dbConfig);
  let conn;
  try {
    conn = await pool.getConnection();
    // Bound every round-trip so a slow/blocked query (e.g. V$DIAG_ALERT_EXT full scan)
    // can never hang forever — it throws ORA-03136/NJS-023, which callers catch.
    if (callTimeout > 0) conn.callTimeout = callTimeout;
    const result = await conn.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT });
    return result.rows || [];
  } finally {
    if (conn) await conn.close().catch(() => {});
  }
}

// ─── Health evaluation helpers ───────────────────────────────────────────────

function stageResult(stage, health, summary, metrics, alerts, sql = '') {
  return { stage, health, summary, metrics, alerts, sql };
}

// ─── 11g compatibility: wraps a query with ROWNUM when legacyMode is set ─────
function rowLimit(sql, n, legacy) {
  return legacy
    ? `SELECT * FROM (${sql}) WHERE ROWNUM <= ${n}`
    : `${sql} FETCH FIRST ${n} ROWS ONLY`;
}

// ─── Stage query functions ────────────────────────────────────────────────────

async function stageArchiveLogs(dbConfig) {
  const stage = 'archive-logs';
  const alerts = [];
  let health = 'green';
  const legacy = !!(dbConfig.legacyMode);

  const sqlDict = rowLimit(`SELECT name, sequence# as SEQUENCE_NUM, status,
       TO_CHAR(first_change#) as FIRST_CHANGE, TO_CHAR(next_change#) as NEXT_CHANGE,
       dictionary_begin as DICT_BEGIN, dictionary_end as DICT_END,
       TO_CHAR(completion_time,'YYYY-MM-DD HH24:MI') as COMPLETED
FROM v$archived_log
WHERE standby_dest='NO' AND completion_time > sysdate-2
  AND (dictionary_begin='YES' OR dictionary_end='YES')
ORDER BY sequence# DESC`, 10, legacy);

  const sqlRate = `WITH hours AS (
    SELECT TO_CHAR(SYSDATE - (LEVEL-1)/24,'YYYY-MM-DD HH24') || ':00' AS HOUR
    FROM DUAL CONNECT BY LEVEL <= 24
  )
  SELECT h.HOUR,
         COUNT(al.completion_time)                                              AS LOG_COUNT,
         NVL(TO_CHAR(ROUND(MAX(al.next_change#) - MIN(al.first_change#))),'0') AS SCN_RANGE
  FROM hours h
  LEFT JOIN v$archived_log al
         ON  TO_CHAR(al.completion_time,'YYYY-MM-DD HH24') || ':00' = h.HOUR
         AND al.standby_dest = 'NO'
  GROUP BY h.HOUR
  ORDER BY h.HOUR DESC`;

  const sqlGap = rowLimit(`SELECT thread# as THREAD_NUM,
       sequence# as SEQ_BEFORE_GAP,
       LEAD(sequence#) OVER (PARTITION BY thread# ORDER BY sequence#) - sequence# - 1 as GAP_SIZE
FROM v$archived_log
WHERE standby_dest='NO'
ORDER BY thread#, sequence# DESC`, 30, legacy);

  const sqlCleanup = rowLimit(`SELECT al.sequence#       AS SEQ,
       al.thread#         AS THREAD_NUM,
       TO_CHAR(al.first_change#) AS FIRST_SCN,
       TO_CHAR(al.next_change#)  AS NEXT_SCN,
       c.capture_name,
       TO_CHAR(c.required_checkpoint_scn) AS REQUIRED_SCN,
       CASE WHEN al.next_change# > c.required_checkpoint_scn
            THEN 'KEEP' ELSE 'SAFE TO DELETE' END AS ACTION
FROM v$archived_log al
CROSS JOIN dba_capture c
WHERE al.standby_dest = 'NO'
  AND al.status       = 'A'
  AND al.deleted      = 'NO'
ORDER BY al.sequence# DESC`, 25, legacy);

  const sqlDestStatus = `SELECT dest_id        AS DEST_ID,
       status         AS STATUS,
       gap_status     AS GAP_STATUS,
       destination    AS DESTINATION,
       substr(error,1,80) AS ERROR
FROM   v$archive_dest_status
WHERE  status != 'INACTIVE'
AND    dest_id <= 4
ORDER  BY dest_id`;

  const sqlDangerZone = `SELECT
    MIN(al.first_change#)                  AS OLDEST_LOG_SCN,
    MIN(al.sequence#)                      AS OLDEST_SEQ,
    c.required_checkpoint_scn              AS REQUIRED_SCN,
    c.capture_name                         AS CAPTURE_NAME,
    (MIN(al.first_change#) - c.required_checkpoint_scn) AS SCN_BUFFER,
    SUM(CASE WHEN al.first_change# < c.required_checkpoint_scn THEN 1 ELSE 0 END) AS LOGS_BEFORE_CHECKPOINT
FROM v$archived_log al
CROSS JOIN dba_capture c
WHERE al.standby_dest = 'NO'
  AND al.status       = 'A'
  AND al.deleted      = 'NO'
GROUP BY c.required_checkpoint_scn, c.capture_name`;

  const [dictRows, rateRows, gapRows, cleanupRows, destStatusRows, dangerRows] = await Promise.all([
    runQuery(dbConfig, sqlDict),
    runQuery(dbConfig, sqlRate),
    runQuery(dbConfig, sqlGap),
    runQuery(dbConfig, sqlCleanup).catch(() => []),
    runQuery(dbConfig, sqlDestStatus).catch(() => []),
    runQuery(dbConfig, sqlDangerZone).catch(() => [])
  ]);

  const gaps = gapRows.filter(r => r.GAP_SIZE !== null && Number(r.GAP_SIZE) > 0);
  const lastBuildTime = dictRows.length > 0 ? dictRows[0].COMPLETED : null;
  const hoursSinceLastBuild = lastBuildTime
    ? (Date.now() - new Date(lastBuildTime).getTime()) / 3600000
    : Infinity;

  if (dictRows.length === 0) {
    health = 'red';
    alerts.push('No LogMiner dictionary build found in last 2 days');
  } else if (hoursSinceLastBuild > 24) {
    health = 'yellow';
    alerts.push(`Last dictionary build was ${Math.round(hoursSinceLastBuild)}h ago`);
  }

  if (gaps.length > 0) {
    health = 'red';
    alerts.push(`Archive log sequence gap detected (${gaps.length} gap(s))`);
  }

  // Archive dest status alerts
  for (const r of destStatusRows) {
    if ((r.STATUS || '').toUpperCase() === 'ERROR') {
      if (health !== 'red') health = 'yellow';
      alerts.push(`Archive dest ${r.DEST_ID} (${r.DESTINATION}) ERROR: ${r.ERROR}`);
    }
  }

  // ORA-01291 danger zone check
  for (const r of dangerRows) {
    const buf        = Number(r.SCN_BUFFER);
    const logsBefore = Number(r.LOGS_BEFORE_CHECKPOINT || 0);
    if (buf > 0) {
      health = 'red';
      alerts.push(`ORA-01291 RISK on ${r.CAPTURE_NAME}: archive logs have been deleted PAST REQUIRED_CHECKPOINT_SCN. Oldest available log SCN: ${r.OLDEST_LOG_SCN?.toLocaleString()} | Required: ${r.REQUIRED_SCN?.toLocaleString()}. Capture WILL fail. Restore missing logs from RMAN backup or re-instantiate.`);
    } else if (logsBefore < 5) {
      if (health !== 'red') health = 'yellow';
      alerts.push(`ORA-01291 WARNING on ${r.CAPTURE_NAME}: only ${logsBefore} archive log(s) on disk before REQUIRED_CHECKPOINT_SCN (seq ${r.OLDEST_SEQ} → required ${r.REQUIRED_SCN?.toLocaleString()}). RMAN could eliminate the checkpoint in a single purge. Increase archive log retention immediately.`);
    }
  }

  const rate = rateRows[0]?.LOG_COUNT ?? rateRows[0]?.LOGS_LAST_HOUR ?? 0;
  const summary = dictRows.length > 0
    ? `Dict build OK (${dictRows[0].COMPLETED}) | ${rate} logs/hr | ${gaps.length > 0 ? `${gaps.length} GAP(S) DETECTED` : 'No gaps'}`
    : `No dictionary build found | ${rate} logs/hr`;

  return stageResult(stage, health, summary,
    { dictionary_builds: dictRows, generation_rate: rateRows, sequence_gaps: gapRows, log_cleanup: cleanupRows, dest_status: destStatusRows, danger_zone: dangerRows },
    alerts,
    `-- Dictionary builds (last 2 days)\n${sqlDict};\n\n-- Generation rate (per hour, last 24 hours)\n${sqlRate};\n\n-- Sequence gaps\n${sqlGap};\n\n-- Archive log cleanup guide\n${sqlCleanup};\n\n-- Archive destination status\n${sqlDestStatus};\n\n-- ORA-01291 danger zone check\n${sqlDangerZone};\n\n-- Is a Particular Sequence# still physically present?\nDEFINE Seq_Num = 880\n\nSELECT name, thread#, sequence#, first_change#,\n       TO_CHAR(first_time,'DD-MON HH24:MI:SS') AS first_time,\n       deleted, status\nFROM v$archived_log\nWHERE sequence# BETWEEN &&Seq_Num-3 AND &&Seq_Num+3\n  AND standby_dest = 'NO'\nORDER BY sequence#;`);
}

async function stageCapture(dbConfig) {
  const stage = 'capture';
  const alerts = [];
  let health = 'green';

  const sql = `SELECT c.capture_name, c.status, substr(c.error_message,1,60) as ERROR_MESSAGE,
       xc.state,
       TO_CHAR(c.captured_scn) as CAPTURED_SCN,
       TO_CHAR(c.applied_scn)  as APPLIED_SCN,
       (c.captured_scn - c.applied_scn) as CAPTURED_APPLY_DIFF,
       REQUIRED_CHECKPOINT_SCN,
       (c.captured_scn - c.required_checkpoint_scn) AS CHECKPOINT_GAP,
       ROUND((xc.capture_time - xc.capture_message_create_time) * 86400) as LAG_SEC,
       ROUND(xc.sga_allocated / 1024 / 1024, 2) as ALLOCATED_MB,
       ROUND(xc.sga_used      / 1024 / 1024, 2) as USED_MB,
       ROUND((xc.sga_used / NULLIF(xc.sga_allocated, 0)) * 100, 2) as MEM_PCT
FROM dba_capture c
LEFT JOIN v$xstream_capture xc ON c.capture_name = xc.capture_name`;

  const sqlApplyParams = `SELECT parameter, value
FROM dba_apply_parameters
WHERE set_by_user = 'YES'
ORDER BY parameter`;

  const sqlLogmnr = `SELECT session_name                                          AS SESSION_NAME,
       session_state                                         AS STATE,
       ROUND(max_memory_size  / 1024 / 1024, 2)             AS MAX_MB,
       ROUND(used_memory_size / 1024 / 1024, 2)             AS USED_MB,
       ROUND((used_memory_size / NULLIF(max_memory_size, 0)) * 100, 2) AS USAGE_PCT
FROM v$logmnr_session`;

  const [rows, applyParamRows, logmnrRows] = await Promise.all([
    runQuery(dbConfig, sql),
    runQuery(dbConfig, sqlApplyParams),
    runQuery(dbConfig, sqlLogmnr).catch(() => [])
  ]);

  for (const r of rows) {
    const lag    = Number(r.LAG_SEC);
    const mem    = Number(r.MEM_PCT);
    const diff   = Number(r.CAPTURED_APPLY_DIFF);
    const state  = (r.STATE || '').toUpperCase();
    const errMsg = (r.ERROR_MESSAGE || '').trim();

    // ── Critical ──
    if (r.STATUS === 'ABORTED') {
      health = 'red';
      if (errMsg.toUpperCase().includes('ORA-01291')) {
        alerts.push(`Capture ${r.CAPTURE_NAME} ABORTED — ORA-01291: missing logfile. The archive log was deleted before capture could mine it. Restore the missing log from backup. If permanently gone, re-instantiate the Striim app (reload initial data and reset starting SCN to current time).`);
      } else {
        alerts.push(`Capture ${r.CAPTURE_NAME} ABORTED: ${errMsg || 'no message'}. Check ERROR_MESSAGE — most common cause is ORA-01291 (archive log deleted by backup scripts before capture could read it).`);
      }
    }
    if (errMsg && r.STATUS !== 'ABORTED') {
      health = 'red';
      if (errMsg.toUpperCase().includes('ORA-01291')) {
        alerts.push(`Capture ${r.CAPTURE_NAME} ORA-01291: missing logfile — restore the archive log from backup or re-instantiate the Striim app if the log is permanently gone.`);
      } else {
        alerts.push(`Capture ${r.CAPTURE_NAME} error: ${errMsg}`);
      }
    }
    if (lag > 1800) {
      health = 'red';
      if (state.includes('WAITING FOR REDO')) {
        alerts.push(`Capture ${r.CAPTURE_NAME}: lag ${lag}s — state is WAITING FOR REDO. Oracle may be waiting on a massive uncommitted transaction. Check the LCR Queue / Transactions stage for large open transactions. If found, wait for commit or ask the app team to break batches into smaller chunks.`);
      } else {
        alerts.push(`Capture ${r.CAPTURE_NAME}: lag ${lag}s (critical > 1800s)`);
      }
    }
    if (mem > 90) {
      health = 'red';
      alerts.push(`Capture ${r.CAPTURE_NAME}: memory ${mem}% — critical. Run: ALTER SYSTEM SET STREAMS_POOL_SIZE = [larger_value] SCOPE=BOTH; Also check LCR Queue / Transactions for long-running uncommitted transactions holding pool memory.`);
    }

    // ── Warning ──
    if (lag > 300 && lag <= 1800 && health !== 'red') {
      health = 'yellow';
      if (state.includes('WAITING FOR REDO')) {
        alerts.push(`Capture ${r.CAPTURE_NAME}: lag ${lag}s — WAITING FOR REDO. Possible large uncommitted transaction. Check LCR Queue / Transactions stage.`);
      } else {
        alerts.push(`Capture ${r.CAPTURE_NAME}: lag ${lag}s (warning > 300s)`);
      }
    }
    if (mem > 70 && mem <= 90 && health !== 'red') {
      if (health !== 'red') health = 'yellow';
      alerts.push(`Capture ${r.CAPTURE_NAME}: memory ${mem}% (warning > 70%) — consider running: ALTER SYSTEM SET STREAMS_POOL_SIZE = [larger_value] SCOPE=BOTH;`);
    }
    if (state.includes('PAUSED FOR FLOW CONTROL') && health !== 'red') {
      health = 'yellow';
      alerts.push(`Capture ${r.CAPTURE_NAME}: PAUSED FOR FLOW CONTROL — Oracle is ready but Striim is too slow to consume. Check Striim node CPU/memory usage. Also verify the target system (Kafka, Snowflake, etc.) is not creating backpressure — a slow target will throttle the Oracle reader automatically.`);
    }
    if (diff > 5000000 && health !== 'red') {
      if (health !== 'red') health = 'yellow';
      alerts.push(`Capture ${r.CAPTURE_NAME}: SCN backlog ${diff.toLocaleString()} — captured_scn is far ahead of applied_scn. The outbound server or Striim may be the bottleneck. Check the Outbound Server stage for IN_TRANSIT queue depth.`);
    }

    // ── Checkpoint gap ──
    const ckptGap = Number(r.CHECKPOINT_GAP);
    if (!isNaN(ckptGap) && ckptGap > 2000000 && health !== 'red') {
      health = 'yellow';
      alerts.push(`Capture ${r.CAPTURE_NAME}: checkpoint gap ${ckptGap.toLocaleString()} SCNs — Oracle must retain archive logs back to REQUIRED_CHECKPOINT_SCN. Check for large open transactions or slow LogMiner consumption.`);
    }
  }

  // ── LogMiner session memory alerts ──
  for (const r of logmnrRows) {
    const pct = Number(r.USAGE_PCT);
    if (!isNaN(pct)) {
      if (pct > 90) {
        health = 'red';
        alerts.push(`LogMiner session ${r.SESSION_NAME}: memory ${pct}% — critical. Increase MAX_SGA_SIZE on the capture process to prevent abort.`);
      } else if (pct > 70 && health !== 'red') {
        health = 'yellow';
        alerts.push(`LogMiner session ${r.SESSION_NAME}: memory ${pct}% — monitor closely. Consider increasing MAX_SGA_SIZE.`);
      }
    }
  }

  const first = rows[0];
  const summary = rows.length === 0
    ? 'No capture process found'
    : `${first.CAPTURE_NAME}: ${first.STATUS} | Lag: ${first.LAG_SEC ?? 'N/A'}s | Mem: ${first.MEM_PCT ?? 'N/A'}%`;

  return stageResult(stage, health, summary,
    { captures: rows, apply_parameters: applyParamRows, logmnr_session: logmnrRows },
    alerts,
    `-- Capture processes\n${sql};\n\n-- Apply parameters\n${sqlApplyParams};\n\n-- LogMiner session memory\n${sqlLogmnr};`);
}

async function stageStreamsPool(dbConfig) {
  const stage = 'streams-pool';
  const alerts = [];
  let health = 'green';

  const sql = `SELECT inst_id                                                           AS INST_ID,
       ROUND(current_size / 1024 / 1024, 2)                              AS TOTAL_MB,
       ROUND(total_memory_allocated / 1024 / 1024, 2)                   AS USED_MB,
       ROUND((current_size - total_memory_allocated) / 1024 / 1024, 2)  AS FREE_MB,
       ROUND((total_memory_allocated / NULLIF(current_size, 0)) * 100, 2) AS PCT_USED
FROM gv$streams_pool_statistics
WHERE ROUND((total_memory_allocated / NULLIF(current_size, 0)) * 100, 2) > 0
ORDER BY inst_id`;

  const sqlSgaParams = `SELECT name, value
FROM v$parameter
WHERE name IN (
    'sga_target','sga_max_size','shared_pool_size',
    'large_pool_size','streams_pool_size',
    'memory_max_target','memory_target','db_cache_size'
)
ORDER BY name`;

  const sqlSpillTxn = `SELECT
    APPLY_NAME,
    TRANSACTION_ID,
    MESSAGE_COUNT,
    TO_CHAR(FIRST_MESSAGE_CREATE_TIME, 'YYYY-MM-DD HH24:MI:SS') AS FIRST_MSG_TIME,
    TO_CHAR(SPILL_CREATION_TIME,       'YYYY-MM-DD HH24:MI:SS') AS SPILL_TIME
FROM DBA_APPLY_SPILL_TXN
ORDER BY SPILL_CREATION_TIME`;

  const sqlSysaux = `SELECT round(tablespace_size * 8192/1024/1024/1024, 2)                   AS TOTAL_GB,
       round(used_space * 8192/1024/1024/1024, 2)                        AS USED_GB,
       round(used_space / NULLIF(tablespace_size,0) * 100, 2)            AS PCT_USED
FROM   dba_tablespace_usage_metrics
WHERE  tablespace_name = 'SYSAUX'`;

  const sqlSysauxObjects = `SELECT segment_name, ROUND(bytes/1024/1024, 2) AS MB
FROM   dba_segments
WHERE  tablespace_name = 'SYSAUX'
  AND  bytes/1024/1024 > 500
ORDER BY bytes DESC`;

  const sqlSysauxFiles = `SELECT file_name,
       ROUND(bytes/1024/1024, 0)                                            AS SIZE_MB,
       autoextensible                                                        AS AUTOEXTEND,
       CASE WHEN autoextensible = 'YES'
            THEN ROUND(maxbytes/1024/1024, 0) END                           AS MAX_MB,
       ROUND(increment_by * 8192 / 1024 / 1024, 0)                         AS NEXT_MB
FROM   dba_data_files
WHERE  tablespace_name = 'SYSAUX'
ORDER BY file_id`;

  const [rows, sgaParamRows, spillRows, sysauxRows, sysauxObjectRows, sysauxFileRows] = await Promise.all([
    runQuery(dbConfig, sql),
    runQuery(dbConfig, sqlSgaParams),
    runQuery(dbConfig, sqlSpillTxn).catch(() => []),
    runQuery(dbConfig, sqlSysaux).catch(() => []),
    runQuery(dbConfig, sqlSysauxObjects).catch(() => []),
    runQuery(dbConfig, sqlSysauxFiles).catch(() => [])
  ]);

  if (rows.length === 0) {
    return stageResult(stage, 'yellow', 'gv$streams_pool_statistics returned no rows', {}, ['No streams pool data available'], sql);
  }

  for (const r of rows) {
    const inst = rows.length > 1 ? ` (inst ${r.INST_ID})` : '';
    if (r.PCT_USED > 95 || r.FREE_MB < 50) {
      health = 'red';
      alerts.push(`Streams pool critical${inst}: ${r.PCT_USED}% used, ${r.FREE_MB}MB free — risk of ORA-04036 (pool exhausted). Immediate action: ALTER SYSTEM SET STREAMS_POOL_SIZE = [larger_value] SCOPE=BOTH; Also check LCR Queue / Transactions for long-running uncommitted transactions that are holding pool memory.`);
    } else if (r.PCT_USED > 90 && health !== 'red') {
      health = 'yellow';
      alerts.push(`Streams pool at ${r.PCT_USED}%${inst} — proactively run: ALTER SYSTEM SET STREAMS_POOL_SIZE = [larger_value] SCOPE=BOTH; Check LCR Queue / Transactions for open long-running transactions holding memory.`);
    }
  }

  const worstPct  = Math.max(...rows.map(r => Number(r.PCT_USED)));
  const worstFree = Math.min(...rows.map(r => Number(r.FREE_MB)));
  const r = rows[0];

  if (spillRows.length > 0) {
    health = 'red';
    const totalMsgs = spillRows.reduce((s, r) => s + Number(r.MESSAGE_COUNT || 0), 0);
    alerts.push(`${spillRows.length} transaction(s) currently spilled to disk (${totalMsgs.toLocaleString()} messages) — Streams Pool cannot hold all in-flight LCRs in RAM. Increase STREAMS_POOL_SIZE immediately: ALTER SYSTEM SET STREAMS_POOL_SIZE = [larger_value] SCOPE=BOTH;`);
  }

  if (sysauxRows.length > 0) {
    const pct = Number(sysauxRows[0].PCT_USED);
    if (pct > 90) {
      health = 'red';
      alerts.push(`SYSAUX tablespace ${pct}% full — XStream spill-to-disk will fail when SYSAUX is exhausted. Add a datafile immediately.`);
    } else if (pct > 80 && health !== 'red') {
      health = 'yellow';
      alerts.push(`SYSAUX tablespace ${pct}% full — monitor closely. XStream spill-to-disk writes to SYSAUX.`);
    }
  }

  const instLabel = rows.length > 1 ? ` | ${rows.length} instances` : '';
  return stageResult(stage, health,
    `${r.TOTAL_MB}MB total | ${worstFree}MB free | ${worstPct}% used${instLabel}`,
    { pool: rows, spill_txn: spillRows, sga_parameters: sgaParamRows, sysaux: sysauxRows, sysaux_objects: sysauxObjectRows, sysaux_files: sysauxFileRows }, alerts,
    `${sql};\n\n-- Transactions currently spilled to disk\n${sqlSpillTxn};\n\n-- SGA/memory parameters\n${sqlSgaParams};\n\n-- SYSAUX tablespace usage\n${sqlSysaux};\n\n-- Objects in SYSAUX over 500 MB\n${sqlSysauxObjects};\n\n-- SYSAUX datafile autoextend status\n${sqlSysauxFiles};`);
}

async function stageTransactions(dbConfig) {
  const stage = 'transactions';
  const alerts = [];
  let health = 'green';
  const legacy = !!(dbConfig.legacyMode);

  const sqlLarge = rowLimit(`SELECT xt.transaction_id, xt.total_message_count,
       s.username, s.machine,
       TO_CHAR(xt.first_message_time, 'YYYY-MM-DD HH24:MI:SS') as START_TIME
FROM v$xstream_transaction xt
JOIN v$transaction t
  ON xt.transaction_id = t.xidusn || '.' || t.xidslot || '.' || t.xidsqn
JOIN v$session s ON t.ses_addr = s.saddr
WHERE xt.total_message_count > 1000
ORDER BY xt.total_message_count DESC`, 10, legacy);

  const sqlLongRunning = rowLimit(`SELECT s.username, s.machine, s.sid, s.serial#,
       TO_CHAR(t.start_date, 'YYYY-MM-DD HH24:MI:SS') as START_TIME,
       ROUND((SYSDATE - t.start_date) * 24, 2) as HOURS_OPEN,
       t.used_ublk as UNDO_BLOCKS,
       t.used_urec as UNDO_RECORDS
FROM v$transaction t
JOIN v$session s ON t.ses_addr = s.saddr
WHERE (SYSDATE - t.start_date) * 24 > 2
ORDER BY HOURS_OPEN DESC`, 10, legacy);

  const [rows, longRows] = await Promise.all([
    runQuery(dbConfig, sqlLarge),
    runQuery(dbConfig, sqlLongRunning)
  ]);

  const maxMsgs = rows.length > 0 ? Number(rows[0].TOTAL_MESSAGE_COUNT) : 0;

  // Large XStream transactions
  if (maxMsgs > 250000) {
    health = 'red';
    alerts.push(`Critical: ${maxMsgs.toLocaleString()} msgs in one transaction (${rows[0].USERNAME}@${rows[0].MACHINE}) — replication is at risk of stalling. Wait for the transaction to commit, or ask the application team to break their batches into smaller chunks to avoid flooding the Streams Pool.`);
  } else if (maxMsgs > 50000) {
    if (health !== 'red') health = 'yellow';
    alerts.push(`Large transaction: ${maxMsgs.toLocaleString()} msgs (${rows[0].USERNAME}@${rows[0].MACHINE}) — monitor Streams Pool usage. If pool pressure rises, ask the app team to reduce batch sizes.`);
  }

  // Long-running open transactions (> 2 hours)
  if (longRows.length > 0) {
    if (health !== 'red') health = 'yellow';
    alerts.push(`${longRows.length} transaction(s) open > 2h — oldest: ${longRows[0].HOURS_OPEN}h by ${longRows[0].USERNAME}@${longRows[0].MACHINE}. Uncommitted long-running transactions hold Streams Pool memory and can cause ORA-04036. Identify the session and have it commit or be killed.`);
  }

  const summary = rows.length === 0 && longRows.length === 0
    ? 'No large transactions (>1000 msgs) | No long-running txns'
    : `${rows.length > 0 ? `${rows.length} large txn(s) | Max: ${maxMsgs.toLocaleString()} msgs` : 'No large txns'} | ${longRows.length > 0 ? `${longRows.length} open > 2h` : 'No long-running txns'}`;

  return stageResult(stage, health, summary,
    { transactions: rows, long_running: longRows },
    alerts,
    `-- Large XStream transactions (>1000 msgs)\n${sqlLarge};\n\n-- Long-running open transactions (>2 hours)\n${sqlLongRunning};`);
}

async function stageOutbound(dbConfig, label = 'outbound') {
  const stage = label;
  const alerts = [];
  let health = 'green';
  const legacy = !!(dbConfig.legacyMode);

  const sql = `SELECT vo.server_name,
       vc.state as CAP_STATE,
       vo.state as OUT_STATE,
       vc.total_messages_enqueued as ENQUEUED,
       vo.total_messages_sent     as SENT,
       (vc.total_messages_enqueued - vo.total_messages_sent) as IN_TRANSIT,
       ROUND(vo.bytes_sent / 1024 / 1024) as MB_SENT,
       ROUND((vc.capture_time - vc.capture_message_create_time) * 86400) as LAG_SEC,
       TO_CHAR(vo.last_sent_message_create_time, 'DD-MON HH24:MI:SS') as LAST_MSG
FROM v$xstream_capture vc
JOIN dba_xstream_outbound dxo ON vc.capture_name = dxo.capture_name
JOIN v$xstream_outbound_server vo ON dxo.server_name = vo.server_name`;

  const sqlApplyErr = rowLimit(`SELECT apply_name                              AS APPLY_NAME,
       local_transaction_id                   AS TXN_ID,
       substr(error_message, 1, 80)           AS ERROR_MESSAGE,
       TO_CHAR(error_date, 'YYYY-MM-DD HH24:MI') AS ERROR_DATE,
       TO_CHAR(source_commit_scn)             AS SOURCE_SCN
FROM dba_apply_error
ORDER BY error_date DESC`, 20, legacy);

  const sqlApplyReader = `SELECT
    APPLY_NAME,
    STATE,
    TOTAL_MESSAGES_DEQUEUED AS MSGS_SENT_TO_STRIIM,
    TOTAL_IN_MEMORY_LCRS    AS LCRS_IN_RAM,
    ROUND(SGA_ALLOCATED / 1024 / 1024, 2) AS ALLOC_MB,
    ROUND(SGA_USED / 1024 / 1024, 2)      AS USED_MB,
    ROUND((SGA_USED / NULLIF(SGA_ALLOCATED,0)) * 100, 2) AS UTIL_PCT
FROM V$XSTREAM_APPLY_READER`;

  const sqlSpill = `SELECT apply_name AS APPLY_NAME,
    transaction_id AS TXN_ID,
    message_count AS MSG_COUNT,
    TO_CHAR(spill_creation_time, 'YYYY-MM-DD HH24:MI:SS') AS SPILL_TIME
FROM dba_apply_spill_txn
ORDER BY spill_creation_time`;

  const [rows, applyErrorRows, applyReaderRows, spillRows] = await Promise.all([
    runQuery(dbConfig, sql),
    runQuery(dbConfig, sqlApplyErr).catch(() => []),
    runQuery(dbConfig, sqlApplyReader).catch(() => []),
    runQuery(dbConfig, sqlSpill).catch(() => [])
  ]);

  if (applyErrorRows.length > 0) {
    if (health !== 'red') health = 'yellow';
    alerts.push(`${applyErrorRows.length} apply error(s) in DBA_APPLY_ERROR — transactions were discarded. Review ERROR_MESSAGE for each row.`);
  }

  if (spillRows.length > 0) {
    health = 'red';
    const totalMsgs = spillRows.reduce((s, r) => s + Number(r.MSG_COUNT || 0), 0);
    alerts.push(`SPILL TO DISK ACTIVE: ${spillRows.length} transaction(s) in DBA_APPLY_SPILL_TXN (${totalMsgs.toLocaleString()} messages) — LCRs are being written to SYSAUX because Streams Pool is exhausted. Increase STREAMS_POOL_SIZE immediately.`);
  }

  // Apply reader memory — only alert when Oracle has allocated substantial SGA (>= 50 MB).
  // At minimum allocation the % is meaningless (Oracle starts at a tiny floor and grows on demand).
  for (const r of applyReaderRows) {
    const utilPct = Number(r.UTIL_PCT || 0);
    const allocMb = Number(r.ALLOC_MB || 0);
    if (allocMb >= 50) {
      if (utilPct > 90) {
        health = 'red';
        alerts.push(`Apply reader ${r.APPLY_NAME}: SGA utilization ${utilPct}% (${r.USED_MB} MB / ${r.ALLOC_MB} MB allocated) — Apply reader memory exhausted. Increase STREAMS_POOL_SIZE or reduce APPLY MAX_SGA_SIZE to allow more headroom.`);
      } else if (utilPct > 70 && health !== 'red') {
        health = 'yellow';
        alerts.push(`Apply reader ${r.APPLY_NAME}: SGA utilization ${utilPct}% (${r.USED_MB} MB / ${r.ALLOC_MB} MB) — monitor closely, approaching memory limit.`);
      }
    }
  }

  for (const r of rows) {
    const outState = (r.OUT_STATE || '').toUpperCase();
    const lag = Number(r.LAG_SEC);
    const inTransit = Number(r.IN_TRANSIT || 0);

    if (outState === 'WAITING FOR CLIENT' || outState === 'WAITING FOR SUBSCRIBER') {
      health = 'red';
      alerts.push(`Outbound server ${r.SERVER_NAME}: ${r.OUT_STATE} — Oracle is ready but Striim is not connected. Check if the Striim app is paused or crashed. Check network/firewall between Striim server and Oracle port 1521. Restart the Striim app to force reconnection.`);
    } else if (['ABORTED', 'DISABLED'].includes(outState)) {
      health = 'red';
      alerts.push(`Outbound server ${r.SERVER_NAME}: ${r.OUT_STATE} | Lag: ${lag}s`);
    } else if (lag > 1800) {
      health = 'red';
      alerts.push(`Outbound server ${r.SERVER_NAME}: lag ${lag}s (critical > 1800s)`);
    } else if (outState === 'FLOW CONTROL') {
      if (health !== 'red') health = 'yellow';
      alerts.push(`Outbound server ${r.SERVER_NAME}: FLOW CONTROL active — Oracle is throttling because Striim is not consuming LCRs fast enough. Check Striim node CPU/memory. Verify the target system is not creating backpressure — a slow target will automatically slow down the Oracle reader.`);
    } else if (lag > 300) {
      if (health !== 'red') health = 'yellow';
      alerts.push(`Outbound server ${r.SERVER_NAME}: lag ${lag}s (warning > 300s)`);
    }

    if (inTransit > 500000 && health !== 'red') {
      if (health !== 'red') health = 'yellow';
      alerts.push(`Outbound server ${r.SERVER_NAME}: ${inTransit.toLocaleString()} LCRs in-transit — Oracle is mining faster than Striim is consuming. Bottleneck is on the Striim side or network. Check Striim node resource usage and target system performance.`);
    }
  }

  const first = rows[0];
  const summary = rows.length === 0
    ? 'No outbound server found'
    : `${first.SERVER_NAME}: ${first.OUT_STATE} | Lag: ${first.LAG_SEC ?? 'N/A'}s | In-transit: ${first.IN_TRANSIT}`;

  return stageResult(stage, health, summary,
    { outbound_servers: rows, apply_reader: applyReaderRows, apply_errors: applyErrorRows, spill_txn: spillRows }, alerts,
    `-- Outbound servers\n${sql};\n\n-- Apply reader (memory & throughput)\n${sqlApplyReader};\n\n-- Apply errors\n${sqlApplyErr};\n\n-- Active spill transactions\n${sqlSpill};`);
}

async function stageRedoShipping(dbConfig) {
  const stage = 'redo-shipping';
  const alerts = [];
  let health = 'green';

  const sqlStatus = `SELECT SOURCE_DATABASE,
       THREAD#,
       MAX(SEQUENCE#) as LATEST_SEQ,
       COUNT(*) as TOTAL_LOGS,
       TO_CHAR(MAX(NEXT_TIME), 'YYYY-MM-DD HH24:MI:SS') as LAST_RECEIVED
FROM DBA_REGISTERED_ARCHIVED_LOG
GROUP BY SOURCE_DATABASE, THREAD#
ORDER BY THREAD#`;

  const sqlHoles = `SELECT
    SOURCE_DATABASE,
    THREAD#,
    SEQUENCE# + 1 AS MISSING_START,
    NEXT_SEQ - 1 AS MISSING_END,
    (NEXT_SEQ - SEQUENCE# - 1) AS TOTAL_MISSING_IN_HOLE
FROM (
    SELECT DISTINCT SOURCE_DATABASE, THREAD#, SEQUENCE#,
           LEAD(SEQUENCE#) OVER (PARTITION BY SOURCE_DATABASE, THREAD# ORDER BY SEQUENCE#) AS NEXT_SEQ
    FROM DBA_REGISTERED_ARCHIVED_LOG
)
WHERE NEXT_SEQ - SEQUENCE# > 1`;

  const sqlRfs = `SELECT process        AS PROCESS,
       status         AS STATUS,
       thread#        AS THREAD_NUM,
       sequence#      AS SEQ,
       client_process AS CLIENT_PROCESS
FROM v$managed_standby
WHERE process LIKE 'RFS%'
ORDER BY process`;

  const [statusRows, holeRows, rfsRows] = await Promise.all([
    runQuery(dbConfig, sqlStatus),
    runQuery(dbConfig, sqlHoles),
    runQuery(dbConfig, sqlRfs).catch(() => [])
  ]);

  if (holeRows.length > 0) {
    const maxHole = Math.max(...holeRows.map(r => Number(r.TOTAL_MISSING_IN_HOLE || r.GAP_SIZE || 0)));
    if (maxHole > 10) { health = 'red'; }
    else if (health !== 'red') { health = 'yellow'; }
    alerts.push(`${holeRows.length} hole(s) in registered archive log sequence — largest gap: ${maxHole} log(s). Run the gap finder query and register or copy missing files.`);
  }

  if (statusRows.length === 0) {
    health = 'red';
    alerts.push('No registered archive logs found — redo shipping may not be configured');
  }

  // ── RFS process health ──
  const connectedRfs = rfsRows.filter(r => (r.STATUS || '').toUpperCase() === 'CONNECTED');
  if (rfsRows.length === 0) {
    if (health !== 'red') health = 'yellow';
    alerts.push('No RFS process found on Downstream DB — redo is arriving in archived-log mode only (higher latency expected). Verify redo transport from Primary.');
  }

  const latest = statusRows[0];
  const summary = statusRows.length === 0
    ? 'No registered archive logs found'
    : `${latest.SOURCE_DATABASE} | Thread ${latest['THREAD#']}: seq ${latest.LATEST_SEQ} | Last: ${latest.LAST_RECEIVED} | ${holeRows.length > 0 ? `${holeRows.length} HOLE(S) DETECTED` : 'No holes'} | RFS: ${connectedRfs.length > 0 ? `${connectedRfs.length} connected` : rfsRows.length > 0 ? 'idle' : 'not found'}`;

  return stageResult(stage, health, summary,
    { shipping_status: statusRows, rfs_processes: rfsRows, holes: holeRows },
    alerts,
    `-- Redo log shipping status\n${sqlStatus};\n\n-- Holes in received archive logs\n${sqlHoles};`);
}


// ─── Alert Log (v$diag_alert_ext) ────────────────────────────────────────────

// One filter shared by the pipeline stage, the Oracle Alerts tab and the support bundle.
const ALERT_LOG_MESSAGE_FILTER = `
       message_text LIKE '%ORA-01291%'
    OR message_text LIKE '%ORA-01292%'
    OR message_text LIKE '%ORA-26696%'
    OR message_text LIKE '%large txn%'
    OR message_text LIKE '%long running txn detected%'
    OR message_text LIKE 'knll%:%'
    OR message_text LIKE '%multi-version%'
    OR message_text LIKE '%instantiation%'
    OR UPPER(message_text) LIKE '%ARCHIVE GAP%'
    OR UPPER(message_text) LIKE '%SEQUENCE GAP%'
    OR UPPER(message_text) LIKE '%MISSING%'
    OR message_text LIKE '%ORA-04036%'
    OR message_text LIKE '%ORA-04031%'
    OR UPPER(message_text) LIKE '%STREAMS POOL%'
    OR UPPER(message_text) LIKE '%SPILL%'`;

const ALERT_LOG_QUERY = `SELECT TO_CHAR(originating_timestamp, 'YYYY-MM-DD HH24:MI:SS') AS LOG_TIME,
       container_name                                                          AS CONTAINER_NAME,
       message_level                                                           AS MESSAGE_LEVEL,
       message_text                                                            AS MESSAGE_TEXT
FROM   v$diag_alert_ext
WHERE  originating_timestamp >= SYSTIMESTAMP - INTERVAL '2' DAY
  AND  message_level <= 16
  AND  (${ALERT_LOG_MESSAGE_FILTER}
  )
ORDER BY originating_timestamp DESC`;

// "long running txn detected" carries the XID as (usn.slot.sqn); MVDD messages start with "knll...:"
const LONG_TXN_RE = /long running txn detected/i;
const MVDD_RE     = /^\s*knll\S*\s*:/i;
const XID_RE      = /\((\d+\.\d+\.\d+)\)/;

function alertCategory(msg) {
  if (LONG_TXN_RE.test(msg)) return 'LONG_TXN';
  if (MVDD_RE.test(msg))     return 'MVDD';
  return '';
}

// Adds CATEGORY (LONG_TXN / MVDD) and XID to the rows returned by ALERT_LOG_QUERY
function tagAlertRows(rows) {
  return rows.map(r => {
    const msg = r.MESSAGE_TEXT || '';
    const category = alertCategory(msg);
    const xid = category === 'LONG_TXN' ? (msg.match(XID_RE)?.[1] || '') : '';
    return { ...r, CATEGORY: category, XID: xid };
  });
}

async function stageAlertLog(dbConfig, dbLabel = 'Primary') {
  const stageKey = dbLabel === 'Downstream' ? 'alert-log-downstream' : 'alert-log-primary';
  const alerts   = [];
  let health     = 'green';

  const sql  = ALERT_LOG_QUERY;
  const rows = tagAlertRows(await runQuery(dbConfig, sql));

  const CRITICAL_PATTERNS = [/ORA-01291/i, /ORA-04036/i, /ORA-04031/i, /ORA-01292/i, /CAPTURE.*ABORT/i, /CAPTURE.*TERMINAT/i];

  for (const r of rows) {
    const msg = r.MESSAGE_TEXT || '';
    if (CRITICAL_PATTERNS.some(p => p.test(msg))) {
      health = 'red';
      alerts.push(`${r.LOG_TIME}${r.CONTAINER_NAME ? ` [${r.CONTAINER_NAME}]` : ''}: ${msg.trim()}`);
    } else if (health !== 'red') {
      health = 'yellow';
    }
  }

  // Long-running transactions and missing MVDD get their own summary lines (warning level)
  const longTxn = rows.filter(r => r.CATEGORY === 'LONG_TXN');
  if (longTxn.length > 0) {
    const xids = [...new Set(longTxn.map(r => r.XID).filter(Boolean))];
    alerts.push(`${longTxn.length} "long running txn detected" message(s) in the last 48h` +
      (xids.length ? ` — XID(s): ${xids.slice(0, 3).join(', ')}${xids.length > 3 ? ` (+${xids.length - 3} more)` : ''}` : '') +
      ` (latest ${longTxn[0].LOG_TIME}). Check open transactions.`);
  }
  const mvdd = rows.filter(r => r.CATEGORY === 'MVDD');
  if (mvdd.length > 0) {
    alerts.push(`${mvdd.length} missing Multi Version Data Dictionary (MVDD) message(s) in the last 48h (latest ${mvdd[0].LOG_TIME}). Check dictionary builds.`);
  }

  // Deduplicate alert text (keep first 5 unique critical lines)
  const seen = new Set();
  const dedupedAlerts = alerts.filter(a => {
    const key = /^\d{4}-\d{2}-\d{2} /.test(a) ? a.slice(20, 80) : a;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 7);

  const summary = rows.length === 0
    ? `No OJET-related entries in the last 48h (${dbLabel})`
    : `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} in last 48h (${dbLabel})${health === 'red' ? ' — critical errors found' : ''}`;

  return stageResult(stageKey, health, summary, { alert_log: rows }, dedupedAlerts, sql);
}

// ─── Striim app status ────────────────────────────────────────────────────────

async function stageStriim(striimConfig) {
  const stage = 'striim';
  const alerts = [];
  let health = 'green';

  let { striimUrl, username, password, namespace, appName, sourceName } = striimConfig;
  striimUrl = (striimUrl || '').trim().replace(/\/+$/, '');
  // sourceName is the OJET reader component; falls back to appName if not provided
  const sourceComponent = (sourceName || appName || '').trim();

  // Authenticate
  const authResp = await axios.post(
    `${striimUrl}/security/authenticate`,
    `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
  );
  const token = authResp.data.token;
  if (!token) throw new Error('No auth token received from Striim');

  const call = async (cmd) => {
    const r = await axios.post(`${striimUrl}/api/v2/tungsten`, cmd, {
      headers: { 'Authorization': `STRIIM-TOKEN ${token}`, 'Content-Type': 'text/plain' },
      timeout: 15000
    });
    return r.data;
  };

  const fullAppName    = `${namespace}.${appName}`;
  const fullSourceName = `${namespace}.${sourceComponent}`;

  // Run commands sequentially — Striim rejects concurrent requests on the same token
  const safeCall = async (cmd) => {
    try { return await call(cmd); }
    catch (e) {
      const detail = e.response?.data ? JSON.stringify(e.response.data) : e.message;
      log.error(`Striim command failed [${cmd.trim()}]: ${detail}`);
      return null;
    }
  };

  // App-level commands (use appName)
  const statusRaw      = await safeCall(`show ${fullAppName} status;`);
  const detailsRaw     = await safeCall(`show ${fullAppName} status details;`);
  const monRaw         = await safeCall(`mon ${fullSourceName};`);

  // Source component commands (use sourceName)
  const srcStatusRaw      = await safeCall(`show ${fullSourceName} status;`);
  const srcStatusDetRaw   = await safeCall(`show ${fullSourceName} status details;`);
  const srcMemRaw         = await safeCall(`show ${fullSourceName} memory;`);
  const srcMemDetRaw      = await safeCall(`show ${fullSourceName} memory details;`);
  const srcOpenTxnRaw     = await safeCall(`show ${fullSourceName} opentransactions;`);

  const extractOutput = (raw) => (raw && Array.isArray(raw) && raw[0]) ? (raw[0].output ?? null) : null;

  // Recursively scan any object/array for spill fields with value > 0
  // Only watch real-time spill indicators — NOT msgs_spilled (cumulative lifetime counter, never resets)
  const SPILL_KEYS = new Set(['spillcount', 'spill_count']);
  function detectSpills(obj, found = []) {
    if (!obj || typeof obj !== 'object') return found;
    if (Array.isArray(obj)) { obj.forEach(item => detectSpills(item, found)); return found; }
    for (const [k, v] of Object.entries(obj)) {
      if (SPILL_KEYS.has(k.toLowerCase())) {
        const n = parseFloat(String(v).replace(/[^0-9.]/g, ''));
        if (!isNaN(n) && n > 0) found.push({ field: k, value: v });
      }
      if (v && typeof v === 'object') detectSpills(v, found);
    }
    return found;
  }

  const sourceData = {
    status:           extractOutput(srcStatusRaw),
    statusDetails:    extractOutput(srcStatusDetRaw),
    memory:           extractOutput(srcMemRaw),
    memoryDetails:    extractOutput(srcMemDetRaw),
    openTransactions: extractOutput(srcOpenTxnRaw),
  };

  // Extract status object — look at the raw output to find the app run state
  let statusObj = {};
  if (Array.isArray(statusRaw) && statusRaw[0]?.output?.[0]) {
    statusObj = statusRaw[0].output[0].Status || statusRaw[0].output[0] || {};
  }

  // Extract mon fields
  let monObj = {};
  const monFieldMap = {
    lastEventPosition:        'Last Event Position',
    lastEventReadAge:         'Last Event Read Age (s)',
    latestActivity:           'Latest Activity',
    memoryUsageApplySession:  'Memory Apply Session',
    memoryUsageCaptureSession:'Memory Capture Session',
    memoryUsageLogminerSession:'Memory LogMiner Session',
    memoryUsageStreamsPool:   'Memory Streams Pool',
    readTimestamp:            'Read Timestamp'
  };
  if (monRaw && Array.isArray(monRaw) && monRaw[0]?.output && typeof monRaw[0].output === 'object') {
    const d = monRaw[0].output;
    Object.entries(monFieldMap).forEach(([k, label]) => {
      if (d[k] !== undefined) monObj[label] = d[k];
    });
  }

  // Extract status details
  let detailRows = [];
  if (detailsRaw && Array.isArray(detailsRaw) && detailsRaw[0]?.output) {
    detailRows = Array.isArray(detailsRaw[0].output) ? detailsRaw[0].output : [detailsRaw[0].output];
  }

  // Determine app health.
  // Healthy indicators: RUNNING, DEPLOYED, "is attached" (XStream outbound connected), mon data present
  const allStatusText = JSON.stringify(statusObj).toUpperCase();
  const appIsHealthy = allStatusText.includes('RUNNING')
    || allStatusText.includes('IS ATTACHED')
    || allStatusText.includes('ATTACHED')
    || Object.keys(monObj).length > 0;  // mon returned data → source is active

  const appIsStopped = allStatusText.includes('CRASHED')
    || allStatusText.includes('DISABLED')
    || allStatusText.includes('STOPPED')
    || allStatusText.includes('ABORTED');

  if (appIsStopped) {
    health = 'red';
    alerts.push(`Striim app ${fullAppName} is stopped/crashed`);
  } else if (!appIsHealthy && Object.keys(statusObj).length > 0) {
    health = 'yellow';
    alerts.push(`Striim app ${fullAppName} status unclear — check manually`);
  }

  // Check WAITING FOR REDO in source status or status details — indicates OJET is blocked waiting for an archive log
  const srcStatusStr    = JSON.stringify(extractOutput(srcStatusRaw)    || '').toUpperCase();
  const srcStatusDetStr = JSON.stringify(extractOutput(srcStatusDetRaw) || '').toUpperCase();
  if (srcStatusStr.includes('WAITING FOR REDO') || srcStatusDetStr.includes('WAITING FOR REDO')) {
    health = 'red';
    alerts.push(`🔴 WAITING FOR REDO on ${fullSourceName} — OJET is blocked: the required archive log is missing or not yet available on the Downstream. Verify the log exists at the expected path, check RMAN retention policy, and confirm log shipping from Primary is healthy.`);
  }

  // Check spill-to-disk in memory / memory details output
  const spillHits = [
    ...detectSpills(extractOutput(srcMemRaw)),
    ...detectSpills(extractOutput(srcMemDetRaw)),
  ];
  if (spillHits.length > 0) {
    health = 'red';
    const detail = spillHits.map(h => `${h.field}=${h.value}`).join(', ');
    alerts.push(`Source ${fullSourceName} is spilling to disk (${detail}) — increase Streams Pool or reduce transaction size`);
  }

  // Check mon lag
  const lagVal = monObj['Last Event Read Age (s)'];
  if (lagVal !== undefined) {
    const lag = parseFloat(String(lagVal).replace(/[^0-9.]/g, ''));
    if (!isNaN(lag) && lag > 1800) {
      health = 'red';
      alerts.push(`Source ${fullSourceName} read lag ${lag}s exceeds 1800s`);
    } else if (!isNaN(lag) && lag > 300) {
      if (health !== 'red') health = 'yellow';
      alerts.push(`Source ${fullSourceName} read lag ${lag}s`);
    }
  }

  const displayStatus = appIsHealthy && !appIsStopped ? 'RUNNING' : (appIsStopped ? 'STOPPED' : 'UNKNOWN');
  const summary = `${fullAppName}: ${displayStatus} | Source: ${sourceComponent} | Lag: ${lagVal ?? 'N/A'}`;

  return stageResult(stage, health, summary,
    { status: statusObj, mon: monObj, details: detailRows, source: sourceData }, alerts);
}

// ─── API Endpoints ────────────────────────────────────────────────────────────

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─── Encryption helpers (AES-256-GCM) ────────────────────────────────────────
// DATA_DIR lets containers keep config.json and .key on a mounted volume. Unset = same folder as before.
const DATA_DIR = process.env.DATA_DIR || __dirname;
const KEY_PATH = join(DATA_DIR, '.key');

function loadOrCreateKey() {
  if (existsSync(KEY_PATH)) {
    return Buffer.from(readFileSync(KEY_PATH, 'utf8').trim(), 'hex');
  }
  const key = randomBytes(32);
  writeFileSync(KEY_PATH, key.toString('hex'), 'utf8');
  return key;
}

const ENC_KEY = loadOrCreateKey();

function encrypt(plaintext) {
  if (!plaintext) return plaintext;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decrypt(value) {
  if (!value || !value.startsWith('enc:')) return value;
  try {
    const parts = value.split(':');
    const iv   = Buffer.from(parts[1], 'hex');
    const tag  = Buffer.from(parts[2], 'hex');
    const data = Buffer.from(parts[3], 'hex');
    const decipher = createDecipheriv('aes-256-gcm', ENC_KEY, iv);
    decipher.setAuthTag(tag);
    return decipher.update(data) + decipher.final('utf8');
  } catch {
    return '';
  }
}

// ─── Saved config (v2 multi-connection format) ────────────────────────────────
const CONFIG_PATH = join(DATA_DIR, 'config.json');

// Encrypt/decrypt all secret fields within a single connection object
function encryptConn(conn) {
  if (!conn) return conn;
  return {
    ...conn,
    primaryDb:    conn.primaryDb    ? { ...conn.primaryDb,    password: encrypt(conn.primaryDb.password || '') }    : conn.primaryDb,
    downstreamDb: conn.downstreamDb ? { ...conn.downstreamDb, password: encrypt(conn.downstreamDb.password || '') } : conn.downstreamDb,
    striimConfig: conn.striimConfig ? { ...conn.striimConfig, password: encrypt(conn.striimConfig.password || ''), apiToken: encrypt(conn.striimConfig.apiToken || '') } : conn.striimConfig,
  };
}
function decryptConn(conn) {
  if (!conn) return conn;
  return {
    ...conn,
    primaryDb:    conn.primaryDb    ? { ...conn.primaryDb,    password: decrypt(conn.primaryDb.password || '') }    : conn.primaryDb,
    downstreamDb: conn.downstreamDb ? { ...conn.downstreamDb, password: decrypt(conn.downstreamDb.password || '') } : conn.downstreamDb,
    striimConfig: conn.striimConfig ? { ...conn.striimConfig, password: decrypt(conn.striimConfig.password || ''), apiToken: decrypt(conn.striimConfig.apiToken || '') } : conn.striimConfig,
  };
}

// Normalize old single-connection format to v2 multi-connection format
function normalizeConfig(raw) {
  if (raw.version === 2 && Array.isArray(raw.connections)) return raw;
  // Old format migration
  return {
    version: 2,
    connections: [{
      id: 'conn-1',
      name: raw.primaryDb?.host ? `${raw.primaryDb.host}/${raw.primaryDb.sid || raw.primaryDb.cdbSid || ''}` : 'Default Connection',
      primaryDb:    raw.primaryDb    || {},
      downstreamDb: raw.downstreamDb || {},
      striimConfig: raw.striimConfig || {},
      topology:     raw.topology     || 'primary',
      pollInterval: raw.pollInterval || 30,
    }],
    activeConnectionId: 'conn-1',
  };
}

const FLEET_ENABLED = process.env.FLEET_MODE === 'true';
log.info(`Fleet mode: ${FLEET_ENABLED ? 'ENABLED' : 'disabled'}`);

app.get('/api/config', (req, res) => {
  try {
    if (!existsSync(CONFIG_PATH)) return res.json({ version: 2, connections: [], activeConnectionId: null, fleetEnabled: FLEET_ENABLED });
    const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    const cfg = normalizeConfig(raw);
    res.json({ ...cfg, connections: cfg.connections.map(decryptConn), fleetEnabled: FLEET_ENABLED });
  } catch {
    res.json({ version: 2, connections: [], activeConnectionId: null, fleetEnabled: FLEET_ENABLED });
  }
});

app.post('/api/config', (req, res) => {
  try {
    const { connections, activeConnectionId } = req.body;
    if (!Array.isArray(connections)) return res.status(400).json({ error: 'connections must be an array' });
    const saved = { version: 2, connections: connections.map(encryptConn), activeConnectionId };
    writeFileSync(CONFIG_PATH, JSON.stringify(saved, null, 2), 'utf8');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Fleet health check ───────────────────────────────────────────────────────

async function striimGetToken(striimConfig) {
  const { striimUrl, username, password, apiToken, authMode } = striimConfig;
  if (authMode === 'token') return apiToken;
  const authResp = await axios.post(
    `${striimUrl}/security/authenticate`,
    `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
  );
  const token = authResp.data.token;
  if (!token) throw new Error('No auth token received from Striim');
  return token;
}

async function fleetCheck(conn) {
  const { primaryDb, downstreamDb, striimConfig, topology } = conn;
  const isDownstream = topology === 'downstream';
  const dbConfig = isDownstream && downstreamDb?.host ? downstreamDb : primaryDb;
  const cdbConfig = (dbConfig?.cdbMode && dbConfig?.cdbSid) ? { ...dbConfig, sid: dbConfig.cdbSid } : dbConfig;

  let oracleHealth   = 'gray', captureSummary  = '';
  let poolHealth     = 'gray', poolSummary     = '';
  let outboundHealth = 'gray', outboundSummary = '';
  let striimHealth   = 'gray', striimSummary   = '';
  let hasExceptions  = false;

  if (cdbConfig?.host && cdbConfig?.username) {
    // ── Capture check ────────────────────────────────────────────────────────
    try {
      const capSql = `SELECT c.CAPTURE_NAME, c.STATUS,
                             xc.STATE,
                             ROUND((xc.capture_time - xc.capture_message_create_time) * 86400) AS LAG_SEC,
                             c.ERROR_MESSAGE
                      FROM   dba_capture c
                      LEFT JOIN v$xstream_capture xc ON xc.capture_name = c.capture_name
                      FETCH FIRST 5 ROWS ONLY`;
      const capRows = await runQuery(cdbConfig, capSql, [], 10000);
      if (capRows.length === 0) {
        oracleHealth = 'yellow';
        captureSummary = 'No capture processes found';
      } else {
        const cap    = capRows[0];
        const lag    = Number(cap.LAG_SEC || 0);
        const status = cap.STATUS || 'UNKNOWN';
        const state  = cap.STATE  || '';
        captureSummary = `${status}${state ? ' / ' + state : ''}${lag > 0 ? ' · lag ' + lag + 's' : ''}`;
        if (status === 'ABORTED' || cap.ERROR_MESSAGE) oracleHealth = 'red';
        else if (lag > 1800)                           oracleHealth = 'red';
        else if (lag > 300 || state.includes('FLOW'))  oracleHealth = 'yellow';
        else                                           oracleHealth = 'green';
      }
    } catch (err) {
      oracleHealth = 'red';
      captureSummary = err.message.replace(/\n[\s\S]*/,'').substring(0, 120);
    }

    // ── Outbound server state (LEFT JOIN so we get a row even when server is idle/disconnected) ──
    try {
      const outSql = `SELECT dxo.server_name,
                             NVL(vo.state, 'NOT CONNECTED') AS OUT_STATE
                      FROM   dba_xstream_outbound dxo
                      LEFT JOIN v$xstream_outbound_server vo ON dxo.server_name = vo.server_name
                      FETCH FIRST 1 ROWS ONLY`;
      const outRows = await runQuery(cdbConfig, outSql, [], 8000).catch(() => []);
      if (outRows.length > 0) {
        const state = outRows[0].OUT_STATE || '';
        outboundSummary = state;
        if (state === 'NOT CONNECTED' || state.includes('WAITING FOR CLIENT') || state.includes('ABORTED'))
          outboundHealth = 'red';
        else if (state.includes('FLOW CONTROL'))
          outboundHealth = 'yellow';
        else
          outboundHealth = 'green'; // IDLE = no work right now, normal for quiet connections
      }
    } catch { /* optional */ }

    // ── Apply reader memory — only meaningful when Oracle has allocated substantial SGA (>=50 MB) ──
    try {
      const arRows = await runQuery(cdbConfig,
        `SELECT ROUND(SGA_USED / NULLIF(SGA_ALLOCATED, 0) * 100, 2) AS UTIL_PCT,
                ROUND(SGA_ALLOCATED / 1024 / 1024, 2) AS ALLOC_MB
         FROM   V$XSTREAM_APPLY_READER FETCH FIRST 1 ROWS ONLY`, [], 5000).catch(() => []);
      if (arRows.length > 0) {
        const util    = Number(arRows[0].UTIL_PCT  || 0);
        const allocMb = Number(arRows[0].ALLOC_MB  || 0);
        if (allocMb >= 50 && util > 90) {
          outboundHealth  = 'red';
          outboundSummary = (outboundSummary ? outboundSummary + ' · ' : '') + `Mem ${util.toFixed(0)}% (exhausted)`;
        } else if (allocMb >= 50 && util > 70 && outboundHealth === 'gray') {
          outboundHealth  = 'yellow';
          outboundSummary = `Mem ${util.toFixed(0)}%`;
        }
      }
    } catch { /* optional */ }

    // ── Spill to disk (dba_apply_spill_txn) ──────────────────────────────────
    try {
      const spillRows = await runQuery(cdbConfig,
        `SELECT COUNT(*) AS SPILL_COUNT FROM dba_apply_spill_txn`, [], 5000).catch(() => []);
      const spillCount = Number(spillRows[0]?.SPILL_COUNT || 0);
      if (spillCount > 0) {
        outboundHealth  = 'red';
        outboundSummary = `SPILL TO DISK (${spillCount} txn)` + (outboundSummary ? ' · ' + outboundSummary : '');
      }
    } catch { /* optional */ }

    // ── Streams Pool % (gv$streams_pool_statistics) ───────────────────────────
    try {
      const poolRows = await runQuery(cdbConfig,
        `SELECT ROUND((total_memory_allocated / NULLIF(current_size, 0)) * 100, 2) AS PCT_USED,
                ROUND((current_size - total_memory_allocated) / 1024 / 1024, 2)   AS FREE_MB
         FROM   gv$streams_pool_statistics
         WHERE  ROUND((total_memory_allocated / NULLIF(current_size, 0)) * 100, 2) > 0
         FETCH FIRST 1 ROWS ONLY`, [], 6000).catch(() => []);
      if (poolRows.length > 0) {
        const pct    = Number(poolRows[0].PCT_USED || 0);
        const freeMb = Number(poolRows[0].FREE_MB  || 0);
        poolSummary  = `${pct}% used · ${freeMb}MB free`;
        if (pct > 95 || freeMb < 50) { poolHealth = 'red'; }
        else if (pct > 90)           { poolHealth = 'yellow'; }
        else                         { poolHealth = 'green'; }
      }
    } catch { /* optional */ }

    // ── Apply errors (dba_apply_error) ───────────────────────────────────────
    try {
      const errRows = await runQuery(cdbConfig,
        `SELECT COUNT(*) AS ERR_COUNT FROM dba_apply_error`, [], 5000).catch(() => []);
      const errCount = Number(errRows[0]?.ERR_COUNT || 0);
      if (errCount > 0) {
        if (outboundHealth === 'gray' || outboundHealth === 'green') outboundHealth = 'yellow';
        outboundSummary = `${errCount} apply error(s)` + (outboundSummary ? ' · ' + outboundSummary : '');
      }
    } catch { /* optional */ }
  }

  // ── Striim: status + exceptions ──────────────────────────────────────────
  if (striimConfig?.striimUrl && striimConfig?.appName) {
    const striimUrl = striimConfig.striimUrl.trim().replace(/\/+$/, '');
    const fullApp   = `${striimConfig.namespace || 'admin'}.${striimConfig.appName}`;
    try {
      const token = await striimGetToken({ ...striimConfig, striimUrl });

      // App status
      const r = await axios.post(`${striimUrl}/api/v2/tungsten`, `show ${fullApp} status;`, {
        headers: { 'Authorization': `STRIIM-TOKEN ${token}`, 'Content-Type': 'text/plain' },
        timeout: 10000
      });
      const item   = Array.isArray(r.data) ? r.data[0] : r.data;
      const output = item?.output;
      const text   = output != null
        ? (typeof output === 'string' ? output : JSON.stringify(output))
        : (item?.executionStatus ? `${item.executionStatus}` : JSON.stringify(item));
      striimSummary = text.trim().substring(0, 100);
      const lower   = text.toLowerCase();
      if (lower.includes('crash') || lower.includes('disabled') || lower.includes('stopped'))
        striimHealth = 'red';
      else if (lower.includes('running') || lower.includes('success'))
        striimHealth = 'green';
      else
        striimHealth = 'yellow';

      // Exceptions (reuse same token — no second auth)
      try {
        const excR = await axios.post(`${striimUrl}/api/v2/tungsten`, `show ${fullApp} exceptions;`, {
          headers: { 'Authorization': `STRIIM-TOKEN ${token}`, 'Content-Type': 'text/plain' },
          timeout: 8000
        });
        const excItem = Array.isArray(excR.data) ? excR.data[0] : excR.data;
        const excOut  = excItem?.output;
        if (excOut && typeof excOut === 'string' && excOut.trim().length > 0
            && !excOut.toLowerCase().includes('no exception')) {
          hasExceptions = true;
          if (striimHealth === 'green') striimHealth = 'yellow';
        }
      } catch { /* exceptions check is optional */ }

      // Source lag via mon (lastEventReadAge)
      try {
        const srcName = (striimConfig.sourceName || striimConfig.appName || '').trim();
        const fullSrc = `${striimConfig.namespace || 'admin'}.${srcName}`;
        const monR = await axios.post(`${striimUrl}/api/v2/tungsten`, `mon ${fullSrc};`, {
          headers: { 'Authorization': `STRIIM-TOKEN ${token}`, 'Content-Type': 'text/plain' },
          timeout: 8000
        });
        const monItem  = Array.isArray(monR.data) ? monR.data[0] : monR.data;
        const lagRaw   = monItem?.output?.lastEventReadAge;
        if (lagRaw !== undefined) {
          const lag = parseFloat(String(lagRaw).replace(/[^0-9.]/g, ''));
          if (!isNaN(lag) && lag > 1800) {
            striimHealth  = 'red';
            striimSummary = `Lag ${lag}s · ` + striimSummary;
          } else if (!isNaN(lag) && lag > 300 && striimHealth !== 'red') {
            if (striimHealth === 'green') striimHealth = 'yellow';
            striimSummary = `Lag ${lag}s · ` + striimSummary;
          }
        }
      } catch { /* source lag check is optional */ }

    } catch (err) {
      striimHealth  = 'red';
      striimSummary = err.message.substring(0, 100);
    }
  }

  const pri = { red: 2, yellow: 1, green: 0, gray: -1 };
  const liveHealths = [oracleHealth, poolHealth, outboundHealth, striimHealth].filter(h => h !== 'gray');
  const health = liveHealths.length === 0 ? 'gray'
    : liveHealths.reduce((w, h) => (pri[h] > pri[w] ? h : w), 'green');

  return { health, oracleHealth, captureSummary, poolHealth, poolSummary, outboundHealth, outboundSummary, striimHealth, striimSummary, hasExceptions };
}

app.post('/api/fleet', async (req, res) => {
  const { connections } = req.body;
  if (!Array.isArray(connections) || connections.length === 0) return res.json({ results: [] });
  const settled = await Promise.allSettled(connections.map(async (conn) => {
    const check = await fleetCheck(conn);
    return { id: conn.id, name: conn.name, ...check };
  }));
  const results = settled.map((r, i) => r.status === 'fulfilled' ? r.value : {
    id: connections[i].id, name: connections[i].name,
    health: 'red', oracleHealth: 'red', striimHealth: 'gray',
    captureSummary: r.reason?.message || 'Check failed', striimSummary: ''
  });
  res.json({ results, timestamp: new Date().toISOString() });
});

app.post('/api/sysaux', async (req, res) => {
  try {
    const sql = `SELECT ROUND(tablespace_size * 8192/1024/1024/1024, 2) AS TOTAL_GB,
       ROUND(used_space * 8192/1024/1024/1024, 2)         AS USED_GB,
       ROUND((tablespace_size - used_space) * 8192/1024/1024/1024, 2) AS FREE_GB,
       ROUND(used_space / NULLIF(tablespace_size,0) * 100, 2) AS PCT_USED
FROM   dba_tablespace_usage_metrics
WHERE  tablespace_name = 'SYSAUX'`;
    const rows = await runQuery(resolveCdb(req.body), sql);
    if (rows.length === 0) return res.json({ error: 'No SYSAUX data returned' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/test-connection', async (req, res) => {
  let conn;
  try {
    const pool = await getOrCreatePool(req.body);
    conn = await pool.getConnection();
    await conn.execute('SELECT 1 FROM DUAL');
    // Detect Oracle version — used to auto-enable 11g compatibility mode
    const verRow = await conn.execute('SELECT version FROM v$instance', [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
    const version = verRow.rows?.[0]?.VERSION || '';
    const legacyMode = version.startsWith('11.');

    // CDB column was introduced in Oracle 12c — skip on 11g
    let db = {};
    if (!legacyMode) {
      try {
        const dbRow = await conn.execute('SELECT name, db_unique_name, cdb FROM v$database', [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
        db = dbRow.rows?.[0] || {};
      } catch {
        const dbRow = await conn.execute('SELECT name, db_unique_name FROM v$database', [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
        db = dbRow.rows?.[0] || {};
      }
    } else {
      const dbRow = await conn.execute('SELECT name, db_unique_name FROM v$database', [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
      db = dbRow.rows?.[0] || {};
    }
    res.json({ success: true, message: 'Connection successful', db_name: db.NAME, cdb: db.CDB || 'NO', version, legacyMode });
  } catch (err) {
    log.error('Connection test failed:', err.message);
    res.status(500).json({ success: false, message: err.message });
  } finally {
    if (conn) await conn.close().catch(() => {});
  }
});

app.post('/api/action/run-instantiation', async (req, res) => {
  const { primaryDb, tableList } = req.body;
  if (!tableList?.trim()) return res.status(400).json({ ok: false, message: 'No tables provided. Enter tables in the "Tables to validate" field first.' });

  const tables = (tableList || '').split(';')
    .map(t => t.trim().toUpperCase()).filter(Boolean)
    .map(t => { const p = t.split('.'); return p.length >= 2 ? { schema: p[0], table: p[1] } : null; })
    .filter(t => t && isValidOracleIdentifier(t.table) && isValidOracleIdentifier(t.schema));

  if (tables.length === 0) return res.status(400).json({ ok: false, message: 'No valid SCHEMA.TABLE entries found. Use format: HR.EMPLOYEES; HR.DEPARTMENTS' });

  // Container: PDB name when CDB mode, otherwise CURRENT (non-CDB).
  // On 11g, the container parameter does not exist — omit it entirely.
  const container = (primaryDb.cdbMode && primaryDb.sid) ? primaryDb.sid : 'CURRENT';
  const containerClause = primaryDb.legacyMode ? '' : `\n               container            => '${container}'`;

  // In CDB mode, PREPARE_TABLE_INSTANTIATION must run from CDB$ROOT, not the PDB.
  const instDb = resolveCdb(primaryDb);

  const results = [];
  let conn;
  try {
    const pool = await getOrCreatePool(instDb);
    conn = await pool.getConnection();

    for (const t of tables) {
      const fullTable = `${t.schema}.${t.table}`;
      try {
        // dbms_xstream_gg_adm.synchronization calls are wrapped in EXECUTE IMMEDIATE
        // so that a missing package causes a runtime error (catchable) rather than
        // a compilation error (ORA-06550, not catchable by EXCEPTION WHEN OTHERS).
        await conn.execute(`
          DECLARE
            saved_sync VARCHAR2(10) := NULL;
          BEGIN
            BEGIN
              EXECUTE IMMEDIATE 'BEGIN :v := dbms_xstream_gg_adm.synchronization; END;'
                USING OUT saved_sync;
              EXECUTE IMMEDIATE 'BEGIN dbms_xstream_gg_adm.synchronization := ''NONE''; END;';
            EXCEPTION WHEN OTHERS THEN NULL; END;

            DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION(
               table_name           => '${fullTable}',
               supplemental_logging => 'NONE'${containerClause ? ',' + containerClause : ''});

            IF saved_sync IS NOT NULL THEN
              BEGIN
                EXECUTE IMMEDIATE 'BEGIN dbms_xstream_gg_adm.synchronization := :v; END;'
                  USING IN saved_sync;
              EXCEPTION WHEN OTHERS THEN NULL; END;
            END IF;
          END;`, [], { autoCommit: true });
        results.push({ TABLE: fullTable, STATUS: '✅ OK' });
        log.info(`PREPARE_TABLE_INSTANTIATION completed: ${fullTable} (container: ${container})`);
      } catch (err) {
        results.push({ TABLE: fullTable, STATUS: '❌ Error', ERROR: err.message.split('\n')[0] });
        log.error(`PREPARE_TABLE_INSTANTIATION failed for ${fullTable}:`, err.message);
      }
    }
  } finally {
    if (conn) await conn.close().catch(() => {});
  }

  // Max SCN after all instantiations
  let maxScn = null;
  try {
    const rows = await runQuery(primaryDb, `SELECT TO_CHAR(MAX(SCN)+2) AS MAX_SCN FROM dba_capture_prepared_tables`);
    maxScn = rows[0]?.MAX_SCN || null;
  } catch (e) { log.error('max SCN query failed:', e.message); }

  const failed = results.filter(r => r.STATUS.startsWith('❌')).length;
  res.json({ ok: failed === 0, results, maxScn, container,
    message: failed === 0
      ? `Instantiation completed for ${results.length} table(s). Container: ${container}.`
      : `${failed} of ${results.length} table(s) failed. Check ERROR column for details.` });
});

app.post('/api/action/dict-build', async (req, res) => {
  try {
    const dbConfig = resolveCdb(req.body);
    const conn = await (await getOrCreatePool(dbConfig)).getConnection();
    try {
      await conn.execute(`BEGIN DBMS_LOGMNR_D.BUILD(OPTIONS => DBMS_LOGMNR_D.STORE_IN_REDO_LOGS); END;`);
      res.json({ ok: true, message: 'Dictionary build completed successfully. A new archive log was generated containing the LogMiner dictionary.' });
    } finally { await conn.close(); }
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

app.post('/api/cleanup', async (req, res) => {
  try {
    for (const [key, pp] of connectionPools.entries()) {
      connectionPools.delete(key);
      await pp.then(p => p.close(0)).catch(() => {});
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Resolve CDB config for a given db config object
function resolveCdb(dbConfig) {
  return (dbConfig?.cdbMode && dbConfig?.cdbSid)
    ? { ...dbConfig, sid: dbConfig.cdbSid }
    : dbConfig;
}

// Individual stage endpoints — useful for targeted refresh
app.post('/api/stage/archive-logs', async (req, res) => {
  try { res.json(await stageArchiveLogs(resolveCdb(req.body))); }
  catch (err) { res.status(500).json(stageResult('archive-logs', 'red', err.message, {}, [err.message])); }
});

app.post('/api/stage/capture', async (req, res) => {
  try { res.json(await stageCapture(resolveCdb(req.body))); }
  catch (err) { res.status(500).json(stageResult('capture', 'red', err.message, {}, [err.message])); }
});

app.post('/api/stage/streams-pool', async (req, res) => {
  try { res.json(await stageStreamsPool(resolveCdb(req.body))); }
  catch (err) { res.status(500).json(stageResult('streams-pool', 'red', err.message, {}, [err.message])); }
});

app.post('/api/stage/transactions', async (req, res) => {
  try { res.json(await stageTransactions(resolveCdb(req.body))); }
  catch (err) { res.status(500).json(stageResult('transactions', 'red', err.message, {}, [err.message])); }
});

app.post('/api/stage/outbound', async (req, res) => {
  try { res.json(await stageOutbound(resolveCdb(req.body), req.body.label || 'outbound')); }
  catch (err) { res.status(500).json(stageResult('outbound', 'red', err.message, {}, [err.message])); }
});


app.post('/api/striim/status', async (req, res) => {
  try { res.json(await stageStriim(req.body)); }
  catch (err) {
    log.error('Striim status error:', err.message);
    res.status(500).json(stageResult('striim', 'red', err.message, {}, [err.message]));
  }
});

// ─── Full pipeline endpoint ───────────────────────────────────────────────────

async function runPipeline({ primaryDb, downstreamDb, striimConfig, topology }) {
  const isDownstream = topology === 'downstream';

  // In CDB mode: CDB-level queries (capture, outbound, etc.) connect to the CDB root service.
  // PDB-level queries (table instantiation — future) connect to the PDB service.
  // When not in CDB mode, primaryCdb === primaryDb.
  const primaryCdb = (primaryDb?.cdbMode && primaryDb?.cdbSid)
    ? { ...primaryDb, sid: primaryDb.cdbSid }
    : primaryDb;

  // Same logic for downstream
  const downstreamCdb = (downstreamDb?.cdbMode && downstreamDb?.cdbSid)
    ? { ...downstreamDb, sid: downstreamDb.cdbSid }
    : downstreamDb;

  // Build list of stage promises.
  // In downstream-capture topology all compute stages (Capture, Streams Pool, Transactions,
  // Propagation Receiver, Outbound Server) live on the Downstream DB. The Primary only ships
  // archive redo logs.
  const stageTasks = [
    { key: 'archive-logs', fn: () => stageArchiveLogs(primaryCdb) },
  ];

  if (isDownstream && downstreamDb) {
    stageTasks.push({ key: 'redo-shipping', fn: () => stageRedoShipping(downstreamCdb) });
    stageTasks.push({ key: 'capture',       fn: () => stageCapture(downstreamCdb) });
    stageTasks.push({ key: 'streams-pool',  fn: () => stageStreamsPool(downstreamCdb) });
    stageTasks.push({ key: 'transactions',  fn: () => stageTransactions(downstreamCdb) });
    stageTasks.push({ key: 'outbound',      fn: () => stageOutbound(downstreamCdb, 'outbound') });
  } else {
    stageTasks.push({ key: 'capture',      fn: () => stageCapture(primaryCdb) });
    stageTasks.push({ key: 'streams-pool', fn: () => stageStreamsPool(primaryCdb) });
    stageTasks.push({ key: 'transactions', fn: () => stageTransactions(primaryCdb) });
    stageTasks.push({ key: 'outbound',     fn: () => stageOutbound(primaryCdb, 'outbound') });
  }

  if (striimConfig?.striimUrl && striimConfig?.appName) {
    stageTasks.push({ key: 'striim', fn: () => stageStriim(striimConfig) });
  }

  const settled = await Promise.allSettled(stageTasks.map(t => t.fn()));

  const stages = settled.map((result, i) => {
    if (result.status === 'fulfilled') return result.value;
    const key = stageTasks[i].key;
    return stageResult(key, 'red', result.reason?.message || 'Query failed',
      {}, [result.reason?.message || 'Error running stage']);
  });

  const healthPriority = { red: 2, yellow: 1, green: 0 };
  const overallHealth = stages.reduce((worst, s) => {
    return healthPriority[s.health] > healthPriority[worst] ? s.health : worst;
  }, 'green');

  return { topology, overallHealth, stages, timestamp: new Date().toISOString() };
}

app.post('/api/pipeline/full', async (req, res) => {
  res.json(await runPipeline(req.body));
});

// ─── Optional Datadog (DogStatsD) metrics poller ─────────────────────────────
// Off by default. Enable with STATSD_ENABLED=true in backend/.env.
async function startMetricsPoller() {
  if (process.env.STATSD_ENABLED !== 'true') return;
  const host     = process.env.STATSD_HOST || '127.0.0.1';
  const port     = Number(process.env.STATSD_PORT) || 8125;
  const prefix   = process.env.STATSD_PREFIX || 'ojet.';
  const interval = Math.max(15, Number(process.env.STATSD_INTERVAL_SEC) || 60) * 1000;

  let emitter;
  try {
    const { createEmitter } = await import('./metrics.js');
    emitter = await createEmitter({ host, port, prefix, log });
  } catch (err) {
    log.error(`StatsD disabled — failed to initialise: ${err.message}`);
    return;
  }
  log.info(`StatsD metrics ENABLED → udp://${host}:${port} prefix "${prefix}" every ${interval / 1000}s`);

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (!existsSync(CONFIG_PATH)) return;
      const cfg = normalizeConfig(JSON.parse(readFileSync(CONFIG_PATH, 'utf8')));
      const conns = (cfg.connections || []).map(decryptConn).filter(c => c.primaryDb?.host);
      await Promise.allSettled(conns.map(async (conn) => {
        try {
          emitter.emitPipeline(conn, await runPipeline(conn));
        } catch (err) {
          log.warn(`StatsD poll failed for "${conn.name}": ${err.message}`);
          emitter.emitError(conn);
        }
      }));
    } catch (err) {
      log.warn(`StatsD poll error: ${err.message}`);
    } finally {
      running = false;
    }
  };
  tick();
  setInterval(tick, interval).unref();
}

// ─── Validation endpoint ─────────────────────────────────────────────────────

app.post('/api/validate', async (req, res) => {
  const { primaryDb, downstreamDb, topology, tableList } = req.body;
  const isDownstream = topology === 'downstream';
  const legacy = !!(primaryDb?.legacyMode);
  const CHECK_TIMEOUT_MS = 25000;

  // CDB mode: DB-level checks (v$database, v$parameter, etc.) run against CDB$ROOT
  // Table-level checks (dba_log_groups, dba_capture_prepared_tables) run against the PDB directly
  const primaryCdb    = (primaryDb?.cdbMode && primaryDb?.cdbSid) ? { ...primaryDb,   sid: primaryDb.cdbSid   } : primaryDb;
  const primaryPdb    = primaryDb;   // always the PDB SID — used for table-level views
  const downstreamCdb = (downstreamDb?.cdbMode && downstreamDb?.cdbSid) ? { ...downstreamDb, sid: downstreamDb.cdbSid } : downstreamDb;

  const checks = [];

  try {

  function withTimeout(promise, ms, label) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out after ${ms / 1000}s`)), ms))
    ]);
  }

  async function check(id, label, category, fn) {
    try {
      const result = await withTimeout(fn(), CHECK_TIMEOUT_MS, label);
      checks.push({ id, label, category, ...result });
    } catch (e) {
      checks.push({ id, label, category, status: 'error', value: e.message, detail: 'Query failed — verify DB connectivity and user privileges' });
    }
  }

  // Parse table list: "HR.EMP; HR.DEPT" → [{schema:'HR', table:'EMP'}, ...]
  // Separator is semicolon. Table checks always run against Primary DB.
  function parseTableList(raw) {
    return (raw || '').split(';')
      .map(t => t.trim().toUpperCase()).filter(Boolean)
      .map(t => { const p = t.split('.'); return p.length >= 2 ? { schema: p[0], table: p[1] } : { schema: null, table: p[0] }; })
      .filter(t => isValidOracleIdentifier(t.table) && (!t.schema || isValidOracleIdentifier(t.schema)));
  }

  // ── Oracle Primary DB checks ──────────────────────────────────────────────
  const tasks = [];

  tasks.push(check('archivelog', 'Database in ARCHIVELOG mode', 'oracle', async () => {
    const rows = await runQuery(primaryCdb, `SELECT log_mode FROM v$database`);
    const val = rows[0]?.LOG_MODE || 'UNKNOWN';
    return val === 'ARCHIVELOG'
      ? { status: 'pass', value: val }
      : { status: 'fail', value: val, detail: 'Run: SHUTDOWN IMMEDIATE; STARTUP MOUNT; ALTER DATABASE ARCHIVELOG; ALTER DATABASE OPEN;' };
  }));

  tasks.push(check('suplog_min', 'Supplemental logging MIN enabled', 'oracle', async () => {
    const rows = await runQuery(primaryCdb, `SELECT supplemental_log_data_min as v FROM v$database`);
    const val = rows[0]?.V || 'NO';
    return val === 'YES'
      ? { status: 'pass', value: val }
      : { status: 'fail', value: val, detail: 'Run: ALTER DATABASE ADD SUPPLEMENTAL LOG DATA;' };
  }));

  tasks.push(check('suplog_pk', 'Supplemental logging PK enabled', 'oracle', async () => {
    const isCdb = !!(primaryDb?.cdbMode && primaryDb?.cdbSid);
    // Always check CDB level (or single-instance level)
    const cdbRows = await runQuery(primaryCdb, `SELECT supplemental_log_data_pk AS PK, supplemental_log_data_min AS MIN FROM v$database`);
    const cdbPk  = cdbRows[0]?.PK  || 'NO';
    const cdbMin = cdbRows[0]?.MIN || 'NO';

    if (!isCdb) {
      // Non-CDB: simple check
      if (cdbPk === 'YES') return { status: 'pass', value: 'YES' };
      if (cdbMin === 'YES') return { status: 'warn', value: 'MIN only — PK not enabled', detail: 'PK supplemental logging is not explicitly enabled. With MIN only, Oracle uses the best available key at runtime. For tables with a formal PK constraint this is sufficient. For tables without a PK, run: ALTER DATABASE ADD SUPPLEMENTAL LOG DATA PRIMARY KEY COLUMNS;' };
      return { status: 'fail', value: 'NO', detail: 'Run: ALTER DATABASE ADD SUPPLEMENTAL LOG DATA; and ALTER DATABASE ADD SUPPLEMENTAL LOG DATA PRIMARY KEY COLUMNS;' };
    }

    // CDB mode: also check PDB level
    let pdbPk = 'UNKNOWN';
    try {
      const pdbRows = await runQuery(primaryPdb, `SELECT supplemental_log_data_pk AS PK FROM v$database`);
      pdbPk = pdbRows[0]?.PK || 'NO';
    } catch (e) { pdbPk = 'ERROR'; }

    const cdbLabel = `CDB: ${cdbPk}`;
    const pdbLabel = `PDB: ${pdbPk}`;
    const valueStr = `${cdbLabel} | ${pdbLabel}`;

    if (cdbPk === 'YES') {
      return { status: 'pass', value: valueStr, detail: 'PK supplemental logging set at CDB level — applies to all PDBs including this one.' };
    }
    if (pdbPk === 'YES') {
      return { status: 'warn', value: valueStr, detail: 'PK supplemental logging is set at PDB level only — this works for OJET, but setting it at CDB level (connected to CDB$ROOT) is recommended for consistency. Run connected to CDB$ROOT: ALTER DATABASE ADD SUPPLEMENTAL LOG DATA PRIMARY KEY COLUMNS;' };
    }
    if (cdbMin === 'YES') {
      return { status: 'warn', value: `${valueStr} | MIN: YES`, detail: 'PK supplemental logging is NOT enabled at CDB or PDB level. MIN supplemental logging is active — Oracle uses the best available key (PK constraint if exists, else unique index, else all columns). For tables without a formal PK constraint, run connected to the PDB (AFLPRD): ALTER DATABASE ADD SUPPLEMENTAL LOG DATA PRIMARY KEY COLUMNS;' };
    }
    return { status: 'fail', value: valueStr, detail: 'No PK supplemental logging at CDB or PDB level. Run connected to the PDB: ALTER DATABASE ADD SUPPLEMENTAL LOG DATA; and ALTER DATABASE ADD SUPPLEMENTAL LOG DATA PRIMARY KEY COLUMNS;' };
  }));

  // NEW: explicit supplemental log groups count (table-level) — queries PDB
  tasks.push(check('suplog_groups', 'Explicit table-level supplemental log groups (dba_log_groups)', 'oracle', async () => {
    const rows = await runQuery(primaryPdb,
      `SELECT COUNT(DISTINCT owner || '.' || table_name) AS CNT FROM dba_log_groups`);
    const cnt = Number(rows[0]?.CNT || 0);
    if (cnt === 0) return { status: 'warn', value: '0 explicit groups', detail: 'No tables have explicit supplemental log groups defined via ALTER TABLE ... ADD SUPPLEMENTAL LOG DATA. This is only required for tables that have no PRIMARY KEY and no UNIQUE NOT NULL constraint. For all-columns logging on those tables: ALTER TABLE owner.table ADD SUPPLEMENTAL LOG DATA (ALL) COLUMNS;' };
    return { status: 'pass', value: `${cnt} table(s) with explicit log groups` };
  }));

  // In downstream topology the Capture (and Streams Pool) lives on the Downstream DB / CDB$ROOT
  const streamsPoolDb       = (isDownstream && downstreamDb) ? downstreamCdb : primaryCdb;
  const streamsPoolLabel    = isDownstream ? 'Streams Pool configured' : 'Streams Pool configured';
  const streamsPoolCategory = isDownstream ? 'downstream' : 'oracle';
  tasks.push(check('streams_pool', streamsPoolLabel, streamsPoolCategory, async () => {
    const rows = await runQuery(streamsPoolDb, `SELECT value FROM v$parameter WHERE name = 'streams_pool_size'`);
    const val = Number(rows[0]?.VALUE || 0);
    const mb  = Math.round(val / 1024 / 1024);
    if (val === 0) return { status: 'fail', value: '0 MB', detail: 'Run: ALTER SYSTEM SET STREAMS_POOL_SIZE = 512M SCOPE=BOTH; (minimum recommended: 512MB)' };
    if (mb < 256) return { status: 'warn', value: `${mb} MB`, detail: `${mb}MB may be too low. Consider: ALTER SYSTEM SET STREAMS_POOL_SIZE = 512M SCOPE=BOTH;` };
    return { status: 'pass', value: `${mb} MB` };
  }));

  tasks.push(check('max_sga_size', 'APPLY MAX_SGA_SIZE vs STREAMS_POOL_SIZE ratio', streamsPoolCategory, async () => {
    const poolRows = await runQuery(streamsPoolDb, `SELECT value FROM v$parameter WHERE name = 'streams_pool_size'`);
    const poolMB = Math.round(Number(poolRows[0]?.VALUE || 0) / 1024 / 1024);

    const maxSgaRows = await runQuery(streamsPoolDb,
      rowLimit(`SELECT value AS PARAMETER_VALUE FROM dba_apply_parameters WHERE parameter = 'MAX_SGA_SIZE' AND set_by_user = 'YES'`, 1, legacy));

    if (maxSgaRows.length === 0 || !maxSgaRows[0]?.PARAMETER_VALUE) {
      return { status: 'warn', value: 'MAX_SGA_SIZE not set (INFINITE)',
               detail: `MAX_SGA_SIZE is not explicitly configured — Oracle will attempt to use all available Streams Pool. This is the leading cause of spill-to-disk on large transactions. Set it in OJetConfig in the Striim TQL: {"APPLY":["MAX_SGA_SIZE:${Math.round(poolMB * 0.80)}"]} (recommended: 80% of STREAMS_POOL_SIZE = ${poolMB} MB).` };
    }

    const maxSga = Number(maxSgaRows[0].PARAMETER_VALUE);
    const recommended = Math.round(poolMB * 0.85);
    const pct = poolMB > 0 ? Math.round((maxSga / poolMB) * 100) : 0;

    if (maxSga > poolMB) {
      return { status: 'fail', value: `MAX_SGA=${maxSga}MB > POOL=${poolMB}MB`,
               detail: `MAX_SGA_SIZE exceeds STREAMS_POOL_SIZE — spill-to-disk is guaranteed on any non-trivial transaction. Either increase STREAMS_POOL_SIZE to ≥ ${Math.ceil(maxSga / 0.85)}MB, or reduce MAX_SGA_SIZE to ≤ ${recommended}MB in OJetConfig.` };
    }
    if (maxSga > recommended) {
      return { status: 'warn', value: `MAX_SGA=${maxSga}MB (${pct}% of ${poolMB}MB pool)`,
               detail: `MAX_SGA_SIZE > 85% of STREAMS_POOL_SIZE — less than 15% headroom remains for capture overhead and LogMiner. Recommended: MAX_SGA_SIZE ≤ ${recommended}MB.` };
    }
    return { status: 'pass', value: `MAX_SGA=${maxSga}MB (${pct}% of ${poolMB}MB pool)` };
  }));

  tasks.push(check('oracle_version', 'Oracle version — DB version vs Compatible parameter', 'oracle', async () => {
    const [compatRows, versionRows] = await Promise.all([
      runQuery(primaryCdb, `SELECT value FROM v$parameter WHERE name = 'compatible'`),
      runQuery(primaryCdb, `SELECT version_full AS VERSION FROM v$instance`)
        .catch(() => runQuery(primaryCdb, `SELECT version AS VERSION FROM v$instance`))
    ]);
    const compatible = compatRows[0]?.VALUE || 'UNKNOWN';
    const dbVersion  = versionRows[0]?.VERSION || 'UNKNOWN';
    const parts = compatible.split('.').map(Number);
    const ok = parts[0] > 11 || (parts[0] === 11 && parts[1] >= 2);
    const mismatch = dbVersion !== 'UNKNOWN' && compatible !== 'UNKNOWN' && !dbVersion.startsWith(compatible.split('.').slice(0, 2).join('.'));
    const detail = [
      !ok ? 'Oracle 11.2.0.4+ recommended for XStream stability.' : null,
      mismatch ? `DB version (${dbVersion}) is ahead of compatible (${compatible}). Consider raising compatible to unlock newer XStream features.` : null
    ].filter(Boolean).join('\n') || null;
    return {
      status: ok ? (mismatch ? 'warn' : 'pass') : 'warn',
      value: `DB: ${dbVersion} | compatible: ${compatible}`,
      detail,
      data: [{ PROPERTY: 'DB Version', VALUE: dbVersion }, { PROPERTY: 'compatible parameter', VALUE: compatible }]
    };
  }));

  // Dictionary builds — return full list as data
  tasks.push(check('dict_builds', 'LogMiner dictionary builds available', 'oracle', async () => {
    const rows = await runQuery(primaryCdb,
      rowLimit(`SELECT sequence# as SEQ,
              TO_CHAR(first_change#) as FIRST_SCN,
              TO_CHAR(next_change#)  as NEXT_SCN,
              TO_CHAR(completion_time,'YYYY-MM-DD HH24:MI') as COMPLETED,
              ROUND((SYSDATE - completion_time)*24, 1) as HOURS_AGO,
              dictionary_begin as DICT_BEGIN,
              dictionary_end   as DICT_END,
              status           as STATUS
       FROM v$archived_log
       WHERE standby_dest='NO'
         AND (dictionary_begin='YES' OR dictionary_end='YES')
         AND completion_time > SYSDATE - 30
       ORDER BY sequence# DESC`, 15, legacy));
    if (rows.length === 0)
      return { status: 'fail', value: 'No builds found in last 30 days', detail: 'Run: DBMS_LOGMNR_D.BUILD; followed by DBMS_LOGMNR_D.STORE_IN_REDO_LOGS;', data: [] };
    const latest = rows[0];
    const hrs = Number(latest.HOURS_AGO);
    const status = hrs > 24 ? 'warn' : 'pass';
    const detail = hrs > 24 ? 'Latest build is older than 24h. Consider running a new build.' : null;
    return { status, value: `${rows.length} build(s) — latest ${hrs}h ago`, detail, data: rows };
  }));

  tasks.push(check('apply_errors', 'No apply errors (DBA_APPLY_ERROR)', 'oracle', async () => {
    const rows = await runQuery(primaryCdb, `SELECT COUNT(*) AS CNT FROM dba_apply_error`);
    const cnt = Number(rows[0]?.CNT || 0);
    return cnt === 0
      ? { status: 'pass', value: '0 errors' }
      : { status: 'warn', value: `${cnt} error(s) found`, detail: 'Rows in DBA_APPLY_ERROR indicate transactions that were discarded during delivery. Open the Outbound Server stage card for details.' };
  }));

  // Max instantiation SCN from DBA_CAPTURE_PREPARED_TABLES — query against PDB, not CDB$ROOT
  tasks.push(check('max_inst_scn', 'Max instantiation SCN (prepared tables)', 'oracle', async () => {
    const rows = await runQuery(primaryPdb, `SELECT MAX(SCN) as MAX_SCN FROM DBA_CAPTURE_PREPARED_TABLES`);
    const val = rows[0]?.MAX_SCN;
    if (val === null || val === undefined)
      return { status: 'warn', value: 'No prepared tables found', detail: 'DBA_CAPTURE_PREPARED_TABLES is empty — run DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION for each table before starting the Striim app.' };
    return { status: 'pass', value: `SCN ${val}` };
  }));

  // ── Important Parameters — Primary DB ─────────────────────────────────────
  tasks.push(check('primary_params', 'Important Parameters (Primary DB)', 'oracle', async () => {
    const sql = `SELECT name, value FROM v$parameter
WHERE name IN (
  'db_name','db_unique_name','fal_client','fal_server','standby_file_management',
  'dg_broker_start','sga_target','sga_max_size','shared_pool_size','service_names',
  'log_archive_config','large_pool_size','streams_pool_size',
  'memory_max_target','memory_target','db_cache_size','enable_goldengate_replication'
)
UNION
SELECT name, value FROM v$parameter
WHERE name LIKE 'log_archive_dest_%'
  AND value IS NOT NULL
  AND name NOT LIKE 'log_archive_dest_state_%'
UNION
SELECT 'global_name' AS name, GLOBAL_NAME FROM global_name
ORDER BY name`;
    const rows = await runQuery(primaryCdb, `SELECT name, value FROM v$parameter
      WHERE name IN (
        'db_name','db_unique_name','fal_client','fal_server','standby_file_management',
        'dg_broker_start','sga_target','sga_max_size','shared_pool_size','service_names',
        'log_archive_config','large_pool_size','streams_pool_size',
        'memory_max_target','memory_target','db_cache_size','enable_goldengate_replication')
      UNION SELECT name, value FROM v$parameter
        WHERE name LIKE 'log_archive_dest_%' AND value IS NOT NULL AND name NOT LIKE 'log_archive_dest_state_%'
      UNION SELECT 'global_name' AS name, GLOBAL_NAME FROM global_name
      ORDER BY name`);
    const pm = {};
    rows.forEach(r => { pm[(r.NAME || '').toLowerCase()] = r.VALUE || ''; });
    const issues = [];
    let status = 'pass';
    if ((pm['enable_goldengate_replication'] || '').toUpperCase() !== 'TRUE') {
      issues.push('enable_goldengate_replication ≠ TRUE — XStream Out will not start.\nFix: ALTER SYSTEM SET ENABLE_GOLDENGATE_REPLICATION=TRUE SCOPE=BOTH;');
      status = 'fail';
    }
    if (!isDownstream && Number(pm['streams_pool_size'] || 0) === 0) {
      issues.push('streams_pool_size = 0 — Oracle auto-tunes; set explicitly ≥ 1G.\nFix: ALTER SYSTEM SET STREAMS_POOL_SIZE=2G SCOPE=BOTH;');
      if (status !== 'fail') status = 'warn';
    }
    if (Number(pm['memory_target'] || 0) > 0) {
      issues.push('memory_target > 0 — AMM is incompatible with XStream Out Streams Pool. Set memory_target=0 and use SGA_TARGET instead.');
      if (status !== 'fail') status = 'warn';
    }
    const value = status === 'pass'
      ? `${rows.length} parameters — all critical OK`
      : issues[0].split('\n')[0];
    return { status, value, detail: issues.join('\n\n') || null,
             data: rows.map(r => ({ NAME: r.NAME, VALUE: r.VALUE || '(not set)' })), sql };
  }));

  // ── Open transactions check ────────────────────────────────────────────────
  // Open transactions only matter when they are old: a long-running one pins REQUIRED_CHECKPOINT_SCN
  // and forces Oracle to retain archive logs. Recent ones are normal workload.
  const OPEN_TXN_WARN_MINUTES = 60;
  tasks.push(check('open_transactions', 'Long-running open transactions', 'oracle', async () => {
    const rows = await runQuery(primaryCdb,
      `SELECT COUNT(*) AS CNT,
              TO_CHAR(MIN(TO_DATE(start_time,'MM/DD/YY HH24:MI:SS')),'YYYY-MM-DD HH24:MI') AS OLDEST_START,
              ROUND((SYSDATE - MIN(TO_DATE(start_time,'MM/DD/YY HH24:MI:SS'))) * 24 * 60) AS OLDEST_AGE_MIN
       FROM   gv$transaction`);
    const cnt = Number(rows[0]?.CNT || 0);
    if (cnt === 0) return { status: 'pass', value: '0 open transactions' };

    const oldest  = rows[0]?.OLDEST_START;
    const ageMin  = Number(rows[0]?.OLDEST_AGE_MIN || 0);
    const summary = `${cnt} open transaction(s) — oldest started ${oldest}`;
    if (ageMin <= OPEN_TXN_WARN_MINUTES) {
      return { status: 'pass', value: `${summary} (within threshold)` };
    }
    const hours = (ageMin / 60).toFixed(1);
    return {
      status: 'warn',
      value: `${summary} (${hours}h open, limit ${OPEN_TXN_WARN_MINUTES} min)`,
      detail: `The oldest open transaction has been open for ${hours}h (limit ${OPEN_TXN_WARN_MINUTES} minutes). Open transactions pin the capture REQUIRED_CHECKPOINT_SCN, forcing Oracle to retain archive logs. Investigate and commit or rollback long-running transactions (see the Transactions stage).`
    };
  }));

  // ── Oracle patch level (Primary) ──────────────────────────────────────────
  tasks.push(check('patch_info', 'Oracle patches installed (Primary DB)', 'oracle', async () => {
    const sql = `SELECT PATCH_ID, PATCH_TYPE, ACTION, STATUS,
                        TO_CHAR(ACTION_TIME, 'YYYY-MM-DD') AS APPLIED,
                        SUBSTR(DESCRIPTION, 1, 80) AS DESCRIPTION
                 FROM (SELECT patch_id, patch_type, action, status, action_time, description
                       FROM dba_registry_sqlpatch
                       ORDER BY action_time DESC)
                 WHERE ROWNUM <= 20`;
    const rows = await runQuery(primaryCdb, sql);
    if (rows.length === 0)
      return { status: 'warn', value: 'No patches found', detail: 'Database may be on base release with no patches applied, or user lacks SELECT privilege on dba_registry_sqlpatch.' };
    const latest = rows[0];
    return {
      status: 'pass',
      value: `${rows.length} patch(es) — latest: ${latest.APPLIED} – ${(latest.DESCRIPTION || '').substring(0, 60)}`,
      data: rows, sql
    };
  }));

  // ── Downstream checks ─────────────────────────────────────────────────────
  if (isDownstream && downstreamDb) {
    tasks.push(check('downstream_version', 'Oracle version — DB version vs Compatible parameter', 'downstream', async () => {
      const [compatRows, versionRows] = await Promise.all([
        runQuery(downstreamCdb, `SELECT value FROM v$parameter WHERE name = 'compatible'`),
        runQuery(downstreamCdb, `SELECT version_full AS VERSION FROM v$instance`)
          .catch(() => runQuery(downstreamCdb, `SELECT version AS VERSION FROM v$instance`))
      ]);
      const compatible = compatRows[0]?.VALUE || 'UNKNOWN';
      const dbVersion  = versionRows[0]?.VERSION || 'UNKNOWN';
      const parts = compatible.split('.').map(Number);
      const ok = parts[0] > 11 || (parts[0] === 11 && parts[1] >= 2);
      const mismatch = dbVersion !== 'UNKNOWN' && compatible !== 'UNKNOWN' && !dbVersion.startsWith(compatible.split('.').slice(0, 2).join('.'));
      const detail = [
        !ok ? 'Oracle 11.2.0.4+ recommended for XStream stability.' : null,
        mismatch ? `DB version (${dbVersion}) is ahead of compatible (${compatible}). Consider raising compatible to unlock newer XStream features.` : null
      ].filter(Boolean).join('\n') || null;
      return {
        status: ok ? (mismatch ? 'warn' : 'pass') : 'warn',
        value: `DB: ${dbVersion} | compatible: ${compatible}`,
        detail,
        data: [{ PROPERTY: 'DB Version', VALUE: dbVersion }, { PROPERTY: 'compatible parameter', VALUE: compatible }]
      };
    }));

    tasks.push(check('redo_shipping', 'Redo log shipping active', 'downstream', async () => {
      const rows = await runQuery(downstreamCdb, `SELECT COUNT(*) as CNT FROM DBA_REGISTERED_ARCHIVED_LOG`);
      const cnt = Number(rows[0]?.CNT || 0);
      return cnt === 0
        ? { status: 'fail', value: 'No logs registered', detail: 'Downstream DB has no registered archive logs. Check v$archive_dest_status on Primary.' }
        : { status: 'pass', value: `${cnt} log(s) registered` };
    }));

    tasks.push(check('downstream_params', 'Important Parameters (Downstream DB)', 'downstream', async () => {
      const sql = `SELECT name, value FROM v$parameter
WHERE name IN (
  'db_name','db_unique_name','fal_client','fal_server','standby_file_management',
  'dg_broker_start','sga_target','sga_max_size','shared_pool_size','service_names',
  'log_archive_config','large_pool_size','streams_pool_size',
  'memory_max_target','memory_target','db_cache_size','enable_goldengate_replication'
)
UNION
SELECT name, value FROM v$parameter
WHERE name LIKE 'log_archive_dest_%'
  AND value IS NOT NULL
  AND name NOT LIKE 'log_archive_dest_state_%'
UNION
SELECT 'global_name' AS name, GLOBAL_NAME FROM global_name
ORDER BY name`;
      const rows = await runQuery(downstreamCdb, `SELECT name, value FROM v$parameter
        WHERE name IN (
          'db_name','db_unique_name','fal_client','fal_server','standby_file_management',
          'dg_broker_start','sga_target','sga_max_size','shared_pool_size','service_names',
          'log_archive_config','large_pool_size','streams_pool_size',
          'memory_max_target','memory_target','db_cache_size','enable_goldengate_replication')
        UNION SELECT name, value FROM v$parameter
          WHERE name LIKE 'log_archive_dest_%' AND value IS NOT NULL AND name NOT LIKE 'log_archive_dest_state_%'
        UNION SELECT 'global_name' AS name, GLOBAL_NAME FROM global_name
        ORDER BY name`);
      const pm = {};
      rows.forEach(r => { pm[(r.NAME || '').toLowerCase()] = r.VALUE || ''; });
      const issues = [];
      let status = 'pass';
      if ((pm['enable_goldengate_replication'] || '').toUpperCase() !== 'TRUE') {
        issues.push('enable_goldengate_replication ≠ TRUE — Downstream Capture will not work.\nFix: ALTER SYSTEM SET ENABLE_GOLDENGATE_REPLICATION=TRUE SCOPE=BOTH;');
        status = 'fail';
      }
      if (Number(pm['streams_pool_size'] || 0) === 0) {
        issues.push('streams_pool_size = 0 — set explicitly ≥ 1G on Downstream.\nFix: ALTER SYSTEM SET STREAMS_POOL_SIZE=2G SCOPE=BOTH;');
        if (status !== 'fail') status = 'warn';
      }
      if (Number(pm['memory_target'] || 0) > 0) {
        issues.push('memory_target > 0 — AMM incompatible with Streams Pool on Downstream. Set memory_target=0.');
        if (status !== 'fail') status = 'warn';
      }
      if (!pm['fal_server']) {
        issues.push('fal_server not set — Downstream cannot request missing archive logs from Primary. Gap recovery will fail (ORA-01291).');
        if (status !== 'fail') status = 'warn';
      }
      const value = status === 'pass'
        ? `${rows.length} parameters — all critical OK`
        : issues[0].split('\n')[0];
      return { status, value, detail: issues.join('\n\n') || null,
               data: rows.map(r => ({ NAME: r.NAME, VALUE: r.VALUE || '(not set)' })), sql };
    }));

    tasks.push(check('patch_info_downstream', 'Oracle patches installed (Downstream DB)', 'downstream', async () => {
      const sql = `SELECT PATCH_ID, PATCH_TYPE, ACTION, STATUS,
                          TO_CHAR(ACTION_TIME, 'YYYY-MM-DD') AS APPLIED,
                          SUBSTR(DESCRIPTION, 1, 80) AS DESCRIPTION
                   FROM (SELECT patch_id, patch_type, action, status, action_time, description
                         FROM dba_registry_sqlpatch
                         ORDER BY action_time DESC)
                   WHERE ROWNUM <= 20`;
      const rows = await runQuery(downstreamCdb, sql);
      if (rows.length === 0)
        return { status: 'warn', value: 'No patches found', detail: 'Database may be on base release with no patches applied, or user lacks SELECT privilege on dba_registry_sqlpatch.' };
      const latest = rows[0];
      return {
        status: 'pass',
        value: `${rows.length} patch(es) — latest: ${latest.APPLIED} – ${(latest.DESCRIPTION || '').substring(0, 60)}`,
        data: rows, sql
      };
    }));

  }

  // ── Configuration checks ported from the XStream Support Framework ─────────
  // FORCE LOGGING depends on the redo source (always Primary). The XStream administrator, AQ_TM_PROCESSES
  // and rule checks run where the capture lives: Primary, or Downstream in a downstream topology.
  const isCdbPrimary = !!(primaryDb?.cdbMode && primaryDb?.cdbSid);

  tasks.push(check('force_logging', 'Database in FORCE LOGGING mode', 'oracle', async () => {
    const sql = `SELECT force_logging AS FL FROM v$database`;
    const cdbFl = (await runQuery(primaryCdb, sql))[0]?.FL || 'NO';
    let pdbFl = null;
    if (isCdbPrimary) {
      try { pdbFl = (await runQuery(primaryPdb, sql))[0]?.FL || 'NO'; } catch (e) { pdbFl = 'UNKNOWN'; }
    }
    const value = isCdbPrimary ? `CDB: ${cdbFl} | PDB: ${pdbFl}` : cdbFl;
    // FORCE LOGGING at the CDB root covers every PDB; at PDB level it covers that PDB
    if (cdbFl === 'YES' || pdbFl === 'YES') return { status: 'pass', value };
    return {
      status: 'warn', value,
      detail: 'NOLOGGING operations (direct-path loads, CREATE TABLE ... NOLOGGING, etc.) do not write redo, so XStream/LogMiner cannot capture those changes and the target diverges silently.\n' +
              'Fix: ALTER DATABASE FORCE LOGGING;   (CDB: connected to CDB$ROOT, or from 12.2 ALTER PLUGGABLE DATABASE ENABLE FORCE LOGGING; in the PDB)'
    };
  }));

  const capHost = (isDownstream && downstreamDb)
    ? { label: 'Downstream', cdb: downstreamCdb, pdb: downstreamDb, category: 'downstream', sfx: '_downstream', isCdb: !!(downstreamDb?.cdbMode && downstreamDb?.cdbSid) }
    : { label: 'Primary',    cdb: primaryCdb,    pdb: primaryPdb,  category: 'oracle',     sfx: '',            isCdb: isCdbPrimary };

  tasks.push(check(`xstream_admin${capHost.sfx}`, `XStream administrator user exists (${capHost.label})`, capHost.category, async () => {
    const sql = `SELECT * FROM dba_xstream_administrator ORDER BY username`;
    const rows = await runQuery(capHost.cdb, sql);
    if (capHost.isCdb) {
      // Local (PDB-level) administrators are only visible from inside the PDB
      try {
        const pdbRows = await runQuery(capHost.pdb, sql);
        const known = new Set(rows.map(r => r.USERNAME));
        pdbRows.forEach(r => { if (!known.has(r.USERNAME)) rows.push(r); });
      } catch (e) { /* PDB not reachable: keep the root result */ }
    }
    if (rows.length === 0) {
      return {
        status: 'fail', value: 'No XStream administrator', sql,
        detail: 'DBA_XSTREAM_ADMINISTRATOR is empty: no user has been granted XStream administrator privileges, so the OJET reader user cannot create or manage the capture/outbound server.\n' +
                'Fix (as SYS): EXEC DBMS_XSTREAM_AUTH.GRANT_ADMIN_PRIVILEGE(grantee => \'<user>\', privilege_type => \'CAPTURE\', grant_select_privileges => TRUE);   (in a CDB add container => \'ALL\' for a common user)'
      };
    }
    const names = [...new Set(rows.map(r => r.USERNAME))];
    return { status: 'pass', value: `${names.length} administrator(s): ${names.slice(0, 5).join(', ')}${names.length > 5 ? ', …' : ''}`, data: rows, sql };
  }));

  tasks.push(check(`aq_tm_processes${capHost.sfx}`, `AQ_TM_PROCESSES auto-tuning not disabled (${capHost.label})`, capHost.category, async () => {
    const sql = `SELECT value AS V, isdefault AS D, ismodified AS M FROM v$parameter WHERE name = 'aq_tm_processes'`;
    const r = (await runQuery(capHost.cdb, sql))[0];
    if (!r) return { status: 'pass', value: 'parameter not exposed (auto-tuned)', sql };
    // Explicitly set to 0 (not the default, or modified at runtime) disables the queue monitor
    const explicitZero = String(r.V) === '0' && (r.D === 'FALSE' || (r.M && r.M !== 'FALSE'));
    return explicitZero
      ? { status: 'fail', value: 'explicitly set to 0', sql,
          detail: 'AQ_TM_PROCESSES = 0 was set explicitly, which disables the queue monitor (QMNC/Qnnn). Streams/XStream queues are then not maintained and capture or outbound can stall.\n' +
                  'Fix: ALTER SYSTEM RESET aq_tm_processes SCOPE=SPFILE SID=\'*\'; (auto-tuning, takes effect after restart) or set it to a value ≥ 1.' }
      : { status: 'pass', value: `${r.V}${r.D === 'TRUE' ? ' (default)' : ''}`, sql };
  }));

  tasks.push(check(`overlapping_rules${capHost.sfx}`, `No overlapping XStream rules (${capHost.label})`, capHost.category, async () => {
    const sql = rowLimit(`SELECT a.streams_name AS STREAMS_NAME, a.streams_type AS STREAMS_TYPE, a.rule_type AS RULE_TYPE,
       a.rule_owner || '.' || a.rule_name AS RULE_A, a.streams_rule_type AS TYPE_A,
       b.rule_owner || '.' || b.rule_name AS RULE_B, b.streams_rule_type AS TYPE_B,
       a.schema_name AS SCHEMA_NAME, a.object_name AS OBJECT_NAME
FROM dba_xstream_rules a, dba_xstream_rules b
WHERE a.rule_set_owner = b.rule_set_owner
  AND a.rule_set_name  = b.rule_set_name
  AND a.streams_name   = b.streams_name
  AND a.streams_type   = b.streams_type
  AND a.rule_type      = b.rule_type
  AND (a.rule_owner < b.rule_owner OR (a.rule_owner = b.rule_owner AND a.rule_name < b.rule_name))
  AND (
        (a.streams_rule_type = 'GLOBAL' AND b.schema_name = a.schema_name)
     OR (b.streams_rule_type = 'GLOBAL' AND a.schema_name = b.schema_name)
     OR (a.streams_rule_type = 'SCHEMA' AND b.streams_rule_type = 'TABLE'  AND a.schema_name = b.schema_name)
     OR (b.streams_rule_type = 'SCHEMA' AND a.streams_rule_type = 'TABLE'  AND b.schema_name = a.schema_name)
     OR (a.streams_rule_type = 'TABLE'  AND b.streams_rule_type = 'TABLE'  AND a.schema_name = b.schema_name AND a.object_name = b.object_name)
     OR (a.streams_rule_type = 'SCHEMA' AND b.streams_rule_type = 'SCHEMA' AND a.schema_name = b.schema_name)
  )
ORDER BY a.streams_name, a.rule_owner, a.rule_name`, 50, !!(capHost.pdb?.legacyMode));
    const rows = await runQuery(capHost.cdb, sql);
    return rows.length === 0
      ? { status: 'pass', value: 'No overlapping rules', sql }
      : { status: 'warn', value: `${rows.length}${rows.length >= 50 ? '+' : ''} overlapping rule pair(s)`, data: rows, sql,
          detail: 'Two rules of the same rule set cover the same schema or table (for example a SCHEMA rule plus a TABLE rule in that schema). Changes can be evaluated twice or filtered unexpectedly; review the pairs listed and keep only the rules you need.' };
  }));

  await Promise.all(tasks);

  // ── Per-table checks (supplemental logging + instantiation) ───────────────
  const tables = parseTableList(tableList);
  if (tables.length > 0) {
    // Build safe IN list for queries
    const schemaTablePairs = tables.map(t => t.schema ? `'${t.schema}.${t.table}'` : null).filter(Boolean);
    const tableNamesOnly   = tables.filter(t => !t.schema).map(t => `'${t.table}'`);

    // Check database-level PK supplemental logging — covers all tables without individual log groups
    let dbLevelPkSuplog = false;
    try {
      // Check CDB level first, then PDB level
      const cdbSupRows = await runQuery(primaryCdb, `SELECT supplemental_log_data_pk AS PK FROM v$database`);
      const pdbSupRows = await runQuery(primaryPdb,  `SELECT supplemental_log_data_pk AS PK FROM v$database`);
      dbLevelPkSuplog = cdbSupRows[0]?.PK === 'YES' || pdbSupRows[0]?.PK === 'YES';
    } catch (e) { log.error('DB-level suplog check error:', e.message); }

    // Supplemental log groups (table-level explicit groups)
    let suplogRows = [];
    try {
      const whereClause = [
        schemaTablePairs.length ? `(l.owner || '.' || l.table_name) IN (${schemaTablePairs.join(',')})` : null,
        tableNamesOnly.length   ? `l.table_name IN (${tableNamesOnly.join(',')})` : null,
      ].filter(Boolean).join(' OR ');
      suplogRows = await runQuery(primaryPdb,
        `SELECT l.owner, l.table_name, l.log_group_name, l.log_group_type, l.always
         FROM dba_log_groups l
         WHERE ${whereClause}
         ORDER BY l.owner, l.table_name`);
    } catch (e) { log.error('Supplemental log check error:', e.message); }

    // Prepared tables (instantiation) — correct columns: TABLE_OWNER, SCN
    let instRows = [];
    try {
      const whereClause = [
        schemaTablePairs.length ? `(table_owner || '.' || table_name) IN (${schemaTablePairs.join(',')})` : null,
        tableNamesOnly.length   ? `table_name IN (${tableNamesOnly.join(',')})` : null,
      ].filter(Boolean).join(' OR ');
      instRows = await runQuery(primaryPdb,
        `SELECT table_owner as OWNER, table_name,
                TO_CHAR(scn) as INST_SCN,
                TO_CHAR(timestamp, 'YYYY-MM-DD HH24:MI:SS') as INST_TIME
         FROM dba_capture_prepared_tables
         WHERE ${whereClause}
         ORDER BY scn DESC`);
    } catch (e) { log.error('Instantiation check error:', e.message); }

    // Build per-table result
    const tableResults = tables.map(t => {
      const key = t.schema ? `${t.schema}.${t.table}` : t.table;
      const supLogs = suplogRows.filter(r =>
        (t.schema ? r.OWNER === t.schema : true) && r.TABLE_NAME === t.table
      );
      const instRow = instRows.find(r =>
        r.TABLE_NAME === t.table && (t.schema ? r.OWNER === t.schema : true)
      );
      const hasPkLog  = supLogs.some(r => r.LOG_GROUP_TYPE?.includes('PRIMARY KEY'));
      const hasAnyLog = supLogs.length > 0;
      // Database-level PK suplog covers all tables — treat as equivalent to a table-level PK log group
      const coveredByDbLevel = !hasAnyLog && dbLevelPkSuplog;
      const isInstantiated = !!instRow;

      // Supplemental logging value
      let suplogValue = 'NO';
      if (coveredByDbLevel) {
        suplogValue = 'YES — DB-level PK';
      } else if (hasAnyLog) {
        suplogValue = hasPkLog ? 'YES — PK' : `YES — ${supLogs.map(r => r.LOG_GROUP_TYPE || 'CUSTOM').join(', ')}`;
      }

      let _status = 'pass';
      const notes = [];
      if (!hasAnyLog && !coveredByDbLevel) { _status = 'fail'; notes.push('No supplemental log group found'); }
      else if (hasAnyLog && !hasPkLog)     { _status = 'warn'; notes.push('PK log group recommended for OJET'); }
      if (!isInstantiated) { _status = 'fail'; notes.push('PREPARE_TABLE_INSTANTIATION not run'); }

      return {
        STATUS:       _status === 'pass' ? '✅' : _status === 'warn' ? '⚠️' : '❌',
        TABLE:        key,
        SUPLOG:       suplogValue,
        INSTANTIATED: isInstantiated ? `YES (SCN ${instRow.INST_SCN})` : 'NO',
        INST_TIME:    isInstantiated ? (instRow.INST_TIME || '—') : '—',
        NOTES:        notes.join(' | ') || '—',
        _status,
      };
    });

    const failCount = tableResults.filter(r => r._status === 'fail').length;
    const warnCount = tableResults.filter(r => r._status === 'warn').length;
    const tableStatus = failCount > 0 ? 'fail' : warnCount > 0 ? 'warn' : 'pass';
    const tableDetail = failCount > 0
      ? `${failCount} table(s) missing supplemental logging or instantiation. Run DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION and ADD SUPPLEMENTAL LOG DATA for affected tables.`
      : warnCount > 0 ? `${warnCount} table(s) have supplemental logging but without PK log group — recommended for OJET.` : null;
    // Strip internal _status before sending to client
    const tableResultsClean = tableResults.map(({ _status: _s, ...rest }) => rest);

    const passedCount = tableResults.filter(r => r._status === 'pass').length;
    log.info(`Table checks: ${passedCount}/${tables.length} passed, ${failCount} failed, ${warnCount} warned`);
    checks.push({
      id: 'table_checks',
      label: `Table readiness (${tables.length} table${tables.length > 1 ? 's' : ''})`,
      category: 'tables',
      status: tableStatus,
      value: `${passedCount}/${tables.length} fully configured`,
      detail: tableDetail || `${passedCount} of ${tables.length} tables ready for OJET capture`,
      data: tableResultsClean,
    });
  }

  const passed  = checks.filter(c => c.status === 'pass').length;
  const failed  = checks.filter(c => c.status === 'fail').length;
  const warned  = checks.filter(c => c.status === 'warn').length;
  const errored = checks.filter(c => c.status === 'error').length;

  res.json({ checks, passed, failed, warned, errored, total: checks.length, timestamp: new Date().toISOString() });
  } catch (outerErr) {
    log.error('Validate handler error:', outerErr.message);
    res.status(500).json({ message: outerErr.message });
  }
});

// ─── Trx Analyzer ────────────────────────────────────────────────────────────

app.post('/api/trx-analyzer/analyze', async (req, res) => {
  const { primaryDb, tableOwner, tableName } = req.body;

  if (!primaryDb?.host || !primaryDb?.sid) {
    return res.status(400).json({ error: 'Primary DB connection is required' });
  }
  if (!tableOwner || !isValidOracleIdentifier(tableOwner) ||
      !tableName  || !isValidOracleIdentifier(tableName)) {
    return res.status(400).json({ error: 'Invalid table owner or table name' });
  }

  const fqt = `"${tableOwner.toUpperCase()}"."${tableName.toUpperCase()}"`;
  const db  = primaryDb;

  try {
    const [q1, q2, q3, q4, q5, q6, q7] = await Promise.allSettled([

      // Q1: Top 10 transactions by LCR count
      runQuery(db, `
        SELECT TxnID, COUNT(*) AS LCR_COUNT
        FROM ${fqt}
        WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
        GROUP BY TxnID
        ORDER BY LCR_COUNT DESC
        FETCH FIRST 10 ROWS ONLY
      `),

      // Q2: Top 15 tables — total LCRs, txn count, peak single-txn volume
      runQuery(db, `
        SELECT EntityName AS TABLE_NAME,
               COUNT(*) AS TOTAL_LCRS,
               COUNT(DISTINCT TxnID) AS TXN_COUNT,
               ROUND(COUNT(*) / NULLIF(COUNT(DISTINCT TxnID), 0), 1) AS AVG_LCRS_PER_TXN,
               MAX(cnt) AS PEAK_IN_SINGLE_TXN
        FROM (
          SELECT EntityName, TxnID, COUNT(*) AS cnt
          FROM ${fqt}
          WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
            AND EntityName IS NOT NULL
          GROUP BY EntityName, TxnID
        )
        GROUP BY EntityName
        ORDER BY TOTAL_LCRS DESC
        FETCH FIRST 15 ROWS ONLY
      `),

      // Q3: DML type breakdown
      runQuery(db, `
        SELECT OperationName, COUNT(*) AS OPERATION_COUNT
        FROM ${fqt}
        GROUP BY OperationName
        ORDER BY OPERATION_COUNT DESC
      `),

      // Q4: Duration of top 3 transactions
      runQuery(db, `
        WITH top_txns AS (
          SELECT TxnID, COUNT(*) AS LCR_COUNT
          FROM ${fqt}
          WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
          GROUP BY TxnID
          ORDER BY LCR_COUNT DESC
          FETCH FIRST 3 ROWS ONLY
        )
        SELECT t.TxnID, t.LCR_COUNT,
               MIN(m.TimeStamp) AS START_TS, MAX(m.COMMIT_TIMESTAMP) AS END_TS
        FROM top_txns t
        JOIN ${fqt} m ON m.TxnID = t.TxnID
        GROUP BY t.TxnID, t.LCR_COUNT
        ORDER BY t.LCR_COUNT DESC
      `),

      // Q5: Average row size from SQLRedoLength (may not exist on all table variants)
      runQuery(db, `
        SELECT
          ROUND(AVG(TO_NUMBER(REGEXP_SUBSTR(SQLRedoLength, '^\\d+'))), 0) AS AVG_ROW_BYTES,
          ROUND(MAX(TO_NUMBER(REGEXP_SUBSTR(SQLRedoLength, '^\\d+'))), 0) AS MAX_ROW_BYTES,
          COUNT(*) AS TOTAL_OPS
        FROM ${fqt}
        WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
          AND SQLRedoLength IS NOT NULL
          AND REGEXP_LIKE(SQLRedoLength, '^\\d+')
      `),

      // Q6: Transaction size distribution histogram
      runQuery(db, `
        SELECT SIZE_BUCKET, MIN_LCR, COUNT(*) AS TXN_COUNT,
               ROUND(COUNT(*) * 100 / SUM(COUNT(*)) OVER (), 1) AS PCT
        FROM (
          SELECT TxnID, lcr_count,
                 CASE
                   WHEN lcr_count < 1000    THEN '1 - 999'
                   WHEN lcr_count < 10000   THEN '1,000 - 9,999'
                   WHEN lcr_count < 100000  THEN '10,000 - 99,999'
                   WHEN lcr_count < 1000000 THEN '100,000 - 999,999'
                   ELSE '1,000,000+'
                 END AS SIZE_BUCKET,
                 CASE
                   WHEN lcr_count < 1000    THEN 1
                   WHEN lcr_count < 10000   THEN 1000
                   WHEN lcr_count < 100000  THEN 10000
                   WHEN lcr_count < 1000000 THEN 100000
                   ELSE 1000000
                 END AS MIN_LCR
          FROM (
            SELECT TxnID, COUNT(*) AS lcr_count
            FROM ${fqt}
            WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
            GROUP BY TxnID
          )
        )
        GROUP BY SIZE_BUCKET, MIN_LCR
        ORDER BY MIN_LCR
      `),

      // Q7: Dataset summary statistics
      runQuery(db, `
        SELECT
          COUNT(*)                                                                     AS TOTAL_ROWS,
          COUNT(DISTINCT TxnID)                                                        AS TOTAL_TRANSACTIONS,
          COUNT(CASE WHEN OperationName NOT IN ('BEGIN','COMMIT') THEN 1 END)          AS TOTAL_DMLS,
          ROUND(COUNT(CASE WHEN OperationName NOT IN ('BEGIN','COMMIT') THEN 1 END) /
                NULLIF(COUNT(DISTINCT TxnID), 0), 1)                                  AS AVG_LCRS_PER_TXN,
          COUNT(DISTINCT EntityName)                                                   AS DISTINCT_TABLES
        FROM ${fqt}
      `)
    ]);

    const topTxns      = q1.status === 'fulfilled' ? q1.value : [];
    const topTables    = q2.status === 'fulfilled' ? q2.value : [];
    const dmlBreakdown = q3.status === 'fulfilled' ? q3.value : [];
    const txnDuration  = q4.status === 'fulfilled' ? q4.value : [];
    const rowSize      = q5.status === 'fulfilled' ? q5.value : [];
    const histogram    = q6.status === 'fulfilled' ? q6.value : [];
    const datasetStats = q7.status === 'fulfilled' ? q7.value : [];

    // ── Derive sizing inputs ──────────────────────────────────────────────────
    const peakLCR  = Number(topTxns[0]?.LCR_COUNT    || 0);
    const avgBytes = Number(rowSize[0]?.AVG_ROW_BYTES || 500);

    // DML type ratio
    const insertCnt = Number(dmlBreakdown.find(r => r.OPERATIONNAME === 'INSERT')?.OPERATION_COUNT || 0);
    const updateCnt = Number(dmlBreakdown.find(r => r.OPERATIONNAME === 'UPDATE')?.OPERATION_COUNT || 0);
    const deleteCnt = Number(dmlBreakdown.find(r => r.OPERATIONNAME === 'DELETE')?.OPERATION_COUNT || 0);
    const dmlTotal  = insertCnt + updateCnt + deleteCnt;
    let dmlType = 'mixed';
    if (dmlTotal > 0) {
      if (insertCnt / dmlTotal > 0.70) dmlType = 'insert';
      else if (updateCnt / dmlTotal > 0.70) dmlType = 'update';
      else if (deleteCnt / dmlTotal > 0.70) dmlType = 'delete';
    }

    // Transaction duration: parse epoch-ms numbers or ISO strings
    let maxDurationHrs = 0;
    for (const row of txnDuration) {
      const st = row.START_TS, et = row.END_TS;
      let startMs, endMs;
      if (typeof st === 'number' && typeof et === 'number') {
        startMs = st; endMs = et;
      } else if (st && et) {
        startMs = new Date(String(st)).getTime();
        endMs   = new Date(String(et)).getTime();
      }
      if (startMs && endMs && endMs > startMs) {
        const hrs = (endMs - startMs) / 3600000;
        if (hrs > maxDurationHrs) maxDurationHrs = hrs;
      }
    }

    // Mirror SizingCalculator.jsx formulas exactly
    const DML_MULT    = { mixed: 1.3, insert: 1.0, update: 2.0, delete: 0.8 };
    const LCR_OVERHEAD = 400;
    const bytesPerLCR  = (avgBytes * DML_MULT[dmlType]) + LCR_OVERHEAD;
    const rawDataGB    = (peakLCR * bytesPerLCR) / 1e9;
    const streamsMB    = Math.ceil(rawDataGB * 1.1 * 1024);
    const maxSgaMB     = Math.ceil(streamsMB * 0.80);
    const spillCount   = Math.ceil(peakLCR * 1.25);
    const ageLimit     = maxDurationHrs > 0
      ? Math.ceil(maxDurationHrs * 3600 * 1.2)
      : 36000;

    res.json({
      topTxns,
      topTables,
      dmlBreakdown,
      txnDuration,
      rowSize,
      histogram,
      datasetStats,
      sizing: {
        peakLCR,
        avgBytes,
        dmlType,
        insertPct: dmlTotal > 0 ? Math.round(insertCnt / dmlTotal * 100) : 0,
        updatePct: dmlTotal > 0 ? Math.round(updateCnt / dmlTotal * 100) : 0,
        deletePct: dmlTotal > 0 ? Math.round(deleteCnt / dmlTotal * 100) : 0,
        maxDurationHrs: Math.round(maxDurationHrs * 100) / 100,
        bytesPerLCR:  Math.round(bytesPerLCR),
        rawDataGB:    rawDataGB.toFixed(3),
        streamsMB,
        maxSgaMB,
        spillCount,
        ageLimit,
      },
      errors: {
        topTxns:      q1.status === 'rejected' ? q1.reason?.message : null,
        topTables:    q2.status === 'rejected' ? q2.reason?.message : null,
        dmlBreakdown: q3.status === 'rejected' ? q3.reason?.message : null,
        txnDuration:  q4.status === 'rejected' ? q4.reason?.message : null,
        rowSize:      q5.status === 'rejected' ? q5.reason?.message : null,
        histogram:    q6.status === 'rejected' ? q6.reason?.message : null,
        datasetStats: q7.status === 'rejected' ? q7.reason?.message : null,
      }
    });

  } catch (err) {
    log.error('trx-analyzer:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Collect Stats for Support ────────────────────────────────────────────────

function fmtRows(rows) {
  if (!rows || rows.length === 0) return '  (no rows returned)\n';
  const cols = Object.keys(rows[0]);
  const widths = cols.map(c =>
    Math.min(80, Math.max(c.length, ...rows.map(r => String(r[c] ?? '').length)))
  );
  const sep    = '+' + widths.map(w => '-'.repeat(w + 2)).join('+') + '+';
  const header = '| ' + cols.map((c, i) => c.padEnd(widths[i])).join(' | ') + ' |';
  const body   = rows.map(r =>
    '| ' + cols.map((c, i) => String(r[c] ?? '').slice(0, widths[i]).padEnd(widths[i])).join(' | ') + ' |'
  );
  return [sep, header, sep, ...body, sep].join('\n') + '\n';
}

function fmtJson(obj) {
  if (obj === null || obj === undefined) return '  (no data)\n';
  return JSON.stringify(obj, null, 2).split('\n').map(l => '  ' + l).join('\n') + '\n';
}

// Render Striim `mon` output as ASCII table(s). Handles the shapes the tungsten API
// returns (verified against Striim 5.4.0.2):
//   mon;              → output.{striimApplications[], striimClusterNodes[], elasticsearch{}}
//   mon <ns>.<app>    → output dict + output.applicationComponents[]
//   mon <ns>.<comp>   → flat metric dict
//   mon -v <ns>.<x>   → large flat metric dict
function fmtMon(data) {
  const pl = Array.isArray(data) ? (data[0] ?? {}) : data;
  if (!pl || typeof pl !== 'object') return fmtJson(pl);
  if (pl.executionStatus === 'Failure') {
    const msg = pl.failureMessage || pl.exception || 'command failed';
    const first = String(msg).split('\n').map(s => s.trim()).find(Boolean) || 'command failed';
    return `  ${first}\n`;
  }
  const out = pl.output;
  if (out === null || out === undefined) return '  (no data)\n';
  if (typeof out === 'string') return (out.trim() || '(empty)') + '\n';
  if (typeof out !== 'object') return fmtJson(out);

  // Key/value table — collapse multi-line values so the table stays aligned.
  const kv = (obj) => fmtRows(Object.entries(obj)
    .filter(([k]) => k !== 'output')  // nested 'output' is raw striim.server.log noise
    .map(([Field, Value]) => ({
      Field,
      Value: ((Value === null || Value === undefined) ? ''
           : (typeof Value === 'object' ? JSON.stringify(Value) : String(Value)))
           .replace(/\s*\n\s*/g, ' ').trim(),
    })));

  const appRow = (a) => ({
    Name: a.fullName, Type: a.entityType, Status: a.statusChange, Rate: a.rate,
    SourceRate: a.sourceRate, 'CPU%': a.cpuRate, Nodes: a.numServers, Activity: a.latestActivity,
  });

  // mon;  → cluster-wide (applications / cluster nodes + version / elasticsearch)
  if (Array.isArray(out.striimApplications) || Array.isArray(out.striimClusterNodes) || out.elasticsearch) {
    const parts = [];
    if (Array.isArray(out.striimApplications)) {
      parts.push('  Striim Applications');
      parts.push(fmtRows(out.striimApplications.map(a => ({
        Name: a.fullName, Status: a.statusChange, Rate: a.rate, SourceRate: a.sourceRate,
        'CPU%': a.cpuRate, Nodes: a.numServers, Activity: a.latestActivity,
      }))));
    }
    if (Array.isArray(out.striimClusterNodes)) {
      parts.push('  Striim Cluster Nodes');
      parts.push(fmtRows(out.striimClusterNodes.map(n => ({
        Name: n.name, Version: n.version, 'Free Mem': n.freeMemory, 'CPU%': n.cpuRate, Uptime: n.uptime,
      }))));
    }
    if (out.elasticsearch && typeof out.elasticsearch === 'object') {
      parts.push('  ElasticSearch');
      parts.push(kv(out.elasticsearch));
    }
    return parts.join('\n');
  }

  // mon <app>  → summary row + component table
  if (Array.isArray(out.applicationComponents)) {
    return ['  Application', fmtRows([appRow(out)]),
            '  Components',  fmtRows(out.applicationComponents.map(appRow))].join('\n');
  }

  // mon <component> / mon -v  → flat metric dict → Field/Value table
  return kv(out);
}

function blockTitle(title) {
  const bar = '='.repeat(80);
  return `\n${bar}\n${title}\n${bar}\n`;
}

function subTitle(title) {
  return `\n--- ${title} ${'-'.repeat(Math.max(0, 74 - title.length))}\n`;
}

// ── fmtStage: serialize a stage result (health + metrics) into text lines ──
const METRIC_LABELS = {
  archive_logs:        'Archive Logs — Dictionary Builds',
  generation_rate:     'Generation Rate (last 24 h)',
  sequence_gaps:       'Sequence Gaps',
  cleanup_guide:       'Archive Log Cleanup Guide',
  archive_destinations:'Archive Destinations',
  danger_zone:         'ORA-01291 Danger Zone',
  capture:             'Capture Process (DBA_CAPTURE)',
  apply_parameters:    'Apply Parameters',
  logmnr:              'LogMiner Session (V$LOGMNR_SESSION)',
  pool:                'Streams Pool (GV$STREAMS_POOL_STATISTICS)',
  spill_txn:           'Spilled Transactions (DBA_APPLY_SPILL_TXN)',
  sga_parameters:      'SGA / Memory Parameters',
  sysaux:              'SYSAUX Occupants',
  sysaux_objects:      'SYSAUX Objects > 500 MB',
  sysaux_files:        'SYSAUX Datafiles (Autoextend)',
  transactions:        'Large Transactions (> 1000 msgs)',
  long_running:        'Long-Running Open Transactions (> 2 h)',
  outbound_servers:    'Outbound Servers',
  apply_reader:        'Apply Reader (V$XSTREAM_APPLY_READER)',
  apply_errors:        'Apply Errors (DBA_APPLY_ERROR)',
  shipping_status:     'Registered Archive Log Status',
  rfs_processes:       'RFS Processes (V$MANAGED_STANDBY)',
  holes:               'Gaps in Registered Logs',
  alert_log:           'Alert Log Entries (last 48h)',
};

function fmtStage(title, result, skipKeys = []) {
  if (!result) return `${blockTitle(title)}\n  (stage failed to run)\n`;
  const skip = new Set(skipKeys);
  const out = [blockTitle(title)];
  out.push(`  Health  : ${(result.health || 'unknown').toUpperCase()}\n`);
  out.push(`  Summary : ${result.summary || ''}\n`);
  if (result.alerts?.length > 0) {
    out.push(subTitle('Alerts'));
    result.alerts.forEach(a => out.push(`  ⚠  ${a}\n`));
  }
  const metrics = result.metrics || {};
  for (const [key, data] of Object.entries(metrics)) {
    if (skip.has(key)) continue;
    const label = METRIC_LABELS[key] || key.replace(/_/g, ' ');
    if (Array.isArray(data)) {
      out.push(subTitle(label));
      out.push(fmtRows(data));
    } else if (data && typeof data === 'object') {
      const kvRows = Object.entries(data)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k, v]) => ({ KEY: k, VALUE: typeof v === 'object' ? JSON.stringify(v) : String(v) }));
      if (kvRows.length > 0) {
        out.push(subTitle(label));
        out.push(fmtRows(kvRows));
      }
    }
  }
  return out.join('');
}

app.post('/api/collect-stats', async (req, res) => {
  const { primaryDb, downstreamDb, striimConfig, topology } = req.body;

  const now = new Date();
  const p   = n => String(n).padStart(2, '0');
  const filename = `Striim_Support_${p(now.getMonth()+1)}${p(now.getDate())}${String(now.getFullYear()).slice(-2)}_${p(now.getHours())}${p(now.getMinutes())}.txt`;
  const filePath = join(__dirname, '..', filename);
  const ts       = now.toISOString().replace('T', ' ').slice(0, 19);

  const lines  = [];
  const errors = {};

  const safeRun = async (label, fn) => {
    try   { return await fn(); }
    catch (e) { errors[label] = e.message; return null; }
  };

  const isDownstream = topology === 'downstream' && !!(downstreamDb?.host);
  const primaryCdb   = primaryDb  ? resolveCdb(primaryDb)   : null;
  const downstreamCdb= downstreamDb ? resolveCdb(downstreamDb) : null;
  const computeCdb   = isDownstream ? downstreamCdb : primaryCdb;

  // Fetch mining mode early so it can appear in the header.
  // Capture runs on Primary (LOCAL) or Downstream — query the correct DB.
  let rtmMode = null;
  if (primaryCdb || computeCdb) {
    try {
      const rtmRows = await runQuery(computeCdb || primaryCdb,
        `SELECT CASE
                  WHEN c.capture_type = 'LOCAL'                             THEN 'Real-time (Local)'
                  WHEN c.capture_type = 'DOWNSTREAM' AND p.value = 'Y'     THEN 'Real-time (Downstream SRL)'
                  WHEN c.capture_type = 'DOWNSTREAM' AND p.value = 'N'     THEN 'Archived Log Mode'
                  ELSE 'Unknown'
                END AS MINING_MODE
         FROM   dba_capture c
         LEFT JOIN dba_capture_parameters p
                ON c.capture_name = p.capture_name
               AND p.parameter = 'DOWNSTREAM_REAL_TIME_MINE'
         WHERE  c.purpose = 'XStream Out'
         AND    ROWNUM = 1`);
      rtmMode = rtmRows?.[0]?.MINING_MODE ?? null;
    } catch (_) { /* not fatal */ }
  }

  // ── Header ────────────────────────────────────────────────────────────────
  lines.push('='.repeat(80));
  lines.push('STRIIM SUPPORT BUNDLE');
  lines.push(`Generated  : ${ts}`);
  if (primaryDb?.host)
    lines.push(`Primary DB : ${primaryDb.host}:${primaryDb.port}/${primaryDb.sid}  user: ${primaryDb.username}`);
  if (isDownstream && downstreamDb?.host)
    lines.push(`Downstream : ${downstreamDb.host}:${downstreamDb.port}/${downstreamDb.sid}  user: ${downstreamDb.username}`);
  if (rtmMode)
    lines.push(`Mining Mode: ${rtmMode}`);
  if (striimConfig?.striimUrl) {
    lines.push(`Striim URL : ${striimConfig.striimUrl}`);
    lines.push(`App        : ${striimConfig.namespace}.${striimConfig.appName}`);
    if (striimConfig.sourceName) lines.push(`Source     : ${striimConfig.sourceName}`);
    if (striimConfig.targetName) lines.push(`Target     : ${striimConfig.targetName}`);
  }
  lines.push('='.repeat(80));

  // ── Oracle — reuse the same proven stage functions as the Monitoring tab ──
  if (primaryCdb) {
    // Archive logs — always Primary (skip gap/cleanup/danger-zone sections)
    lines.push(fmtStage('ORACLE — ARCHIVE LOGS (PRIMARY)',
      await safeRun('archive_logs', () => stageArchiveLogs(primaryCdb)),
      ['sequence_gaps', 'cleanup_guide', 'log_cleanup', 'danger_zone']));

    // Weekly daily log switches — Primary
    {
      const safeQ = async (label, dbCfg, sql) => {
        try   { return await runQuery(dbCfg, sql); }
        catch (e) { errors[label] = e.message; return null; }
      };
      const weeklyRows = await safeQ('weekly_switches', primaryCdb,
        `SELECT TO_CHAR(TRUNC(first_time, 'DD'), 'YYYY-MM-DD') AS LOG_DATE,
                COUNT(*) AS SWITCHES
         FROM   v$log_history
         WHERE  first_time >= SYSDATE - 7
         GROUP  BY TRUNC(first_time, 'DD')
         ORDER  BY LOG_DATE DESC`);
      lines.push(subTitle('Daily Log Switches — Last 7 Days (Primary)'));
      lines.push(weeklyRows ? fmtRows(weeklyRows) : `  ERROR: ${errors['weekly_switches']}\n`);
    }

    // Redo shipping — Downstream only
    if (isDownstream && downstreamCdb) {
      lines.push(fmtStage('ORACLE — REDO SHIPPING (DOWNSTREAM)', await safeRun('redo_shipping', () => stageRedoShipping(downstreamCdb))));
    }

    // Capture — Downstream in downstream mode, Primary otherwise
    const captureLabel = isDownstream ? 'ORACLE — CAPTURE PROCESS (DOWNSTREAM)' : 'ORACLE — CAPTURE PROCESS (PRIMARY)';
    lines.push(fmtStage(captureLabel, await safeRun('capture', () => stageCapture(computeCdb))));

    // Streams Pool
    const poolLabel = isDownstream ? 'ORACLE — STREAMS POOL (DOWNSTREAM)' : 'ORACLE — STREAMS POOL (PRIMARY)';
    lines.push(fmtStage(poolLabel, await safeRun('streams_pool', () => stageStreamsPool(computeCdb))));

    // Transactions
    const txnLabel = isDownstream ? 'ORACLE — TRANSACTIONS (DOWNSTREAM)' : 'ORACLE — TRANSACTIONS (PRIMARY)';
    lines.push(fmtStage(txnLabel, await safeRun('transactions', () => stageTransactions(computeCdb))));

    // Outbound
    const outLabel = isDownstream ? 'ORACLE — OUTBOUND SERVER (DOWNSTREAM)' : 'ORACLE — OUTBOUND SERVER (PRIMARY)';
    lines.push(fmtStage(outLabel, await safeRun('outbound', () => stageOutbound(computeCdb))));

    // Extra: Prepared tables instantiation status
    const safeQ = async (label, dbCfg, sql) => {
      try   { return await runQuery(dbCfg, sql); }
      catch (e) { errors[label] = e.message; return null; }
    };
    lines.push(blockTitle('ORACLE — INSTANTIATION'));
    lines.push(subTitle('Capture Prepared Tables (DBA_CAPTURE_PREPARED_TABLES)'));
    const instRows = await safeQ('inst_tables', primaryCdb,
      `SELECT * FROM DBA_CAPTURE_PREPARED_TABLES WHERE TIMESTAMP >= SYSDATE - 20 ORDER BY TIMESTAMP DESC`);
    lines.push(instRows ? fmtRows(instRows) : `  ERROR: ${errors['inst_tables']}\n`);

    // ── Oracle version + patch history ──────────────────────────────────────
    lines.push(blockTitle('ORACLE — VERSION & PATCH HISTORY (PRIMARY)'));

    const verRows = await safeQ('oracle_version', primaryCdb, `SELECT * FROM v$version`);
    lines.push(subTitle('Oracle Version (v$version)'));
    lines.push(verRows ? fmtRows(verRows) : `  ERROR: ${errors['oracle_version']}\n`);

    // Try DBA_REGISTRY_SQLPATCH (12c+) first, fall back to DBA_REGISTRY_HISTORY (11g)
    let patchRows = null, patchLabel = '';
    try {
      patchRows = await runQuery(primaryCdb,
        `SELECT PATCH_ID, PATCH_UID, DESCRIPTION, STATUS,
                TO_CHAR(ACTION_TIME, 'YYYY-MM-DD HH24:MI:SS') AS APPLIED
         FROM   dba_registry_sqlpatch ORDER BY ACTION_TIME DESC`);
      patchLabel = 'OPatch / PSU (DBA_REGISTRY_SQLPATCH)';
    } catch (_) {
      try {
        patchRows = await runQuery(primaryCdb,
          `SELECT TO_CHAR(ACTION_TIME, 'YYYY-MM-DD HH24:MI:SS') AS ACTION_TIME,
                  ACTION, NAMESPACE, VERSION, ID, COMMENTS
           FROM   dba_registry_history ORDER BY ACTION_TIME DESC`);
        patchLabel = 'Patch History (DBA_REGISTRY_HISTORY)';
      } catch (e2) { errors['patch_history'] = e2.message; }
    }
    lines.push(subTitle(`${patchLabel || 'Patch Info'} — Primary`));
    lines.push(patchRows ? fmtRows(patchRows) : `  Patch information not available\n`);

    if (isDownstream && downstreamCdb) {
      lines.push(blockTitle('ORACLE — VERSION & PATCH HISTORY (DOWNSTREAM)'));

      const verRowsDs = await safeQ('oracle_version_ds', downstreamCdb, `SELECT * FROM v$version`);
      lines.push(subTitle('Oracle Version (v$version)'));
      lines.push(verRowsDs ? fmtRows(verRowsDs) : `  ERROR: ${errors['oracle_version_ds']}\n`);

      let patchRowsDs = null, patchLabelDs = '';
      try {
        patchRowsDs = await runQuery(downstreamCdb,
          `SELECT PATCH_ID, PATCH_UID, DESCRIPTION, STATUS,
                  TO_CHAR(ACTION_TIME, 'YYYY-MM-DD HH24:MI:SS') AS APPLIED
           FROM   dba_registry_sqlpatch ORDER BY ACTION_TIME DESC`);
        patchLabelDs = 'OPatch / PSU (DBA_REGISTRY_SQLPATCH)';
      } catch (_) {
        try {
          patchRowsDs = await runQuery(downstreamCdb,
            `SELECT TO_CHAR(ACTION_TIME, 'YYYY-MM-DD HH24:MI:SS') AS ACTION_TIME,
                    ACTION, NAMESPACE, VERSION, ID, COMMENTS
             FROM   dba_registry_history ORDER BY ACTION_TIME DESC`);
          patchLabelDs = 'Patch History (DBA_REGISTRY_HISTORY)';
        } catch (e2) { errors['patch_history_ds'] = e2.message; }
      }
      lines.push(subTitle(`${patchLabelDs || 'Patch Info'} — Downstream`));
      lines.push(patchRowsDs ? fmtRows(patchRowsDs) : `  Patch information not available\n`);
    }

    // Alert log moved to ORACLE ALERTS section below (no deduplication, all results)
  }

  // ── Striim — extended command list ────────────────────────────────────────
  if (striimConfig?.striimUrl && striimConfig?.appName) {
    lines.push(blockTitle('STRIIM — APPLICATION & SOURCE'));

    let { striimUrl, username, password, apiToken, authMode, namespace, appName, sourceName, targetName } = striimConfig;
    striimUrl = (striimUrl || '').trim().replace(/\/+$/, '');
    const fullApp = `${namespace}.${appName}`;
    const fullSrc = `${namespace}.${(sourceName || appName).trim()}`;
    // Target(s): one or many, separated by ';' (with or without surrounding spaces).
    const targetList = [...new Set(
      (targetName || '')
        .split(';')
        .map(t => t.trim())
        .filter(Boolean)
        .map(t => `${namespace}.${t}`)
    )];

    // Raw JSON format — used for mon / describe commands
    const fmtStriimJson = (data) => {
      let pl = data;
      if (Array.isArray(pl)) pl = pl[0] ?? {};
      if (pl && typeof pl === 'object') {
        const { responseCode, ...rest } = pl; // eslint-disable-line no-unused-vars
        const out = ('output' in rest) ? rest.output : rest;
        if (typeof out === 'string') return out.trim() + '\n';
        return fmtJson(out);
      }
      if (typeof pl === 'string') return pl.trim() + '\n';
      return fmtJson(pl);
    };

    // Stringify all cell values so fmtRows never prints [object Object]
    const flatRow = (obj) => {
      const r = {};
      for (const [k, v] of Object.entries(obj)) {
        r[k] = (v === null || v === undefined) ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
      }
      return r;
    };

    // Mirror StageCard's flattenStriimOutput:
    // [{KEYNAME: {actual data}}]  →  {actual data}   (drill one level in)
    const flattenStriimOut = (out) => {
      if (Array.isArray(out) && out.length === 1 && out[0] && typeof out[0] === 'object') {
        const keys = Object.keys(out[0]);
        if (keys.length === 1 && out[0][keys[0]] && typeof out[0][keys[0]] === 'object') {
          return out[0][keys[0]];
        }
      }
      return out;
    };

    // Convert the Striim output (after flattening) to an array of flat row objects for fmtRows.
    const extractRows = (out) => {
      const resolved = flattenStriimOut(out);
      if (Array.isArray(resolved)) {
        if (resolved.length === 0) return null;
        if (resolved[0] && typeof resolved[0] === 'object') return resolved.map(flatRow);
        return null;
      }
      if (resolved && typeof resolved === 'object') return [flatRow(resolved)];
      return null;
    };

    // Table format — used for show commands (same visual as monitoring tab)
    const fmtStriimTable = (data) => {
      let pl = data;
      if (Array.isArray(pl)) pl = pl[0] ?? {};
      if (pl && typeof pl === 'object') {
        const { responseCode, ...rest } = pl; // eslint-disable-line no-unused-vars
        // No output key + failureMessage = informational "no results" — show as plain text
        if (!('output' in rest) && rest.failureMessage) {
          return `  ${rest.failureMessage}\n`;
        }
        const out = ('output' in rest) ? rest.output : rest;
        if (typeof out === 'string') return out.trim() + '\n';
        const rows = extractRows(out);
        if (rows) return fmtRows(rows);
        return fmtJson(out);
      }
      if (typeof pl === 'string') return pl.trim() + '\n';
      return fmtJson(pl);
    };

    try {
      let token;
      if (authMode === 'token') {
        token = apiToken;
      } else {
        const authResp = await axios.post(
          `${striimUrl}/security/authenticate`,
          `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
          { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
        );
        token = authResp.data.token;
        if (!token) throw new Error('No auth token received');
      }

      const call = async (cmd) => {
        try {
          const r = await axios.post(`${striimUrl}/api/v2/tungsten`, cmd, {
            headers: { 'Authorization': `STRIIM-TOKEN ${token}`, 'Content-Type': 'text/plain' },
            timeout: 15000
          });
          return r.data;
        } catch (e) { return { error: e.response?.data || e.message }; }
      };

      // fmt: 'json' = raw JSON (mon/describe), 'table' = ASCII table (show)
      const addCmd = async (label, cmd, fmt = 'table') => {
        lines.push(subTitle(`${label}  [${cmd.trim()}]`));
        const data = await call(cmd);
        lines.push(
          fmt === 'json' ? fmtStriimJson(data)
          : fmt === 'mon' ? fmtMon(data)
          : fmtStriimTable(data)
        );
      };

      // Application-level
      await addCmd('Mon Application',             `mon ${fullApp};`,              'mon');
      await addCmd('Describe Application',        `describe ${fullApp};`,         'json');

      // Source component
      await addCmd('Mon Source',                  `mon ${fullSrc};`,              'mon');
      await addCmd('Source Status',               `show ${fullSrc} status;`);
      await addCmd('Source Status Details',       `show ${fullSrc} status details;`);
      await addCmd('Source Memory',               `show ${fullSrc} memory;`);
      await addCmd('Source Memory Details',       `show ${fullSrc} memory details;`);
      await addCmd('Source Open Transactions',    `show ${fullSrc} opentransactions;`);

      // Target component(s) — exactly one MON command per configured target
      for (const fullTgt of targetList) {
        await addCmd(`Mon Target (${fullTgt})`, `mon ${fullTgt};`, 'mon');
      }

      // Cluster-wide monitor — Striim version, cluster nodes, all apps, ElasticSearch
      lines.push(blockTitle('STRIIM — CLUSTER & VERSION'));
      await addCmd('Global Monitor (version, cluster nodes, all applications)', 'mon;', 'mon');

    } catch (e) {
      lines.push(`\n  Striim authentication failed: ${e.message}\n`);
    }
  }

  // ── Oracle Alerts (OJET-relevant only, last 48h) ──────────────────────────
  lines.push(blockTitle('ORACLE ALERTS — LAST 48H (OJET-RELEVANT)'));

  const alertsQuery = ALERT_LOG_QUERY;

  try {
    const primaryAlerts = tagAlertRows(await runQuery(primaryDb, alertsQuery));
    lines.push(subTitle('Primary Database'));
    lines.push(primaryAlerts.length > 0 ? fmtRows(primaryAlerts) : '  (no critical alerts found)\n');

    if (topology === 'downstream' && downstreamDb?.host) {
      const downstreamAlerts = tagAlertRows(await runQuery(downstreamDb, alertsQuery));
      lines.push(subTitle('Downstream Database'));
      lines.push(downstreamAlerts.length > 0 ? fmtRows(downstreamAlerts) : '  (no critical alerts found)\n');
    }
  } catch (e) {
    lines.push(`  Error fetching alerts: ${e.message}\n`);
    errors['oracle-alerts'] = e.message;
  }

  // ── Error summary ─────────────────────────────────────────────────────────
  const errorKeys = Object.keys(errors);
  if (errorKeys.length > 0) {
    lines.push(blockTitle('COLLECTION ERRORS'));
    errorKeys.forEach(k => lines.push(`  ${k}: ${errors[k]}`));
    lines.push('');
  }

  lines.push(`\n${'='.repeat(80)}\nEND OF SUPPORT BUNDLE\n${'='.repeat(80)}\n`);

  const content = lines.join('\n');
  try {
    writeFileSync(filePath, content, 'utf8');
    log.info(`Support bundle saved: ${filePath}`);
  } catch (e) {
    return res.status(500).json({ error: `Failed to write file: ${e.message}` });
  }

  res.json({ filename, path: filePath, errorCount: errorKeys.length, errors });
});

// Serve a previously generated support bundle for download
app.get('/api/collect-stats/download/:filename', (req, res) => {
  const name = req.params.filename;
  if (!/^Striim_Support_\d{6}_\d{4}\.txt$/.test(name)) {
    return res.status(400).json({ error: 'Invalid filename format' });
  }
  const filePath = join(__dirname, '..', name);
  if (!existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
  res.download(filePath, name);
});

// ── Oracle XStream Healthcheck: detect version, serve correct SQL script ─────
app.post('/api/xstream-hc', async (req, res) => {
  const { primaryDb } = req.body;
  if (!primaryDb?.host || !primaryDb?.username) {
    return res.status(400).json({ error: 'Primary database connection required' });
  }
  const dbConfig = resolveCdb(primaryDb);
  const now = new Date();
  const p   = n => String(n).padStart(2, '0');
  const ts  = `${p(now.getMonth()+1)}${p(now.getDate())}${String(now.getFullYear()).slice(-2)}_${p(now.getHours())}${p(now.getMinutes())}`;

  try {
    let version = 'UNKNOWN';
    try {
      const vRows = await runQuery(dbConfig,
        `SELECT version_full AS VERSION FROM v$instance`, [], 10000)
        .catch(() => runQuery(dbConfig, `SELECT version AS VERSION FROM v$instance`, [], 10000));
      version = vRows?.[0]?.VERSION || 'UNKNOWN';
    } catch (_) { /* keep UNKNOWN */ }

    const major = parseInt((version.split('.')[0] || '0'), 10);
    if (!major) {
      return res.status(500).json({ error: 'Could not detect the Oracle version from the primary database.' });
    }
    const scriptVersion = major >= 19 ? '19c' : major >= 12 ? '12c' : '11g';
    const scriptFile    = join(__dirname, '..', 'scripts', `Oracle_xstream_${scriptVersion}_hc.sql`);

    if (!existsSync(scriptFile)) {
      return res.status(500).json({ error: `Script file not found: ${scriptFile}` });
    }

    const content  = readFileSync(scriptFile, 'utf8');
    const filename = `XStream_HC_${scriptVersion}_${ts}.sql`;
    const filePath = join(__dirname, '..', filename);
    writeFileSync(filePath, content, 'utf8');

    log.info(`XStream HC script prepared: ${filename} (Oracle ${version}, script ${scriptVersion})`);
    res.json({ filename, path: filePath, version, scriptVersion });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Serve XStream HC SQL script for download
app.get('/api/xstream-hc/download/:filename', (req, res) => {
  const name = req.params.filename;
  if (!/^XStream_HC_(11g|12c|19c)_\d{6}_\d{4}\.sql$/.test(name)) {
    return res.status(400).json({ error: 'Invalid filename format' });
  }
  const filePath = join(__dirname, '..', name);
  if (!existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
  res.download(filePath, name);
});

// ─── README ───────────────────────────────────────────────────────────────────
app.get('/api/readme', (req, res) => {
  const readmePath = join(__dirname, '..', 'README.md');
  if (!existsSync(readmePath)) return res.status(404).json({ error: 'README.md not found' });
  res.type('text/plain').send(readFileSync(readmePath, 'utf8'));
});

// ─── Oracle Alerts (new tab) ──────────────────────────────────────────────────
app.post('/api/oracle-alerts', async (req, res) => {
  const { primaryDb, downstreamDb, topology } = req.body;

  const alertsQuery = ALERT_LOG_QUERY;

  const result = { primary: null, downstream: null, errors: {} };

  if (primaryDb?.host) {
    try {
      result.primary = tagAlertRows(await runQuery(primaryDb, alertsQuery));
    } catch (e) {
      result.errors.primary = e.message;
    }
  }

  if (topology === 'downstream' && downstreamDb?.host) {
    try {
      result.downstream = tagAlertRows(await runQuery(downstreamDb, alertsQuery));
    } catch (e) {
      result.errors.downstream = e.message;
    }
  }

  res.json(result);
});

// ─── Production: serve built frontend from frontend/dist ─────────────────────

if (!isDev) {
  const distPath = join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(distPath));
  // SPA fallback — all non-API routes serve index.html
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(join(distPath, 'index.html'));
  });
  log.info(`Serving frontend static files from ${distPath}`);
}

// ─── Start server & graceful shutdown ────────────────────────────────────────

const SSL_MODE   = (process.env.SSL_MODE  || 'http').toLowerCase();
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
const SSL_CERT   = process.env.SSL_CERT_FILE;
const SSL_KEY    = process.env.SSL_KEY_FILE;

function startHttp() {
  http.createServer(app).listen(PORT, '0.0.0.0', () => {
    log.info(`OJET Dashboard running on  http://0.0.0.0:${PORT}`);
  });
}

function startHttps() {
  if (!SSL_CERT || !SSL_KEY) {
    log.error('SSL_MODE is "https" or "both" but SSL_CERT_FILE / SSL_KEY_FILE are not set in backend/.env');
    process.exit(1);
  }
  let sslOptions;
  try {
    sslOptions = { cert: readFileSync(SSL_CERT), key: readFileSync(SSL_KEY) };
  } catch (err) {
    log.error(`Failed to load SSL certificate files: ${err.message}`);
    process.exit(1);
  }
  https.createServer(sslOptions, app).listen(HTTPS_PORT, '0.0.0.0', () => {
    log.info(`OJET Dashboard running on https://0.0.0.0:${HTTPS_PORT}`);
  });
}

if (SSL_MODE === 'https') {
  startHttps();
} else if (SSL_MODE === 'both') {
  startHttp();
  startHttps();
} else {
  startHttp();
}

startMetricsPoller();

async function gracefulShutdown(signal) {
  log.info(`${signal} received — closing database connections`);
  for (const [key, pp] of connectionPools.entries()) {
    await pp.then(p => p.close(10)).catch(err => log.error(`Error closing pool ${key}:`, err.message));
  }
  connectionPools.clear();
  log.info('Shutdown complete');
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT',  () => gracefulShutdown('SIGINT'));
process.on('SIGHUP',  () => gracefulShutdown('SIGHUP'));
process.on('uncaughtException',   async (e) => { log.error('Uncaught:', e); await gracefulShutdown('UNCAUGHT'); });
process.on('unhandledRejection',  async (r) => { log.error('Unhandled rejection:', r); await gracefulShutdown('UNHANDLED'); });
