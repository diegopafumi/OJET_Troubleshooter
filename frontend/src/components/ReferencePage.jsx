import React, { useState, useEffect } from 'react';
import axios from 'axios';

function Section({ title, icon, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ marginBottom: 12, border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
      <div
        onClick={() => setOpen(v => !v)}
        style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '11px 16px', cursor: 'pointer',
          background: 'var(--bg-secondary)',
          userSelect: 'none',
        }}
      >
        <span style={{ fontSize: 15 }}>{icon}</span>
        <span style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', flex: 1 }}>{title}</span>
        <span style={{
          fontSize: 9, color: 'var(--text-muted)',
          transform: open ? 'rotate(180deg)' : 'none',
          transition: 'transform 0.15s',
        }}>▼</span>
      </div>
      {open && (
        <div style={{ padding: '14px 16px', background: 'var(--bg-primary)' }}>
          {children}
        </div>
      )}
    </div>
  );
}

// ─── ORA Error table — 2-line layout per entry ───────────────────────────────
function OraErrorTable({ rows }) {
  return (
    <div className="data-table-wrap">
      <table className="data-table" style={{ tableLayout: 'fixed', width: '100%' }}>
        <colgroup>
          <col style={{ width: '28%' }} />
          <col style={{ width: '62%' }} />
          <col style={{ width: '10%' }} />
        </colgroup>
        <thead>
          <tr>
            <th>Error</th>
            <th>Cause / Resolution</th>
            <th>Stage</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([error, cause, resolution, stage], i) => (
            <tr key={i}>
              {/* Error code */}
              <td style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent)',
                           verticalAlign: 'top', wordBreak: 'break-word' }}>
                {error}
              </td>
              {/* Cause + Resolution stacked */}
              <td style={{ fontSize: 12, verticalAlign: 'top', padding: '6px 8px' }}>
                <div style={{ color: 'var(--text-secondary)', marginBottom: 6, lineHeight: 1.5 }}>
                  {cause}
                </div>
                <div style={{
                  background: 'rgba(59,130,246,0.07)',
                  border: '1px solid rgba(59,130,246,0.2)',
                  borderRadius: 5,
                  padding: '5px 8px',
                  lineHeight: 1.55,
                }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--blue)',
                                 textTransform: 'uppercase', letterSpacing: '0.05em',
                                 display: 'block', marginBottom: 3 }}>
                    Resolution
                  </span>
                  <pre style={{ margin: 0, fontFamily: 'inherit', fontSize: 12,
                                whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>
                    {resolution}
                  </pre>
                </div>
              </td>
              {/* Stage badge */}
              <td style={{ fontSize: 11, color: 'var(--text-muted)',
                           verticalAlign: 'top', wordBreak: 'break-word' }}>
                {stage}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RefTable({ columns, rows }) {
  return (
    <div className="data-table-wrap">
      <table className="data-table">
        <thead>
          <tr>{columns.map(c => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} style={{ fontSize: 12 }}
                  className={
                    cell === '🔴 Any'      ? 'val-red'    :
                    cell === '🟡 Any'      ? 'val-yellow' :
                    cell === '—'           ? ''           :
                    typeof cell === 'string' && cell.startsWith('🔴') ? 'val-red'    :
                    typeof cell === 'string' && cell.startsWith('🟡') ? 'val-yellow' :
                    ''
                  }
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Section 1: Thresholds ────────────────────────────────────────────────────

const THRESHOLDS = [
  ['Archive Logs',   'Dictionary build age',      '🟡 > 24h since last build',       '🔴 No build in last 2 days'],
  ['Archive Logs',   'Sequence gaps',              '—',                                '🔴 Any gap detected'],
  ['Capture',        'Lag (LAG_SEC)',               '🟡 > 300s',                        '🔴 > 1800s'],
  ['Capture',        'SGA Memory (MEM_PCT)',        '🟡 > 70%',                         '🔴 > 90%'],
  ['Capture',        'Checkpoint Gap (SCNs)',       '🟡 > 2,000,000',                   '🔴 > 5,000,000'],
  ['Capture',        'LogMiner Session (USAGE_PCT)','🟡 > 70%',                         '🔴 > 90%'],
  ['Capture',        'Status',                      '—',                                '🔴 ABORTED or error message'],
  ['Streams Pool',   'Pool usage (PCT_USED)',       '🟡 > 90%',                         '🔴 > 95% or < 50MB free'],
  ['Transactions',   'Message count per txn',       '🟡 > 50,000 msgs',                 '🔴 > 250,000 msgs'],
  ['Transactions',   'Long-running open txns',      '🟡 Any txn open > 2h',             '—'],
  ['Outbound',       'Lag (LAG_SEC)',                '🟡 > 300s',                        '🔴 > 1800s'],
  ['Outbound',       'Apply errors (DBA_APPLY_ERROR)','🟡 Any row found',               '—'],
  ['Outbound',       'Server state',                '🟡 PAUSED / WAITING',              '🔴 ABORTED / ERROR'],
  ['Redo Shipping',  'Holes in registered logs',    '—',                                '🔴 Any hole detected'],
  ['Redo Shipping',  'RFS processes',               '🟡 None CONNECTED',                '—'],
  ['Streams Pool',   'SYSAUX tablespace (PCT_USED)', '🟡 > 80%',                         '🔴 > 90% — spill-to-disk will fail'],
  ['Striim OJET',    'App state',                   '—',                                '🔴 CRASHED / DISABLED / STOPPED'],
  ['Striim OJET',    'Spill to disk (MSGS_SPILLED)','—',                                '🔴 Any spill > 0'],
  ['Striim OJET',    'Exceptions',                  '🟡 Any exception found',           '—'],
  ['Striim OJET',    'Read lag',                    '🟡 > 300s',                        '🔴 > 1800s'],
];

// ─── Section 2: Common ORA Errors ────────────────────────────────────────────

const ORA_ERRORS = [
  [
    'ORA-01291',
    'Missing logfile — archive log was deleted before capture could mine it',
    'Restore the missing archive from RMAN backup. If permanently gone, re-instantiate the Striim app (new initial load + reset starting SCN).',
    'Capture',
  ],
  [
    'ORA-04036',
    'Streams Pool memory exhausted — LCRs could not be allocated',
    'ALTER SYSTEM SET STREAMS_POOL_SIZE = [larger_value] SCOPE=BOTH;\nAlso check for large open transactions holding pool memory (LCR Queue stage).',
    'Capture / Streams Pool',
  ],
  [
    'ORA-26787',
    'LCR apply conflict — row already exists or does not exist at target',
    'Review DBA_APPLY_ERROR for the failing transaction. Common in Striim when the target table is out of sync. Re-seed the affected table.',
    'Outbound',
  ],
  [
    'ORA-12537 / ORA-12541',
    'TNS connection failure to Primary or Downstream DB',
    'Verify listener is up on both DBs. Check host/port/SID in connection config. In CDB mode, confirm CDB$ROOT service is accessible.',
    'All stages',
  ],
  [
    'ORA-01017',
    'Invalid username/password for Oracle connection',
    'Verify credentials in the Connection panel. In CDB mode, the user must exist in CDB$ROOT (C## prefix or container=all).',
    'All stages',
  ],
  [
    'ORA-26826',
    'OJetServer apply coordinator and apply slave are unable to communicate',
    'Transaction got spilled to disk due to low memory setting. Database ran out of space in SYSAUX.',
    'All stages',
  ],
  [
    'OJET takes very long to stop',
    'JDBC driver issue and associated network problem causing the connection teardown to hang',
    'Apply JDBC connection timeout settings. See: https://support.striim.com/hc/en-us/articles/17384363270167-JDBC-Connection-Timeout-Settings-To-Avoid-App-Hang',
    'Striim / OJET',
  ],
  [
    'Alert.log: MISSING multi-version data dictionary',
    'Table instantiation was not executed, was executed before the dictionary BUILD, or after the table was added to the OJET app. Causes missing records on the target.',
    'Undeploy → Redeploy → Start the app. If the error persists, add use_previous_dict_build:1 to OJetConfig: {"OJET":["use_previous_dict_build:1"]}. This forces OJET to use the previous dictionary dump instead of the latest.',
    'Capture',
  ],
  [
    'ORA-26914: Unable to communicate with OJetServer',
    'Two root causes: (1) Insufficient memory, SYSAUX tablespace full, or network issues. (2) ORA-01341 LogMiner out-of-memory in alert.log — caused by MAX_SGA_SIZE set to INFINITE by default.',
    'For SYSAUX: check tablespace usage and extend if needed. For ORA-01341: set explicit MAX_SGA_SIZE in OJetConfig — {"CAPTURE":["MAX_SGA_SIZE:2048"],"APPLY":["MAX_SGA_SIZE:2048"]} — then restart the app.',
    'Capture',
  ],
  [
    'DBMS_LOGMNR_D.BUILD hangs',
    'An old or stale capture process is holding locks on system tables, blocking the dictionary build.',
    'Drop the blocking capture: DBMS_CAPTURE_ADM.DROP_CAPTURE(\'<capture_name>\', TRUE); then restart the dictionary build: EXEC DBMS_LOGMNR_D.BUILD(OPTIONS => DBMS_LOGMNR_D.STORE_IN_REDO_LOGS); and start a new OJET app from the resulting SCN.',
    'Capture',
  ],
  [
    'REQUIRED_CHECKPOINT_SCN not advancing',
    'Known Oracle Bug 18228645: XStream capture REQUIRED_CHECKPOINT_SCN does not change. Occurs with 19c Primary + 21c Downstream version mismatch. Events are captured normally but archive logs accumulate and cannot be purged.',
    'Stop and start the Apply process on Downstream: DBMS_APPLY_ADM.STOP_APPLY(\'<apply_name>\'); then DBMS_APPLY_ADM.START_APPLY(\'<apply_name>\'); The OJET app will stop automatically — restart it from Striim UI. The checkpoint SCN will resume advancing.',
    'Capture / Downstream',
  ],
  [
    'Apply Reader stuck in "Waiting for memory"',
    'Oracle Bug 37621721 — XSTREAM CAPTURE PROCESS IN STATE PAUSED FOR FLOW CONTROL. Oracle trace shows: knanrpeos: WARNING couldn\'t free enough streams pool. Persists even after increasing STREAMS_POOL_SIZE.',
    'Apply Oracle patch 38120771 (not included in any patchset including 19.29). See: https://support.striim.com/hc/en-us/articles/36763952229271-OJET-HANGS-ONCE-APPLY-READER-CONSUMES-ALL-STREAMS-POOL',
    'Outbound',
  ],
  [
    'Initial events captured after very long delay',
    'Stale or old OJET deployments cause the capture process to mine a large backlog of old archive logs before reaching current redo. The dictionary dump may also be outdated.',
    'Clean up old deployments using setupOJet.sh --cleanup. Ensure a recent dictionary build exists. For local capture, start without START_SCN to trigger an automatic dictionary build at current SCN.',
    'Capture',
  ],
  [
    'ORA-19685: Failed to delete archived log (RMAN locked)',
    'OJET crashes or abnormal restarts leave orphaned Oracle sessions that hold internal locks on archive log file metadata. RMAN cannot physically delete the files while these sessions exist.',
    `-- 1. Identify orphaned OJET sessions:
SELECT sid, serial#, username, status, last_call_et, program
FROM v$session
WHERE username = '<OJET_USER>'
  AND status = 'INACTIVE' AND last_call_et > 3600;

-- 2. Kill each orphaned session:
ALTER SYSTEM KILL SESSION '<sid>,<serial#>' IMMEDIATE;

-- 3. Prevent recurrence — add ENABLE=BROKEN to the JDBC URL in the OJet source TQL:
ConnectionURL: 'jdbc:oracle:thin:@(DESCRIPTION=(ENABLE=BROKEN)(ADDRESS=(PROTOCOL=tcp)(PORT=<PORT>)(HOST=<HOST>))(CONNECT_DATA=(SERVICE_NAME=<SERVICE>)))'
-- ENABLE=BROKEN instructs Oracle Net to detect and clean up dead TCP connections automatically.`,
    'Archive Logs',
  ],
  [
    'Silent hang: WAITING FOR MEMORY (max_sga_size misconfiguration)',
    'When max_sga_size ≥ streams_pool_size, the APPLY process requests more SGA than is available in the pool and waits forever. Oracle does not throw any error — the application appears healthy in the Striim UI but no data flows. This is the most common silent hang in OJET.',
    `Rule: max_sga_size must be strictly less than streams_pool_size.
Recommended formula: max_sga_size = streams_pool_size × 0.6

Example — if streams_pool_size = 6G:
  max_sga_size = 3600M (or lower)

Set in the OJet source TQL OJetConfig property, then restart the app:
  OJetConfig: '{"APPLY":["MAX_SGA_SIZE:3600"]}'

Confirm current pool size:
  SELECT name, value FROM v$parameter WHERE name = 'streams_pool_size';`,
    'Streams Pool / Outbound',
  ],
  [
    '"component definition does not exist in the database"',
    'A table listed in the OJET TABLES property was never run through DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION. The outbound server cannot stream changes for tables with no instantiation record.',
    `Option A — Exclude the table temporarily (stops the error, data not replicated):
  Add the table to EXCLUDEDTABLES in the TQL source definition, then restart.

Option B — Properly add the table (preferred):
  1. Drop the existing OJET application
  2. Run dictionary build: EXEC DBMS_LOGMNR_D.BUILD(OPTIONS => DBMS_LOGMNR_D.STORE_IN_REDO_LOGS);
  3. Run instantiation: EXEC DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION(table_name => 'SCHEMA.TABLE', supplemental_logging => 'NONE');
  4. Get start SCN: SELECT MAX(SCN) FROM DBA_CAPTURE_PREPARED_TABLES;
  5. Re-create the OJET app using that SCN as StartSCN`,
    'Capture / Outbound',
  ],
  [
    'ORA-26696: no OJetServer data dictionary for object',
    'The capture process found records for a database object (identified by OBJECT_ID / DATA_OBJECT_ID in the error message) but has no matching metadata in the LogMiner data dictionary. Three common causes: (1) the object was created, altered, dropped or rebuilt before the dictionary BUILD was performed; (2) DBMS_CAPTURE_ADM.PREPARE_*_INSTANTIATION was never completed for that table/schema; (3) the redo contains an older or dropped object whose dictionary metadata was purged or never captured.',
    `1. Identify the offending object using the OBJECT_ID from the error message:
  SELECT owner, object_name, object_type, status, created, last_ddl_time
  FROM   dba_objects
  WHERE  object_id = &&OBJ_ID OR data_object_id = &&OBJ_ID;
  -- No rows returned = the object was dropped/purged → exclude it (step 5) or re-instantiate the whole schema.

2. Rebuild the LogMiner data dictionary (stores current metadata into redo):
  EXEC DBMS_LOGMNR_D.BUILD(OPTIONS => DBMS_LOGMNR_D.STORE_IN_REDO_LOGS);

3. Instantiate the affected table so OJET has a metadata starting point:
  EXEC DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION(table_name => 'SCHEMA.TABLE', supplemental_logging => 'NONE');

4. Get the instantiation SCN:
  SELECT MAX(SCN) FROM DBA_CAPTURE_PREPARED_TABLES;

5. Re-Create the OJET from that SCN. If the object was dropped and is not needed, add it to EXCLUDEDTABLES instead. If the error persists, add use_previous_dict_build:1 to OJetConfig: {"OJET":["use_previous_dict_build:1"]}.`,
    'Capture',
  ],
  [
    'ORA-00001: LOGMNR_SESSION_UK1 (failed to create OJetServer)',
    'A previous OJET session crashed or was forcefully terminated without cleanly removing its LogMiner session metadata from Oracle internal tables. When OJET tries to start a new session with the same name, Oracle\'s uniqueness constraint rejects it.',
    `Delete the orphaned LogMiner session rows (Oracle Doc ID 2861271.1).
Replace session# = 2 with the actual orphaned session number from system.logmnr_session$:

SELECT session#, name FROM system.logmnr_session$;

DELETE FROM system.logmnr_spill$             WHERE session# = 2;
DELETE FROM system.logmnr_age_spill$         WHERE session# = 2;
DELETE FROM system.logmnr_log$               WHERE session# = 2;
DELETE FROM system.logmnr_restart_ckpt$      WHERE session# = 2;
DELETE FROM system.logmnr_restart_ckpt_txinfo$ WHERE session# = 2;
DELETE FROM system.logmnr_filter$            WHERE session# = 2;
DELETE FROM system.logmnr_parameter$         WHERE session# = 2;
DELETE FROM system.logmnr_global$            WHERE session# = 2;
DELETE FROM system.logmnr_session$           WHERE session# = 2;
COMMIT;

After cleanup, restart the Striim OJET application.`,
    'Capture',
  ],
  [
    'ORA-00001: I_STREAMS_PROCESS_PARAMS1 unique constraint violated',
    'The  queue table was dropped before the capture or apply process was dropped, leaving orphaned entries in Oracle\'s internal SYS.STREAMS$_PROCESS_PARAMS. When OJET tries to recreate the process, Oracle rejects it due to duplicate keys.',
    `Always drop OJET objects in this exact order:
  1. Drop outbound server first:
     EXEC DBMS_XSTREAM_ADM.DROP_OUTBOUND(server_name => '<OUTBOUND_SERVER_NAME>');
  2. Then drop capture:
     EXEC DBMS_CAPTURE_ADM.DROP_CAPTURE(capture_name => '<CAPTURE_NAME>', drop_unused_rule_sets => TRUE);
  3. COMMIT;
  4. Restart Striim.

If the constraint error persists after the above, escalate to Striim Support with the full Oracle trace output.`,
    'Capture',
  ],
  [
    'OJetException: DDL parsing error (SCT ERROR / SQL parsing)',
    'Three sub-causes: (1) Case sensitivity mismatch — DDL filter uses uppercase (MODIFY) but database issued lowercase (modify). (2) Unsupported syntax — OJET\'s CDDL parser does not support DEFAULT clause in ALTER TABLE ... MODIFY. (3) Escaped regex corruption — backslashes corrupted in TQL prevent the filter from matching.',
    `Add case-insensitive regex filters to _h_DDLFilterList in the OJet source TQL:
  _h_DDLFilterList: 'MODIFY\s*\(?\s*[A-Z0-9_]+\s+NOT\s+NULL\s*\)?,ALTER\s+TABLE\s+[A-Z0-9_]+\s+DROP\s+CONSTRAINT\s+[A-Z0-9_]+'

Use only \\s (two backslashes) for whitespace in regex — excessive escaping breaks pattern matching.

If DDL tracking is not needed at all, suppress all DDL with:
  _h_DDLFilterList: 'truncate partition, add partition, drop partition'

Verify filter is working — DDL count in "show <source> status details" should remain 0.`,
    'Capture / Striim',
  ],
  [
    'CaptureState: WAITING FOR REDO: LAST SCN MINED <scn>',
    'Three sub-causes: (1) RMAN deleted archive logs containing the required SCN before OJET could mine them. (2) The OJET outbound server detached from the database due to network timeout or session timeout (STATUS: DETACHED). (3) Standby redo logs have block corruption (ORA-00353 or ORA-00368).',
    `Diagnose sub-cause first:

-- Check if required archive logs exist:
SELECT thread#, sequence#, first_change#, status, deleted
FROM v$archived_log
WHERE standby_dest = 'NO' AND first_change# >= <Last_Processed_SCN>
ORDER BY first_change# ASC;

-- Check outbound server state:
SELECT server_name, state FROM v$xstream_outbound_server;
SELECT server_name, status FROM dba_xstream_outbound;

-- Check for redo log corruption:
SELECT group#, status, members FROM v$log;

Sub-cause → Resolution:
  Deleted archive logs  → Restore from RMAN backup + register. If unrecoverable: re-sync with fresh Build + Instantiation from current SCN.
  Outbound detached     → Stop and restart the Striim OJET app. Tune Oracle Net keepalive (SQLNET.EXPIRE_TIME=10) and add ENABLE=BROKEN to JDBC URL.
  Log block corruption  → Work with DBA to clear corrupted standby redo logs and recreate the log group if necessary.`,
    'Capture / Archive Logs',
  ],
  [
    'end-of-file on communication channel',
    'A network-level TCP disconnection occurred between the Striim server and the Oracle Outbound Server. Triggers: Oracle session timeouts due to idle connection limits, firewall idle-connection resets on NAT/load balancers, or Oracle background process failures killing the licensed API session.',
    `1. Add ENABLE=BROKEN to the JDBC URL in the OJet source TQL to enable TCP keepalive:
   ConnectionURL: 'jdbc:oracle:thin:@(DESCRIPTION=(ENABLE=BROKEN)(ADDRESS=(PROTOCOL=tcp)(PORT=<PORT>)(HOST=<HOST>))(CONNECT_DATA=(SERVICE_NAME=<SERVICE>)))'

2. Configure Oracle Net keepalive in sqlnet.ora on the Oracle server:
   SQLNET.EXPIRE_TIME = 10

3. Verify no firewall or NAT device is terminating idle TCP connections between Striim and Oracle (common with 30-minute idle timeouts).

4. Upgrade Striim to a recent version — newer releases include improved reconnection handling and retry logic.`,
    'All stages',
  ],
  [
    'CaptureState shows "WAITING FOR REDO: FILE NA...."',
    'Archive log files are not being shipped properly from Primary to Downstream DB. Typically caused by broken redo transport (ORA-16191, ORA-12541) or missing archive log files on the Downstream side.',
    `-- STEP 1: Reset destination state on Primary DB to force reconnection
ALTER SYSTEM SET LOG_ARCHIVE_DEST_STATE_2 = DEFER;
ALTER SYSTEM SET LOG_ARCHIVE_DEST_STATE_2 = ENABLE;

-- STEP 2: Validate shipping status. If still showing WAITING FOR REDO:

-- 2.1: Compare Arch Log files in Primary vs Downstream — all files must be present

-- 2.2: If not, copy missing Arch log files from Primary to Downstream. To detect it, check the capture state to get the sequence number:
show <OJET_SOURCE> status;
CaptureState
WAITING FOR REDO: FILE NA,
THREAD 1, SEQUENCE 106382, SCN 0x00000bfb4285baa6 

-- Query the DB to get the file name
select name, thread#, sequence#, status, first_time, next_time ,FIRST_CHANGE#,NEXT_CHANGE#,deleted 
from V$ARCHIVED_LOG where standby_dest = 'NO' and sequence# >= 106382;

-- 2.3: Validate ownership of files on Downstream directory
      chown oracle:oinstall /home/oracle/FROMPROD/<file>

-- 2.4: Connect to Downstream DB (CDB$ROOT) and manually register missing logs. Examples:
ALTER DATABASE REGISTER LOGFILE '/home/oracle/FROMPROD/1_559_1218022277.dbf' FOR 'STRIIM$C$ADMIN$OJE_TEST';
ALTER DATABASE REGISTER LOGFILE '/home/oracle/FROMPROD/1_560_1218022277.dbf' FOR 'STRIIM$C$ADMIN$OJE_TEST';
ALTER DATABASE REGISTER LOGFILE '/home/oracle/FROMPROD/1_561_1218022277.dbf' FOR 'STRIIM$C$ADMIN$OJE_TEST';

-- 2.5: If still waiting for a specific sequence — Stop the Striim App then Start it`,
    'Capture / Downstream',
  ],
];

// ─── Section 3: Key Views ─────────────────────────────────────────────────────

const KEY_VIEWS = [
  ['V$ARCHIVED_LOG',               'Archive Logs',   'Archive log metadata: sequence numbers, completion times, SCN range, dictionary build flags'],
  ['DBA_CAPTURE',                  'Capture',        'Capture process configuration, status, SCNs (captured, applied, required_checkpoint), error messages'],
  ['V$XSTREAM_CAPTURE',            'Capture',        'Real-time capture metrics: lag, SGA memory used/allocated, total LCRs, redo mined (MB)'],
  ['DBA_APPLY_PARAMETERS',         'Capture',        'Apply/capture configuration parameters explicitly set by the user (SET_BY_USER = YES)'],
  ['V$LOGMNR_SESSION',             'Capture',        'LogMiner session memory — separate from Streams Pool; exhaustion causes capture abort'],
  ['V$STREAMS_POOL_STATISTICS',    'Streams Pool',   'Streams pool total size, allocated memory, and free space'],
  ['V$PARAMETER',                  'Streams Pool',   'Instance memory parameters: sga_target, streams_pool_size, memory_target, etc.'],
  ['V$XSTREAM_TRANSACTION',        'Transactions',   'Active XStream transactions with total message (LCR) count'],
  ['V$TRANSACTION',                'Transactions',   'All active Oracle transactions — join with V$SESSION for user/machine context'],
  ['V$XSTREAM_OUTBOUND_SERVER',    'Outbound',       'Outbound server real-time state: messages sent, bytes sent, lag, last message time'],
  ['DBA_XSTREAM_OUTBOUND',         'Outbound',       'Outbound server configuration: server name, capture name, subscriber info'],
  ['DBA_APPLY_ERROR',              'Outbound',       'Transactions that failed apply and were discarded — any row here is a potential data loss'],
  ['DBA_REGISTERED_ARCHIVED_LOG',  'Redo Shipping',  'Archive logs registered at the Downstream DB from Primary; used to detect holes in redo delivery'],
  ['V$MANAGED_STANDBY',            'Redo Shipping',  'RFS (Remote File Server) processes — CONNECTED status = real-time redo streaming is active'],
];

// ─── Section 4: OJET Striim Commands ─────────────────────────────────────────

const OJET_COMMANDS = [
  ['show <source> status', 'ServerStatus, Enqueue, Dequeue, CaptureStatus, CaptureState, SpillCount, Progress, Error', 'Basic health — check CaptureState and SpillCount first'],
  ['show <source> status details', 'FIRST_SCN, START_SCN, APPLIED_SCN, CAPTURED_SCN, OLDEST_SCN, MESSAGES_CAPTURED, MESSAGES_ENQUEUED, REDO_MINED, RESTART_SCN', 'SCN progression and redo throughput — compare APPLIED_SCN vs CAPTURED_SCN for delivery lag'],
  ['show <source> memory', 'LogMinerSession, CaptureSession, ApplySession, StreamsPool — Normal or Under pressure', 'Quick memory health — "Under pressure" (>90%) means imminent spill risk'],
  ['show <source> memory details', 'LOG_MINER_USED/MAX, CAPTURE_USED/ALLOCATED, APPLY_USED/ALLOCATED, STREAMS_USED/ALLOCATED, MSGS_IN_MEM, MSGS_SPILLED, TXNS_ROLLBACK', 'Full memory breakdown — MSGS_SPILLED > 0 means spill-to-disk is active'],
  ['show <source> opentransactions (-limit all)', 'XID, TXNID, OPS, TOTAL_OPS, SPILL_COUNT, SPILL_SIZE, START_SCN, STATUS', 'Summary of up to 10 open transactions. Focus on: transaction spilling to disk and long-running transactions'],
  ['mon <source>', 'Last Event Read Age, Memory Usage per session, Read Timestamp, Latest Activity', 'Real-time throughput — Last Event Read Age > 300s indicates lag'],
];

// ─── Section 5: Add/Remove Tables Procedure ──────────────────────────────────

const TABLE_MGMT_REMOVE = [
  { n: 1, text: 'Stop the OJET App from the Striim UI.' },
  { n: 2, text: 'Alter the OJET app, removing the unwanted tables from the Source definition.' },
  { n: 3, text: 'Start the OJET App.' },
];

const TABLE_MGMT_ADD_NOCDDL = [
  { n: 1, code: "EXEC DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION(table_name => 'SCHEMA.TABLE', supplemental_logging => 'NONE', container => 'CURRENT');", text: 'Run PREPARE_TABLE_INSTANTIATION for NEW table(s) (assuming a recent BUILD is present).' },
  { n: 2, text: 'Perform IL for New Table(s).' },
  { n: 3, code: "SELECT MAX(SCN) FROM DBA_CAPTURE_PREPARED_TABLES;", text: 'Get MAX(SCN) from DBA_CAPTURE_PREPARED_TABLES table.' },
  { n: 4, text: 'Wait for RecoverySCN of the OJet app cross the Instantiation_SCN for the new table(s) performed at # 1. Then Stop it' },
  { n: 5, text: 'Once IL is done, modify the OJET App adding new table(s)' },
  { n: 6, code: "Add IgnorableExceptionCodes: 'DUPLICATE_ROW_EXISTS,NO_OP_UPDATE,NO_OP_PKUPDATE,NO_OP_DELETE'", text: 'Alter the OJET App: add new table(s) to the Source definition and add IgnorableExceptionCodes.' },
  { n: 7, text: 'Start the OJET App.' },
  { n: 8, text: '(Optional) Remove IgnorableExceptionCodes once new tables are in sync with the target.' },
];

const TABLE_MGMT_ADD_CDDL = [
  { n: 1, code: "EXEC DBMS_LOGMNR_D.BUILD(OPTIONS => DBMS_LOGMNR_D.STORE_IN_REDO_LOGS);", text: 'Run Dictionary Build.' },
  { n: 2, code: "EXEC DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION(table_name => 'SCHEMA.TABLE', supplemental_logging => 'NONE', container => 'CURRENT');", text: 'Run PREPARE_TABLE_INSTANTIATION for ALL tables (new + existing).' },
  { n: 3, code: "SELECT MAX(SCN) FROM DBA_CAPTURE_PREPARED_TABLES;", text: 'Get MAX(SCN) from DBA_CAPTURE_PREPARED_TABLES.' },
  { n: 4, code: "describe <namespace>.<source> ;  →  look at RecoverySCN", text: 'Get RecoverySCN from the running OJET App.' },
  { n: 5, text: null, critical: 'CRITICAL: Wait until RecoverySCN > MAX(SCN) before proceeding. Do NOT skip this step.' },
  { n: 6, text: 'Stop (and write down its recover SCN), Undeploy, Export, and Drop the current OJET App.' },
  { n: 7, text: 'Perform IL for the new tables.' },
  { n: 8, code: "StartSCN: '<SCN_from_Step 6>'\nIgnorableExceptionCodes: 'DUPLICATE_ROW_EXISTS,NO_OP_UPDATE,NO_OP_PKUPDATE,NO_OP_DELETE'", text: 'Alter the TQL: add new tables, update StartSCN with SCN from Step 6, add IgnorableExceptionCodes.' },
  { n: 9, text: 'Import, Deploy, and Start the OJET App when IL is completed.' },
];

function ProcedureSteps({ steps }) {
  return (
    <ol style={{ margin: '8px 0 0', paddingLeft: 20, lineHeight: 1.8 }}>
      {steps.map(s => (
        <li key={s.n} style={{ marginBottom: 6 }}>
          {s.critical ? (
            <span style={{ color: 'var(--yellow, #f59e0b)', fontWeight: 700 }}>
              ⚠️ {s.critical}
            </span>
          ) : (
            <>
              <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>{s.text}</span>
              {s.code && (
                <pre style={{ margin: '4px 0 0', padding: '6px 10px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 5, fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'pre-wrap', fontFamily: 'monospace' }}>
                  {s.code}
                </pre>
              )}
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

// Lightweight Markdown → React renderer (no external deps)
function renderMarkdown(md) {
  const lines = md.split('\n');
  const out = [];
  let i = 0;
  let keyIdx = 0;
  const k = () => keyIdx++;

  const inlineStyle = (text) => {
    // code, bold, italic, link — returns array of spans/strings
    const parts = [];
    const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
    let last = 0, m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parts.push(text.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith('`')) {
        parts.push(<code key={k()} style={{ background: 'rgba(99,102,241,0.15)', color: 'var(--blue)', padding: '1px 5px', borderRadius: 3, fontSize: '0.92em', fontFamily: 'monospace' }}>{tok.slice(1, -1)}</code>);
      } else if (tok.startsWith('**')) {
        parts.push(<strong key={k()} style={{ color: 'var(--text-primary)' }}>{tok.slice(2, -2)}</strong>);
      } else if (tok.startsWith('*')) {
        parts.push(<em key={k()}>{tok.slice(1, -1)}</em>);
      } else {
        parts.push(<a key={k()} href={m[3]} style={{ color: 'var(--blue)', textDecoration: 'underline' }}>{m[2]}</a>);
      }
      last = m.index + tok.length;
    }
    if (last < text.length) parts.push(text.slice(last));
    return parts;
  };

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      out.push(
        <pre key={k()} style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border)', borderRadius: 6, padding: '10px 14px', overflowX: 'auto', fontSize: 11, lineHeight: 1.6, fontFamily: 'monospace', color: 'var(--text-primary)', margin: '10px 0' }}>
          {lang && <span style={{ display: 'block', fontSize: 9, color: 'var(--text-muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{lang}</span>}
          {codeLines.join('\n')}
        </pre>
      );
      i++; continue;
    }

    // Markdown table
    if (line.trim().startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().match(/^\|[\s\-|]+\|$/)) {
      const parseRow = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const headers = parseRow(line);
      i += 2; // skip separator
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      out.push(
        <div key={k()} style={{ overflowX: 'auto', margin: '12px 0' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
            <thead>
              <tr>{headers.map((h, hi) => <th key={hi} style={{ padding: '6px 12px', background: 'var(--bg-secondary)', color: 'var(--text-muted)', fontWeight: 700, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--border)', textAlign: 'left', whiteSpace: 'nowrap' }}>{inlineStyle(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => <td key={ci} style={{ padding: '6px 12px', borderBottom: '1px solid rgba(46,51,80,0.4)', color: 'var(--text-secondary)', verticalAlign: 'top' }}>{inlineStyle(cell)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const hm = line.match(/^(#{1,4})\s+(.*)/);
    if (hm) {
      const level = hm[1].length;
      const sizes = { 1: 20, 2: 16, 3: 14, 4: 13 };
      const colors = { 1: 'var(--text-primary)', 2: 'var(--text-primary)', 3: 'var(--blue)', 4: 'var(--text-secondary)' };
      out.push(<div key={k()} style={{ fontSize: sizes[level], fontWeight: 700, color: colors[level], margin: level <= 2 ? '20px 0 8px' : '14px 0 4px', borderBottom: level <= 2 ? '1px solid var(--border)' : 'none', paddingBottom: level <= 2 ? 4 : 0 }}>{inlineStyle(hm[2])}</div>);
      i++; continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      out.push(<hr key={k()} style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '16px 0' }} />);
      i++; continue;
    }

    // Unordered list
    if (/^(\s*)[-*+]\s/.test(line)) {
      const listItems = [];
      const indent = line.match(/^(\s*)/)[1].length;
      while (i < lines.length && /^(\s*)[-*+]\s/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*[-*+]\s/, ''));
        i++;
      }
      out.push(
        <ul key={k()} style={{ margin: '6px 0 6px 20px', padding: 0 }}>
          {listItems.map((item, li) => <li key={li} style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 3, lineHeight: 1.6 }}>{inlineStyle(item)}</li>)}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\d+\.\s/.test(line)) {
      const listItems = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\d+\.\s/, ''));
        i++;
      }
      out.push(
        <ol key={k()} style={{ margin: '6px 0 6px 20px', padding: 0 }}>
          {listItems.map((item, li) => <li key={li} style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 3, lineHeight: 1.6 }}>{inlineStyle(item)}</li>)}
        </ol>
      );
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      out.push(<div key={k()} style={{ height: 6 }} />);
      i++; continue;
    }

    // Paragraph
    out.push(<p key={k()} style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '4px 0', lineHeight: 1.7 }}>{inlineStyle(line)}</p>);
    i++;
  }

  return out;
}

function ReadmeSection() {
  const [content, setContent] = useState(null);
  const [open,    setOpen]    = useState(false);

  useEffect(() => {
    if (open && content === null) {
      axios.get('/api/readme').then(r => setContent(r.data)).catch(() => setContent('Could not load README.md'));
    }
  }, [open, content]);

  return (
    <div style={{ marginBottom: 12, border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
      <div
        onClick={() => setOpen(v => !v)}
        style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '12px 16px', cursor: 'pointer',
          background: open ? 'var(--bg-card)' : 'var(--bg-secondary)',
          userSelect: 'none'
        }}
      >
        <span style={{ fontSize: 16 }}>📖</span>
        <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)', flex: 1 }}>README.md</span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{open ? '▲' : '▼'}</span>
      </div>
      {open && (
        <div style={{ padding: '20px 24px', maxHeight: 800, overflowY: 'auto' }}>
          {content === null
            ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Loading…</div>
            : renderMarkdown(content)
          }
        </div>
      )}
    </div>
  );
}

export default function ReferencePage() {
  return (
    <div style={{ padding: '4px 0 32px' }}>

      <Section title="Common Errors in OJET" icon="⚠️" defaultOpen={false}>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
          Most frequent Oracle errors in  OJET environments and how to resolve them.
        </p>
        <OraErrorTable rows={ORA_ERRORS} />
      </Section>

      <Section title="OJET Striim Commands Reference" icon="💻" defaultOpen={false}>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
          Commands to run from the Striim UI or via REST API (<code>show {'<namespace>.<source>'} ...</code>).
        </p>
        <RefTable
          columns={['Command', 'Output Fields', 'What to Look For']}
          rows={OJET_COMMANDS}
        />
      </Section>

      <Section title="Add/Remove Tables from OJET Procedure" icon="📋" defaultOpen={false}>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
          Step-by-step procedures for adding or removing tables from a running OJET app.
        </p>

        <div style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)', marginBottom: 6, textDecoration: 'underline' }}>
            Remove Tables (3 steps)
          </div>
          <ProcedureSteps steps={TABLE_MGMT_REMOVE} />
        </div>

        <div style={{ marginBottom: 16, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)', marginBottom: 6, textDecoration: 'underline' }}>
            Add Tables — CDDL Disabled (8 steps)
          </div>
          <ProcedureSteps steps={TABLE_MGMT_ADD_NOCDDL} />
        </div>

        <div style={{ paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)', marginBottom: 6, textDecoration: 'underline' }}>
            Add Tables — CDDL Enabled (9 steps — CRITICAL ORDER)
          </div>
          <ProcedureSteps steps={TABLE_MGMT_ADD_CDDL} />
        </div>
      </Section>

      <Section title="Dashboard Health Thresholds" icon="🚦" defaultOpen={false}>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
          Thresholds used by each stage card to color metrics and raise alerts.
        </p>
        <RefTable
          columns={['Stage', 'Metric', '🟡 Yellow', '🔴 Red']}
          rows={THRESHOLDS}
        />
      </Section>

      <ReadmeSection />

    </div>
  );
}
