-- =============================================================================
-- OJET Dashboard — Read-Only Monitoring User
-- =============================================================================
-- Creates a user with the minimum SELECT privileges required by the dashboard.
-- NO execute permissions on DBMS_LOGMNR_D, DBMS_CAPTURE_ADM, or any procedure.
--
-- Run as SYSDBA connected to CDB$ROOT (for CDB) or the database (for non-CDB).
--
-- Usage:
--   CDB:     sqlplus / as sysdba @create_OJET_READER_user.sql
--   non-CDB: sqlplus / as sysdba @create_OJET_READER_user.sql
--            (comment out the CDB section and uncomment non-CDB section below)
-- =============================================================================


-- =============================================================================
-- SECTION 1: CDB ENVIRONMENT  (Oracle Multitenant — most common setup)
-- =============================================================================
-- Common users must be prefixed with C## and created in CDB$ROOT.
-- CONTAINER=ALL propagates session + grants to every PDB automatically.

-- ❶ Create the common user
CREATE USER C##OJET_READER IDENTIFIED BY "OJET_READER"
  CONTAINER = ALL;

-- ❷ Allow connections to CDB$ROOT and all PDBs
GRANT CREATE SESSION TO C##OJET_READER CONTAINER = ALL;

-- ❸ Dynamic performance views (v$ / gv$) — all owned by SYS
--    Grant on the underlying v_$ / gv_$ objects; the v$ public synonyms resolve automatically.
GRANT SELECT ON v_$database                 TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$instance                 TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$parameter                TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$archived_log             TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$archive_dest_status      TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$logmnr_session           TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$managed_standby          TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$session                  TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$transaction              TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$xstream_capture          TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$xstream_outbound_server  TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$xstream_transaction      TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON v_$xstream_apply_reader     TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON gv_$transaction             TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON gv_$propagation_receiver    TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON gv_$xstream_outbound_server TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON gv_$streams_pool_statistics TO C##OJET_READER CONTAINER = ALL;

-- ❹ Data dictionary views (dba_* / dictionary)
--    These are accessible at both CDB$ROOT and PDB level via CONTAINER=ALL.
GRANT SELECT ON dba_apply_error             TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_apply_parameters        TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_apply_spill_txn         TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_capture                 TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_capture_prepared_tables TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_log_groups              TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_registered_archived_log TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_registry_sqlpatch       TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_segments                TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_tablespace_usage_metrics TO C##OJET_READER CONTAINER = ALL;
GRANT SELECT ON dba_xstream_outbound        TO C##OJET_READER CONTAINER = ALL;

-- ❺ Other SYS-owned objects
GRANT SELECT ON sys.global_name             TO C##OJET_READER CONTAINER = ALL;

-- Done — verify:
-- SELECT username, common, con_id FROM cdb_users WHERE username = 'C##OJET_READER';


-- =============================================================================
-- SECTION 2: NON-CDB ENVIRONMENT  (Traditional single-instance / PDB-as-root)
-- =============================================================================
-- Uncomment this section if you are NOT using Oracle Multitenant (CDB=FALSE).

/*
CREATE USER OJET_READER IDENTIFIED BY "OJET_READER";

GRANT CREATE SESSION TO OJET_READER;

-- Dynamic performance views
GRANT SELECT ON v_$database                 TO OJET_READER;
GRANT SELECT ON v_$instance                 TO OJET_READER;
GRANT SELECT ON v_$parameter                TO OJET_READER;
GRANT SELECT ON v_$archived_log             TO OJET_READER;
GRANT SELECT ON v_$archive_dest_status      TO OJET_READER;
GRANT SELECT ON v_$logmnr_session           TO OJET_READER;
GRANT SELECT ON v_$managed_standby          TO OJET_READER;
GRANT SELECT ON v_$session                  TO OJET_READER;
GRANT SELECT ON v_$transaction              TO OJET_READER;
GRANT SELECT ON v_$xstream_capture          TO OJET_READER;
GRANT SELECT ON v_$xstream_outbound_server  TO OJET_READER;
GRANT SELECT ON v_$xstream_transaction      TO OJET_READER;
GRANT SELECT ON v_$xstream_apply_reader     TO OJET_READER;
GRANT SELECT ON gv_$transaction             TO OJET_READER;
GRANT SELECT ON gv_$propagation_receiver    TO OJET_READER;
GRANT SELECT ON gv_$xstream_outbound_server TO OJET_READER;
GRANT SELECT ON gv_$streams_pool_statistics TO OJET_READER;

-- Data dictionary views
GRANT SELECT ON dba_apply_error             TO OJET_READER;
GRANT SELECT ON dba_apply_parameters        TO OJET_READER;
GRANT SELECT ON dba_apply_spill_txn         TO OJET_READER;
GRANT SELECT ON dba_capture                 TO OJET_READER;
GRANT SELECT ON dba_capture_prepared_tables TO OJET_READER;
GRANT SELECT ON dba_log_groups              TO OJET_READER;
GRANT SELECT ON dba_registered_archived_log TO OJET_READER;
GRANT SELECT ON dba_registry_sqlpatch       TO OJET_READER;
GRANT SELECT ON dba_segments                TO OJET_READER;
GRANT SELECT ON dba_tablespace_usage_metrics TO OJET_READER;
GRANT SELECT ON dba_xstream_outbound        TO OJET_READER;

GRANT SELECT ON sys.global_name             TO OJET_READER;
*/


-- =============================================================================
-- NOTES
-- =============================================================================
-- 1. Change the password before running in production.
-- 2. In the OJET Dashboard Connection Panel, use:
--      CDB$ROOT service (cdbSid field) for system-level queries
--      PDB service name for table-level checks
-- 3. This user has NO execute privileges on:
--      DBMS_LOGMNR_D          (LogMiner dictionary build)
--      DBMS_CAPTURE_ADM       (prepare table instantiation)
--      DBMS_XSTREAM_ADM       (XStream administration)
--    Those operations must use a separate privileged user if needed.
-- 4. If connecting to a Downstream DB, run this script there as well
--    (Downstream typically has its own CDB with separate grants needed).
-- 5. dba_registry_sqlpatch requires the patch be applied at CDB$ROOT;
--    the view is not accessible from within a PDB in some Oracle releases.
