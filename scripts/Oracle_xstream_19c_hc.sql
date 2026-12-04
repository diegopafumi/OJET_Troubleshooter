REM
REM This healthcheck script is for use on Oracle Database 19 and later
REM 
REM
REM  It  is recommended to run with markup html ON (default is on) and generate an HTML file for web viewing.
REM  Please provide the output in HTML format when Oracle (support or development) requests healthcheck output.
REM  To convert output to a text file viewable with a text editor,
REM    change the HTML ON to HTML OFF in the set markup command
REM  Remember to set up a spool file to capture the output
REM

connect / as sysdba
define hcversion = 'v19.0.20';
alter session set nls_date_format='YYYY-MM-DD HH24:Mi:SS';
alter session set nls_language=american;

SET ARRAYSIZE 100
SET FEEDBACK OFF
SET VERIFY   OFF
SET ECHO     OFF
SET TIMING   OFF
SET HEADING  ON
SET DEFINE \
SET LINESIZE 240 
SET PAGESIZE 50000
SET TRUNCATE OFF
SET NUMWIDTH 15

column v_file_name       new_value v_file_name       noprint;

-- Construct file name for generated HTML output
select 'xstream_hc_'||instance_name||'_'||to_char(sysdate,'YYYYMMDD_HH24MI')||'.html' v_file_name from v$instance;

spool \v_file_name

SET MARKUP HTML ON SPOOL ON PREFORMAT OFF ENTMAP OFF HEAD "" BODY "" TABLE "border='1' width='90%' align='center'"
PROMPT <html> -
<head> <title> XStream HealthCheck</title> </head> -
<body> <style type="text/css"> -
 {font:bold 8pt Arial,Helvetica,Geneva,sans-serif;color:black; background:white;} -
 body {font:bold 8pt Arial,Helvetica,sans-serif;color:black; background:White;} -
 pre  {font:bold 8pt Arial,Helvetica,sans-serif;color:black; background:White;} -
 tr:nth-child(2n) { background-color: #FFFFCC;} tr:nth-child(2n+1) { background-color: white;} -
 th{font:bold 8pt Arial,Helvetica,Geneva,sans-serif; color:White; background:#336699;padding-left:4px; padding-right:4px;padding-bottom:2px} -
 td{font:8pt Arial,Helvetica,Geneva,sans-serif;color:black;vertical-align:top} -
 h1{font:bold 16pt Arial,Helvetica,Geneva,sans-serif;color:#336699;background-color:white;border-bottom:1px solid #cccc99;margin-top:10pt; margin-bottom:0pt;padding:0px 0px 0px 0px;} -
 h2{font:bold 14pt Arial,Helvetica,Geneva,sans-serif;color:#336699;background-color:white;margin-top:0pt; margin-bottom:0pt;} -
 h3{font:bold 10pt Arial,Helvetica,Geneva,sans-serif;color:#336699;background-color:white;margin-top:0pt; margin-bottom:0pt;} -
 href{font:italic 10pt Arial,Helvetica,Geneva,sans-serif;color:blue;background-color:white;margin-top:-10pt;margin-bottom:0pt;padding-left:4px;margin-left:12px;} -
 li{font:10pt Arial,Helvetica,Geneva,sans-serif;color:blue;background-color:white;margin-top:-10pt;margin-bottom:0pt;padding-left:4px;margin-left:12px} -
 ul{font:10pt Arial,Helvetica,Geneva,sans-serif;color:blue;background-color:white;margin-bottom:-10pt;padding-left:4px;margin-left:12px} -
 </style>

prompt <h1> XStream Health Check (\hcversion) </h1>

prompt
prompt <table>
prompt   <tr>
prompt     <td>
prompt	     <ul>
prompt	       <li> <a href="#Summary Overview"> Summary Overview </a></li>
prompt	        <li><a href="#Database Information"> Database Information </a></li>
prompt	        <li><a href="#Notifications"> Notifications </a></li>
prompt        </ul>
prompt	    </td>
prompt	    <td>
prompt	      <ul>
prompt          <li><a href="#XStream Configuration"> XStream Configuration </a></li>
prompt	        <li><a href="#XStream Outbound Server Statistics"> XStream Outbound Server Statistics </a></li>
prompt	        <li><a href="#Apply Statistics"> Apply Statistics </a></li>
prompt	        <li><a href="#Capture Statistics"> Capture Statistics </a></li>
prompt	      </ul>
prompt	    </td>
prompt	    <td>
prompt	      <ul>
prompt	        <li><a href="#XStream Process Wait Analysis"> XStream Process Wait Analysis </a></li>
prompt	      </ul>
prompt	    </td>
prompt    </tr>
prompt  </table>
prompt

prompt <hr>
prompt <h2>  <a name="Summary Overview"> Summary Overview </h2>
prompt <ul>
prompt   <li><a href="#Database"> Database </a></li>
prompt   <li><a href="#Apply Outbound"> Outbound </a></li>
prompt   <li><a href="#Capture"> Capture</a></li>
prompt   <li><a href="#Capture Key Parameters"> Capture Key Parameters </a></li>
prompt   <li><a href="#Count of Capture and Apply processes configured in database by purpose"> Count of Capture and Apply processes configured in database by purpose </a></li>
prompt   <li><a href="#Most recent alerts"> Most recent alerts(max=10) occuring within last 10 days </a></li>
prompt </ul>
prompt

COL NAME HEADING 'Name'
col platform_name format a30 wrap
col current_scn format 99999999999999999
col host Heading 'Host'
col version heading 'Version'
col startup_time heading 'Startup|Time'
col database_role Heading 'Database|Role'

prompt <h3> <a name="Database"> Database </h3>

SELECT db.dbid,db.name, db.platform_name ,i.HOST_NAME HOST
     , i.VERSION, i.instance_number instance,db.cdb ,db.database_role 
     , db.current_scn, db.min_required_capture_change#  
  from v$database db,v$instance i;

prompt <h3> <a name="Capture"> Capture </h3>

col capture_name format a20 heading 'Capture|Name'
col capture_type format a10 heading 'Capture|Type'
col real_time_mine format a8 heading 'RealTime|Mine?'
col source_database format a20 heading 'Source DB|Name'
col purpose format a25 heading 'Purpose'
col status Heading 'Status'
col state Heading 'Current|Capture|State'
col capture_user format a12 Heading 'Capture|User'
col required_checkpoint_scn format 999999999999999999 heading 'Required|Checkpoint|SCN'
col inst_id Heading 'Instance'
col version format a12 Heading 'Capture|Version'
col startup_time heading 'Process|Startup|Time'
col mined_MB Heading 'Redo|Mined|MB'  format 99999999.999
col sent_MB Heading 'Sent to|Extract|Mb'  format 99999999.999
col STATE_CHANGED_TIME  Heading 'Last |State Changed|Time'
col Current_time Heading 'Current|Time'
col capture_lag Heading 'Capture|Lag|seconds'

select SYSDATE Current_time,
   c.capture_name, 
   c.capture_user,
   c.capture_type, 
   decode(cp.value,'N','NO', 'YES') Real_time_mine,
   c.required_checkpoint_scn,
   c.purpose,
   c.version,
   c.logminer_id,
   c.status,
   DECODE (g.STATE,null,'<b> <a href="#Performance Checks">WAITING FOR CLIENT REQUESTS</a> </b>',
                'WAITING FOR INACTIVE DEQUEUERS','<b><a href="#Notification">'||g.state||'</a></b>',
                g.state) State,
   (SYSDATE- g.capture_message_create_time)*86400 capture_lag,
   g.bytes_of_redo_mined/1024/1024 mined_MB,
   g.startup_time,
   g.inst_id,
   c.source_database
  from dba_capture c, gv$xstream_capture g, dba_capture_parameters cp
  where c.capture_name=g.capture_name
  and c.purpose = 'XStream Out'
  and c.capture_name=cp.capture_name and cp.parameter='DOWNSTREAM_REAL_TIME_MINE'
  and c.status='ENABLED' 
union all
select SYSDATE Current_time,  
   c.capture_name, 
   c.capture_user, 
   c.capture_type, 
   decode(cp.value, 'N','NO', 'YES') Real_time_mine,
   c.required_checkpoint_scn,
   c.purpose,
   c.version,
   c.logminer_id,
   c.status,
   'Unavailable',
   NULL,
   NULL,
   NULL,
   NULL,
   c.source_database
  from dba_capture c, dba_capture_parameters cp
  where c.status in ('DISABLED','ABORTED') 
  and c.purpose = 'XStream Out'
  and c.capture_name=cp.capture_name 
  and cp.parameter='DOWNSTREAM_REAL_TIME_MINE'
  order by capture_name;

prompt <h3> <a name="Capture Key Parameters"> Capture Key Parameters </h3>

col parallelism format a11
col sga_size format a12
col max_sga_size format a12
col excludetag format a20
col excludeuser format a20
col getapplops format a10
col getreplicates format a13
col checkpoint_frequency format a20

select cp.capture_name
     , max(case when parameter='PARALLELISM' then value end) parallelism
     , max(case when parameter='_SGA_SIZE' then value end) sga_size
     , max(case when parameter='MAX_SGA_SIZE' then value end) max_sga_size
     , max(case when parameter='_CHECKPOINT_FREQUENCY' then value end) checkpoint_frequency                
  from dba_capture_parameters cp, dba_capture c 
  where c.capture_name=cp.capture_name
  and c.purpose = 'XStream Out'
  group by cp.capture_name;

prompt <h3> <a name="Capture Logminer"> Capture Logminer </h3>

col session_name Heading 'Capture|Name'
col available_txn Heading 'Available|Chunks'
col delivered_txn Heading 'Delivered|Chunks'
col difference Heading 'Ready to Send|Chunks'
col builder_work_size Heading 'Builder|WorkSize'
col prepared_work_size Heading 'Prepared|WorkSize'
col used_memory_size  Heading 'Used|Memory [MBytes]'
col max_memory_size   Heading 'Max|Memory [MBytes]'
col used_mem_pct Heading 'Used|Memory|Percent'

SELECT xo.capture_name, xo.state
     , l.available_txn, l.delivered_txn
     , l.available_txn - l.delivered_txn                   as TXN_DIFFERENCE 
     , l.builder_work_size, l.prepared_work_size
     , round(l.used_memory_size/1024/1024,2)               as used_memory_size
     , round(l.max_memory_size/1024/1024,2)                as max_memory_size
     , round((l.used_memory_size/l.max_memory_size)*100,2) as used_mem_pct
  FROM gv$logmnr_session l, gv$xstream_capture xo
  WHERE xo.logminer_id = l.session_id
  ORDER BY xo.capture_name;

prompt <h3> <a name="Apply Outbound"> Apply Outbound </h3>
WITH gg_txn AS 
  (SELECT component_name
        , COUNT(*) txn 
        , SUM(total_message_count) msgs
     FROM  gv$goldengate_transaction
     GROUP BY component_name
  )
SELECT c.con_id, c.inst_id, c.apply_name
     , SUBSTR(n.state,1,40)                                                              state_anr                  /* ANR */
     , NVL(n.total_available_messages,0)                                                 total_available_messages
     , NVL(n.total_messages_received,0)                                                  total_messages_received
     , SUBSTR(r.state,1,40)                                                              state_apr                  /* APR */
     , NVL(r.total_messages_dequeued,0)                                                  total_messages_dequeued
     , ROUND(sga_used/(1024*1024),2)                                                     memory_used
     , ROUND(sga_allocated/(1024*1024),2)                                                memory_allocated
     , ROUND((sga_used/NULLIF(sga_allocated,0))*100,2) as                                memory_pct
     , SUBSTR(c.state,1,40)                                                              state_apc                  /* APC */
     , NVL(c.total_received,0)                                                           total_received
     , NVL(c.total_assigned,0)                                                           total_assigned
     , NVL(c.total_applied,0)                                                            total_applied
     , NVL(c.unassigned_complete_txns,0)                                                 unassigned_complete_txns
     , TO_CHAR (c.lwm_time,'YYYY-MM-DD HH24:MI:SS')                                      apply_time
  FROM gv$xstream_apply_receiver n, gv$xstream_apply_reader r, gv$xstream_apply_coordinator c, gg_txn t
  WHERE c.apply_name = r.apply_name
  AND   c.apply_name = n.apply_name
  AND   c.apply_name = t.component_name (+)
  AND   c.inst_id = n.inst_id
  ORDER BY c.apply_name; 

prompt <h3> <a name="Count of Capture and Apply processes configured in database by purpose"> Count of Capture and Apply processes configured in database by purpose </h3>

col nmbr heading 'Count'
col type heading 'Process|Type'

select purpose,count(*) nmbr, 'CAPTURE' type
   from dba_capture group by purpose
union all
select purpose, count(*) nmbr, 'APPLY' type 
  from dba_apply group by purpose 
  order by purpose;

prompt <h3> <a name="Most recent alerts"> Most recent alerts(max=10) occuring within last 10 days </h3>

column Instance Heading 'Instance Name|(Instance Number)'

select message_Type
     , creation_time
     , reason
     , suggested_action
     , module_id,object_type
     , host_id
     , instance_name||'   ( '||instance_number||' )' Instance
     , resolution
     , time_suggested
  from dba_alert_history
  where message_group in ('XStream','GoldenGate')  
  and trunc(creation_time) >= sysdate -10 and rownum < 11
  order by creation_time desc;




prompt <hr>
prompt <h2>  <a name="Notifications"> Notifications </h2>
prompt <ul>
prompt   <li><a href="#General Notifications"> General Notifications </a></li>
prompt   <li><a href="#System Checks"> System Checks </a></li>
prompt   <li><a href="#Database Parameter Checks"> Database Parameter Checks</a></li>
prompt   <li><a href="#Configuration Checks"> Configuration Checks </a></li>
prompt   <li><a href="#Performance Checks"> Performance Checks </a></li>
prompt </ul>
prompt

prompt <h3> <a name="General Notifications"> General Notifications </h3>

create or replace function get_parameter(
  param_name        IN varchar2,
  param_value       IN OUT varchar2,
  table_name        IN varchar2,
  table_param_name  IN varchar2,
  table_value       IN varchar2
) return boolean is
  statement varchar2(4000);
begin
  -- construct query 
  statement :=  'select ' || table_value || ' from ' || table_name || ' where ' 
                || table_param_name || '=''' || param_name || '''';

  begin
    execute immediate statement into param_value;
  exception when no_data_found then
    -- data is not found, so return FALSE
    return FALSE;
  end;
  -- data found, so return TRUE
  return TRUE;
end get_parameter;
/

create or replace procedure verify_init_parameter( 
  param_name         IN varchar2, 
  expected_value     IN varchar2,
  verbose            IN boolean,
  more_info          IN varchar2 := NULL,
  more_info2         IN varchar2 := NULL,
  at_least           IN boolean := FALSE,
  is_error           IN boolean := FALSE,
  use_like           IN boolean := FALSE,
  -- may not be necessary
  alert_if_not_found IN boolean := TRUE
) 
is
  current_val_num  NUMBER;
  expected_val_num NUMBER;
  current_value    varchar2(512);
  prefix           varchar2(20);
  matches          boolean := FALSE;
  comparison_str   varchar2(20);
begin
  -- Set prefix as warning or error
  if is_error then
    prefix := '+ <b>ERROR:</b>  ';
  else
    prefix := '+ <b>WARNING:</b>  ';
  end if;

  -- Set comparison string
  if at_least then
    comparison_str := ' at least ';
  elsif use_like then
    comparison_str := ' like ';
  else
    comparison_str := ' set to ';
  end if;

  -- Get value
  if get_parameter(param_name, current_value, 'v$parameter', 'name', 'value') = FALSE 
     and alert_if_not_found then
    -- Value isn't set, so output alert
    dbms_output.put_line(prefix || '<a> The parameter ''' || param_name || ''' should be'
                         || comparison_str || '''' || expected_value 
                         || ''', instead it has been left to its default value.</a>'); 
    if verbose and more_info is not null then
      dbms_output.put_line(more_info);
      if more_info2 is not null then
        dbms_output.put_line(more_info2);
      end if;
    end if;
    dbms_output.put_line('+');
    return;
  end if;

  -- See if the expected value is what is actually set
  if use_like then
    -- Compare with 'like'
    if current_value like '%'||expected_value||'%' then
      matches := TRUE;
    end if;
  elsif at_least then
    -- Do at least
    current_val_num := to_number(current_value);
    expected_val_num := to_number(expected_value);
    if current_val_num >= expected_val_num then
      matches := TRUE;
    end if;
  else
    -- Do normal comparison
    if current_value = expected_value then
      matches := TRUE;
    end if;
  end if;
  
  if matches = FALSE then
    -- The values don't match, so alert
    dbms_output.put_line(prefix || 'The parameter ''' || param_name || ''' should be'
                         || comparison_str || '''' || expected_value 
                         || ''', instead it has the value ''' || current_value || '''.'); 
    if verbose and more_info is not null then
      dbms_output.put_line(more_info);
      if more_info2 is not null then
        dbms_output.put_line(more_info2);
      end if;
    end if;
    dbms_output.put_line('+');
  end if;

end verify_init_parameter;
/

set serveroutput on size 50000
declare
  -- Change the variable below to FALSE if you just want the warnings and errors, not the advice
  verbose                      boolean := TRUE;
  -- By default any errors in dba_apply_error will result in output
  apply_error_threshold        number := 0;          
  -- By default a streams pool usage above 95% will result in output
  streams_pool_usage_threshold number := 95;  
  -- The total number of registered archive logs to have before reporting an error
  registered_logs_threshold    number := 1000;
  -- The total number of days old the oldest archived log should be before reporting an error
  registered_age_threshold     number := 60;  -- days

  row_count number;
  days_old number;
  failed boolean;
  streams_pool_usage number;
  streams_pool_size varchar2(512);

  cursor apply_error is select distinct apply_name from dba_apply_error;
  cursor aborted_apply is 
    select apply_name, error_number, error_message from dba_apply where status='ABORTED';
  cursor aborted_capture is 
    select capture_name, error_number, error_message from dba_capture where status='ABORTED';
  cursor disabled_apply is select apply_name from dba_apply where status='DISABLED';
  cursor disabled_capture is select capture_name from dba_capture where status='DISABLED';
  cursor  unattached_capture is select capture_name from gv$xstream_capture where state='WAITING FOR INACTIVE DEQUEUERS';
  cursor classic_capture is select capture_name from dba_capture where capture_name like 'OGG%$%' and purpose = 'Streams';
  cursor  old_state_time is 
    select capture_name,state,state_changed_time
         , to_char( (SYSDATE- state_changed_time)*1440,'99990.99') mins 
      from gv$xstream_capture where (SYSDATE - state_changed_time ) >.00211;

  cursor ckpt_retention_time is 
     select capture_name
          , DECODE(checkpoint_retention_time,60,'<b>WARNING</b>: Checkpoint Retention time is set too high (60 days) for capture '
                                               ,'<b>INFO</b>: Checkpoint Retention time set to '||checkpoint_retention_time||' days  ') msg
       from dba_capture  
       where purpose = 'XStream Out';

begin
  -- Check for aborted capture processes
  for rec in aborted_capture loop
    dbms_output.put_line('+ <b>ERROR</b>:  Capture ''' || rec.capture_name || ''' has aborted with message ' || 
                         rec.error_message);
  end loop;

  dbms_output.put_line('+');

  -- Check for aborted apply processes
  for rec in aborted_apply loop
    dbms_output.put_line('+ <b>ERROR</b>:  Apply ''' || rec.apply_name || ''' has aborted with message ' || 
                         rec.error_message);
    if verbose then
      if rec.error_number = 26714 then
        dbms_output.put_line('+    This apply aborted because a non-fatal user error has occurred and the ''disable_on_error'' parameter is ''Y''.');
        dbms_output.put_line('+    Please resolve the errors and restart the apply.  Setting the ''disable_on_error'' parameter to ''N'' will prevent');
        dbms_output.put_line('+    apply from aborting on user errors in the future.  Note the errors should still be resolved though.');
        dbms_output.put_line('+');
      elsif rec.error_number = 26688 then
        dbms_output.put_line('+    This apply aborted because a column value in a particular change record belonging to a key was not found.  ');
        dbms_output.put_line('+    For more information, search the trace files for ''26688'' and view the relevant trace file.');
        dbms_output.put_line('+');
      end if;
    end if;
  end loop;

  dbms_output.put_line('+');

  -- Check for disabled capture processes
  for rec in disabled_capture loop
    dbms_output.put_line('+ <b>WARNING</b>:  Capture ''' || rec.capture_name || ''' is disabled');
  end loop;

  dbms_output.put_line('+');

  -- Check for disabled apply processes
  for rec in disabled_apply loop
    dbms_output.put_line('+ <b>WARNING</b>:  Apply ''' || rec.apply_name || ''' is disabled');
  end loop;

  dbms_output.put_line('+');

 -- capture is started but extract is not attached
   for rec in unattached_capture loop
       dbms_output.put_line('+ <b>ERROR</b>:  Capture '''||rec.capture_name||''' is not attached to client. State is WAITING FOR INACTIVE DEQUEUERS');
       dbms_output.put_line('+  Start the XStream Outbound Server client application');
      dbms_output.put_line('+');
   end loop;
 dbms_output.put_line('+');

 -- capture state has not changed for at least 3 minutes 
   for rec in old_state_time loop
       dbms_output.put_line('+ <b>WARNING</b>:    Capture State for  '||rec.capture_name||' has not changed for over '|| rec.mins||' minutes.');
       dbms_output.put_line('+    Last Capture state change timestamp is '||rec.state_changed_time||' State is '||rec.state);
       dbms_output.put_line('+ ');
   end loop;


  -- Check for too many registered archive logs
  begin
    failed := FALSE;
    select count(*) into row_count from dba_registered_archived_log where purgeable = 'NO';
    select (sysdate - min(modified_time)) into days_old from dba_registered_archived_log where purgeable = 'NO';
    if row_count > registered_logs_threshold then 
      failed := TRUE;
      dbms_output.put_line('+ <b>WARNING</b>:  ' || row_count || ' archived logs registered.');
    end if;
    if days_old > registered_age_threshold then
      failed := TRUE;
      dbms_output.put_line('+ <b>WARNING</b>:  The oldest archived log is ' || round(days_old) || ' days old!');
    end if;
    select count(*) into row_count from dba_registered_archived_log where purgeable = 'YES';
    if row_count > registered_logs_threshold/2 then
      dbms_output.put_line('+ <b>WARNING</b>:  There are '|| row_count ||' archived logs ready to be purged from disk.');
      dbms_output.put_line('+          Use the following select to identify unneeded logfiles:');
      dbms_output.put_line('+          select name from dba_registered_archived_log where purgeable = "YES"  ');
    end if;
    
    if failed then
      dbms_output.put_line('+    A restarting Capture process must mine through each registered archive log.');
      dbms_output.put_line('+    To speedup Capture restart, reduce the amount of disk space taken by the archived');
      dbms_output.put_line('+    logs, and reduce Capture metadata, consider moving the first_scn automatically by  ');
      dbms_output.put_line('+    altering the checkpoint_retention_time capture parameter to a lower value ');
      dbms_output.put_line('+    (See the Documentation for more information).  ');
      dbms_output.put_line('+    Note that once the first scn is increased, Capture will no longer be able to mine before');
      dbms_output.put_line('+    this new scn value.');
      dbms_output.put_line('+    Successive moves of the first_scn will remove unneeded registered archive');
      dbms_output.put_line('+    logs only if the files have been removed from disk');
    end if;
  end;
end;
/

prompt <h3> <a name="System Checks"> System Checks </h3>

declare
  -- Change the variable below to FALSE if you just want the warnings and errors, not the advice
  verbose                      boolean := TRUE;
    -- By default a streams pool usage above 95% will result in output
  streams_pool_usage_threshold number := 95;  
  
  row_count number;
  days_old number;
  failed boolean;
  streams_pool_usage number;
  streams_pool_size varchar2(512);

     cursor unrecovered_queue is select queue_schema,queue_name from x$buffered_queues where flags=1;

begin
 -- Check high streams pool usage
  begin 
    select FRUSED_KWQBPMT into streams_pool_usage from x$kwqbpmt;
    select value into streams_pool_size from v$parameter where name = 'streams_pool_size';
    if streams_pool_usage > streams_pool_usage_threshold then
      dbms_output.put_line('+  WARNING:  Streams pool usage for this instance is ' || streams_pool_usage ||
                           '% of ' || streams_pool_size || ' bytes!');
      dbms_output.put_line('+    If this system is processing a typical workload, and no ' ||
                           'other errors exist, consider increasing the streams pool size.');
    end if;
  exception when others then null;
  end;


  dbms_output.put_line('+');

-- Check unrecovered queues
  
    for rec in unrecovered_queue loop
    dbms_output.put_line('+  ERROR: Queue ''' || rec.queue_schema || '.'||rec.queue_name||' has not been recovered normally ' );
    dbms_output.put_line('+         Force recovery by altering the queue ownership to another instance. ');
    dbms_output.put_line('+         Use the DBMS_AQADM.ALTER_QUEUE_TABLE procedure to specify a different instance.');
  end loop;

  dbms_output.put_line('+');

end;
/

prompt <h3> <a name="Database Parameter Checks"> Database Parameter Checks </h3>

declare
  -- Change the variable below to FALSE if you just want the warnings and errors, not the advice
  verbose            boolean := TRUE;
  row_count          number;
  num_downstream_cap number;
  capture_procs      number;
  apply_procs        number;
  newline            varchar2(1) := '
';
begin
  -- Do downstream capture checks
  select count(*) into num_downstream_cap from dba_capture where capture_type = 'DOWNSTREAM';
  if num_downstream_cap > 0 then
    -- We have a downstream capture, so do specific checks
    verify_init_parameter('remote_archive_enable', 'TRUE', verbose, is_error=>TRUE);
  end if;

  verify_init_parameter('streams_pool_size', '0', TRUE, 
                        '+    If this parameter is 0 and sga_target is non-zero, then autotuning of the streams pool is implied.'||newline||
                        '+    If the sga_target parameter is set to 0 and streams_pool_size is 0,'|| newline||
                        '+    10% of the shared pool will be used for XStream.' || newline ||
                        '+    If sga_target is 0, the minimum recommendation for streams_pool_size is 200M.'|| newline||
                        '+      Note you must bounce the database if changing the ',
                        '+    value from zero to a nonzero value.  But if simply increasing this' || newline ||
                        '+    value from an already nonzero value, the database need not be bounced.',
                        at_least=> TRUE);
end;
/

prompt <h3> <a name="Configuration Checks"> Configuration Checks </h3>

declare
  current_value varchar2(4000);

  cursor multiqueues is
    select c.capture_name capture_name, a.apply_name apply_name, 
          c.queue_owner queue_owner, c.queue_name queue_name
      from dba_capture c, dba_apply a
      where c.queue_name = a.queue_name 
      and c.queue_owner = a.queue_owner
      and c.capture_type != 'DOWNSTREAM' 
      and a.purpose = 'XStream In' 
      and c.capture_name not like 'CDC$%';

  cursor nonlogged_tables is 
    select table_owner owner,table_name name 
      from dba_capture_prepared_tables t
      where table_owner in (select distinct(table_owner) 
                              from dba_capture_prepared_tables 
                              where supplemental_log_data_pk='NO' 
                              and supplemental_log_data_fk='NO' 
                              and supplemental_log_data_ui='NO' 
                              and supplemental_log_data_all='NO'
                            minus
                            select schema_name 
                              from dba_capture_prepared_schemas
                           )
      and not exists (select 'X' 
                        from dba_log_groups l 
                        where t.table_owner = l.owner 
                        and t.table_name = l.table_name
                      UNION
                      select 'x' from dba_capture_prepared_database
                     );

  cursor overlapping_rules is
   select a.streams_name sname, a.streams_type stype, 
          a.rule_set_owner rule_set_owner, a.rule_set_name rule_set_name, 
          a.rule_owner owner1, a.rule_name name1, a.streams_rule_type type1, 
          b.rule_owner owner2, b.rule_name name2, b.streams_rule_type type2
     from dba_xstream_rules a, dba_xstream_rules b
    where a.rule_set_owner = b.rule_set_owner 
      and a.rule_set_name = b.rule_set_name
      and a.streams_name = b.streams_name and a.streams_type = b.streams_type
      and a.rule_type = b.rule_type
      and (a.subsetting_operation is null or b.subsetting_operation is null)
      and (a.rule_owner != b.rule_owner or a.rule_name != b.rule_name)
      and ((a.streams_rule_type = 'GLOBAL' and b.streams_rule_type 
            in ('SCHEMA', 'TABLE') and a.schema_name = b.schema_name)
       or (a.streams_rule_type = 'SCHEMA' and b.streams_rule_type = 'TABLE' 
           and a.schema_name = b.schema_name)
       or (a.streams_rule_type = 'TABLE' and b.streams_rule_type = 'TABLE' 
           and a.schema_name = b.schema_name and a.object_name = b.object_name
           and a.rule_name < b.rule_name)
       or (a.streams_rule_type = 'SCHEMA' and b.streams_rule_type = 'SCHEMA' 
           and a.schema_name = b.schema_name and a.rule_name < b.rule_name)
       or (a.streams_rule_type = 'GLOBAL' and b.streams_rule_type = 'GLOBAL' 
           and a.rule_name < b.rule_name))
       order by a.rule_name;

  cursor spilled_apply is
  select a.apply_name
    from dba_apply_parameters p, dba_apply a, gv$buffered_queues q
    where a.queue_owner = q.queue_schema and a.queue_name = q.queue_name
     and a.apply_name = p.apply_name and p.parameter = 'PARALLELISM' 
     and p.value > 1 and (q.cspill_msgs/DECODE(q.cnum_msgs, 0, 1, q.cnum_msgs) * 100) > 25;

  cursor bad_source_db is
    select rule_owner||'.'||rule_name Rule_name, source_database 
    from dba_xstream_rules 
    where source_database not in (select global_name from system.logmnrc_dbname_uid_map);

  cursor qtab_too_long is
     select queue_table name, length(queue_table) len 
     from dba_queues q , dba_apply a 
     where length(queue_table)>24 
     and q.owner=a.queue_owner 
     and q.name=a.queue_name;

  cursor reginfo_invalid is
     select comp_id,status 
       from dba_registry 
       where comp_id in ('CATALOG','CATPROC') 
       and status <> 'VALID';

  cursor version_diff is
     select i.version inst_version,r.version reg_version 
       from v$instance i, dba_registry r 
       where r.comp_id in ('CATALOG','CATPROC') 
       and i.version <> r.version;

  row_count     number;
  capture_count number;
  local_capture_count number := 0;
  verbose       boolean := TRUE;
  overlap_rules boolean := FALSE;
  latency       number;

begin

  -- Check source database names on rules
  for rec in bad_source_db loop
     dbms_output.put_line('+ <b>ERROR</b>:  The rule '||rec.rule_name||' specifies an unknown source database: '||rec.source_database||'.');
     dbms_output.put_line('+       Make sure that the associated capture process has completed processing through the initial dictionary load.');

  end loop;

  -- Check queue table name length
  for rec in qtab_too_long loop
     dbms_output.put_line('+ <b>ERROR</b>:  The queue table name '''||rec.name||''' has length of '||rec.len||
                          ' bytes, it should be 24 bytes or less!');
     dbms_output.put_line('+');
  end loop;
        
  -- Check  Registry Info STATUS
  for rec in reginfo_invalid loop
     dbms_output.put_line('+ <b>ERROR</b>:  The DBA_REGISTRY status information for component '''||rec.comp_id||
      ''' requires attention.  Status is '||rec.status||
                          '. Please recompile the component ');
     dbms_output.put_line('+');
  end loop;                

  -- Check consistent Instance and Registry Info
  for rec in version_diff loop
     dbms_output.put_line('+ <b>ERROR</b>:  The ORACLE_HOME software is '''||rec.inst_version||''' but the database catalog is '||rec.reg_version||
                          '.  CATPATCH must be run successfully to complete the upgrade');
     dbms_output.put_line('+');
  end loop;                

  -- Separate queues for capture and apply
  for rec in multiqueues loop
    dbms_output.put_line('+ <b>WARNING</b>:  the Capture process ''' || rec.capture_name ||
                         ''' and Apply process ''' || rec.apply_name || '''');
    dbms_output.put_line('+    share the same queue ''' || rec.queue_owner || '.' 
                         || rec.queue_name || '''.  If the Apply process is receiving changes');
    dbms_output.put_line('+    from a remote site, a separate queue should be created for'
                         || ' the Apply process.');
  end loop;

  dbms_output.put_line('+');

  -- Make sure it is in archivelog mode
  select count(*) into capture_count from dba_capture where capture_type != 'DOWNSTREAM';
  select count(*) into row_count from v$database where log_mode = 'NOARCHIVELOG';
  if row_count > 0 and capture_count > 0 then
    dbms_output.put_line('+ <b>ERROR</b>:  ARCHIVELOG mode must be enabled for this database.');
    if verbose then
      dbms_output.put_line('+    For a Capture process to function correctly, it'
                           || ' must be able to read the archive logs.');
      dbms_output.put_line('+    Please refer to the documentation to restart the database'
                           || ' in ARCHIVELOG format.');
      dbms_output.put_line('+');
    end if;
  end if;

  -- Basic supplemental logging checks
  -- #1.  If minimal supplemental logging is not enabled, this is an error
  select count(*) into row_count from v$database where SUPPLEMENTAL_LOG_DATA_MIN = 'NO';  
  select count(*) into local_capture_count from dba_capture where capture_type = 'LOCAL';
  if row_count > 0 and local_capture_count > 0 then

    dbms_output.put_line('+ <b>ERROR</b>:  Minimal supplemental logging not enabled.');
    if verbose then 
      dbms_output.put_line('+    For a Capture process to function correctly, at'
                           || ' least minimal supplemental logging should be enabled.');
      dbms_output.put_line('+    Execute ''ALTER DATABASE ADD SUPPLEMENTAL LOG DATA'''
                           || ' to fix this issue.  Note you may need to specify further');
      dbms_output.put_line('+    levels of supplemental logging, see the documentation'
                           || ' for more details.');
      dbms_output.put_line('+');
    end if;
  end if;

  -- #2.  If Primary key database level logging not enabled, there better be some 
  -- log data per prepared table
  select count(*) into row_count from v$database where SUPPLEMENTAL_LOG_DATA_PK = 'NO';
  if row_count > 0 and local_capture_count > 0 then
    for rec in nonlogged_tables loop
      dbms_output.put_line('+ <b>ERROR</b>:  No supplemental logging specified for table '''
                           || rec.owner || '.' || rec.name || '''.');
      if verbose then 
        dbms_output.put_line('+    In order for XStream to work properly, it must' ||
                             ' have key information supplementally logged');
        dbms_output.put_line('+    for each table whose changes are being captured.  ' ||
                             'This system does not have database level primary key information ');
        dbms_output.put_line('logged, thus for each interested table manual logging '
                             || 'must be specified.  Please see the documentation for more info.');
        dbms_output.put_line('+');
      end if;
    end loop;
  end if;

  -- Rules checks
  for rec in overlapping_rules loop
    overlap_rules := TRUE;
    dbms_output.put_line('+ <b>WARNING</b>:  The rule ''' || rec.owner1 || '''.''' || rec.name1 
                         || ''' and ''' || rec.owner2 || '''.''' || rec.name2 
                         || ''' from rule set ''' || rec.rule_set_owner || '''.''' 
                         || rec.rule_set_name || ''' overlap.');
  end loop;

  if overlap_rules and verbose then
    dbms_output.put_line('+    Overlapping rules are a problem especially when rule-based transformations exist.');
    dbms_output.put_line('+    XStream makes no guarantees of which rule in a rule set will evaluate to TRUE,');
    dbms_output.put_line('+    thus overlapping rules will cause inconsistent behavior, and should be avoided.');
  end if;
  dbms_output.put_line('+');

  if verbose then 

    -- Apply has a rule set
    select count(*) into row_count from dba_apply where rule_set_owner is not null 
       and rule_set_name is not null;
    if row_count > 0 then 
      dbms_output.put_line('+ <b>SUGGESTION</b>:  One or more apply processes contain rule sets.');
      dbms_output.put_line('+    If an Apply process will unconditionally apply all incoming');
      dbms_output.put_line('+    messages and no rule-based transformations or apply enqueues are ');
      dbms_output.put_line('+    performed by the Apply process, you should consider removing  ');
      dbms_output.put_line('+    the rule set for via dbms_apply_adm.alter_apply.');
      dbms_output.put_line('+    This will improve Apply performance.');
      dbms_output.put_line('+');
    end if;
  
    -- Apply has parallelism 1
    select count(*) into row_count from dba_apply_parameters where parameter='PARALLELISM' 
       and to_number(value) = 1;
    if row_count > 0 then 
      dbms_output.put_line('+ <b>SUGGESTION</b>:  One or more Apply processes have parallelism 1');
      dbms_output.put_line('+    If your workload consists of many independent transactions');
      dbms_output.put_line('+    and the apply is the bottleneck of your system, ');
      dbms_output.put_line('+    Review the following:');
      dbms_output.put_line('+     If the Purpose column of the apply is like "XStream",');
      dbms_output.put_line('+        Increase the parallelism of the apply process to a multiple of 4 via dbms_apply_adm.set_parameter.');
      dbms_output.put_line('+');
    end if;

    for rec in spilled_apply loop
      begin
        select value into current_value from dba_apply_parameters 
           where parameter='_TXN_BUFFER_SIZE' 
           and apply_name = rec.apply_name;
      exception when no_data_found then
        dbms_output.put_line('+ <b>SUGGESTION</b>:  Apply ''' || rec.apply_name || ''' has parallelism > 1 and queue spilled data.');
        dbms_output.put_line('+');
      end;
    end loop;

    if row_count > 0 then 
      dbms_output.put_line('+ <b>SUGGESTION</b>:  One or more Apply processes have both DML handlers and transformation');
      dbms_output.put_line('+    functions defined.  Both DML handlers and transformations involve expensive');
      dbms_output.put_line('+    PL/SQL operations.  If you notice slow Apply performance, consider performing');
      dbms_output.put_line('+    all PL/SQL operations in either a transformation function or dml handler.');
      dbms_output.put_line('+');
    end if;

    -- Database-level supplemental logging defined but only a few tables replicated
    select count(*) into row_count 
      from v$database where supplemental_log_data_pk = 'YES';
    select count(*) into capture_count 
      from dba_capture_prepared_tables;

    if row_count > 0 and capture_count < 10 and local_capture_count > 0 then
      dbms_output.put_line('+ <b>SUGGESTION</b>:  Database-level supplemental logging enabled but only a few tables');
      dbms_output.put_line('+    prepared for capture.  Database-level supplemental logging could write more');
      dbms_output.put_line('+    information to the redo logs for every update statement in the system.');
      dbms_output.put_line('+    If the number of tables you are interested in is small, you might consider');
      dbms_output.put_line('+    specifying supplemental logging of keys and columns on a per-table basis.');
      dbms_output.put_line('+    See the documentation for more information on per-table supplemental logging.');
      dbms_output.put_line('+');
    end if;
  end if;  
end;
/

prompt <h3> <a name="Performance Checks"> Performance Checks </h3>

declare
  verbose boolean := TRUE;

  -- how far back capture must be before we generate a warning
  capture_latency_threshold    number := 300;  -- seconds
  -- how far back the apply reader must be before we generate a warning
  applyrdr_latency_threshold   number := 600;  -- seconds
  -- how far back the apply coordinator's LWM must be before we generate a warning
  applylwm_latency_threshold   number := 1200;  -- seconds
  -- how many messages should be unconsumed before generating a warning
  unconsumed_msgs_threshold    number := 300000;
  -- percentage of messages spilled before generating a warning
  spill_ratio_threshold        number := 25;
  -- how long queue can be up before signalling a warning
  spill_startup_threshold      number := 3600;  -- seconds
  -- how long logminer can spend spilling before generating a warning
  logminer_spill_threshold     number := 30000000;  -- microseconds 

  complex_rules boolean := FALSE;
  slow_clients boolean := FALSE;

  cursor capture_latency (threshold NUMBER) is 
   select capture_name, 86400 *(available_message_create_time - capture_message_create_time) latency
     from gv$xstream_capture 
    where 86400 *(available_message_create_time - capture_message_create_time) > threshold;

  cursor apply_reader_latency (threshold NUMBER) is 
   select apply_name, 86400 *(dequeue_time - dequeued_message_create_time) latency
     from gv$xstream_apply_reader
    where 86400 *(dequeue_time - dequeued_message_create_time) > threshold;

  cursor apply_lwm_latency (threshold NUMBER) is 
   select r.apply_name, 86400 *(r.dequeue_time - c.lwm_message_create_time) latency
     from gv$xstream_apply_reader r, gv$xstream_apply_coordinator c
    where r.apply# = c.apply# and r.apply_name = c.apply_name 
      and 86400 *(r.dequeue_time - c.lwm_message_create_time) > threshold;

  cursor queue_stats is
  select queue_schema, queue_name, num_msgs, spill_msgs, cnum_msgs, cspill_msgs,
         (cspill_msgs/DECODE(cnum_msgs, 0, 1, cnum_msgs) * 100) spill_ratio,  86400 *(sysdate - startup_time) alive
    from gv$buffered_queues;

  cursor logminer_spill_time (threshold NUMBER) is
  select c.capture_name, l.name, l.value from gv$xstream_capture c, gv$logmnr_stats l
   where c.logminer_id = l.session_id 
     and name = 'microsecs spent in pageout' and value > threshold;  

  cursor complex_rule_sets_cap is
  select capture_name, owner, name from gv$rule_set r, dba_capture c 
   where c.rule_set_owner = r.owner and c.rule_set_name = r.name 
     and r.sql_executions > 0; 

  cursor complex_rule_sets_apply is
  select apply_name, owner, name from gv$rule_set r, dba_apply a
   where a.rule_set_owner = r.owner and a.rule_set_name = r.name 
     and r.sql_executions > 0; 

  cursor client_slow is
    select c.capture_name, c.state,l.available_txn-l.delivered_txn difference from 
         gv$goldengate_capture c, 
         gv$logmnr_session l 
        where c.capture_name = l.session_name 
           and c.state in (NULL, 'WAITING FOR CLIENT REQUESTS', 'WAITING FOR TRANSACTION;WAITING FOR CLIENT');

begin

  for rec in client_slow loop
     dbms_output.put_line('+ <b>WARNING</b>:  Client is slow to request changes ('||rec.difference||' chunks available) from capture '||rec.capture_name);
      dbms_output.put_line('+  Investigate why the client application is slow');
     slow_clients := TRUE;
  end loop;
    if  slow_clients then
       dbms_output.put_line('+  The  WAITING FOR CLIENT REQUESTS state is an indicator to investigate the client application rather than the capture server when there are chunks available from capture.');
       dbms_output.put_line('+');
    end if;


  for rec in capture_latency(capture_latency_threshold) loop
    dbms_output.put_line('+ <b>WARNING</b>:  The latency of the Capture process ''' || rec.capture_name
                         || ''' is ' || to_char(rec.latency, '99999999') || ' seconds!');
    if verbose then
      dbms_output.put_line('+    This measurement shows how far behind the Capture process is in processing the');
      dbms_output.put_line('+    redo log.  This may be due to slowdown in any of the common XStream components:');
      dbms_output.put_line('+    Capture, and/or Apply.  If this latency is chronic and not due');
      dbms_output.put_line('+    to errors, consider the above suggestions for improving Capture, and Apply performance.');
      dbms_output.put_line('+');
    end if;
  end loop;

  for rec in apply_reader_latency(applyrdr_latency_threshold) loop
    dbms_output.put_line('+ <b>WARNING</b>:  The latency of the reader process for Apply ''' || rec.apply_name
                         || ''' is ' || to_char(rec.latency, '99999999') || ' seconds!');
    if verbose then
      dbms_output.put_line('+    This measurement shows how far behind the Apply reader is from when the message was');
      dbms_output.put_line('+    created, which in the normal case is by a Capture process.  In other words, ');
      dbms_output.put_line('+    the time between message creation and message dequeue by the Apply reader is too large.');
      dbms_output.put_line('+    If this latency is chronic and not due to errors, consider the above suggestions ');
      dbms_output.put_line('+    for improving Capture performance.');
      dbms_output.put_line('+');
    end if;
  end loop;

  for rec in apply_lwm_latency(applylwm_latency_threshold) loop
    dbms_output.put_line('+ <b>WARNING</b>:  The latency of the coordinator process for Apply ''' || rec.apply_name
                         || ''' is ' || to_char(rec.latency, '99999999') || ' seconds!');
    if verbose then
      dbms_output.put_line('+    This measurement shows how far behind the low-watermark of the Apply process is');
      dbms_output.put_line('+    from when the message was first created, which in the normal case is by a Capture process.');
      dbms_output.put_line('+    The low-watermark is the most recent transaction (in terms of SCN) that has been');
      dbms_output.put_line('+    successfully applied, for which all previous transactions have also been applied.');
      dbms_output.put_line('+    A high latency can be due to long-running tranactions, many dependent transactions,');
      dbms_output.put_line('+    or slow Capture, or Apply processes.');
      dbms_output.put_line('+');
    end if;
  end loop;

  -- check queue performance
  for rec in queue_stats loop
    if rec.num_msgs > unconsumed_msgs_threshold then
      dbms_output.put_line('+ <b>WARNING</b>:  There are ' || rec.num_msgs || ' unconsumed messages in queue ''' || rec.queue_schema ||
                           '''.''' || rec.queue_name || '''!');
      dbms_output.put_line('+');
    end if;

    if rec.spill_ratio > spill_ratio_threshold and rec.alive > spill_startup_threshold then
      dbms_output.put_line('+ <b>WARNING</b>:  The queue ''' || rec.queue_schema || '''.''' || rec.queue_name || ''' has spilled ' ||
                           round(rec.spill_ratio) || '% of its messages!');
      if verbose then
        dbms_output.put_line('+    Since the queue has been started, some large ratio of messages ');
        dbms_output.put_line('+    have been spilled to disk.  If no errors have occurred which might ');
        dbms_output.put_line('+    have caused the spills in the past (such as an aborted Apply, ');
        dbms_output.put_line('+    and if you do not have long running transactions');
        dbms_output.put_line('+    in your workload, consider increasing the size of the Streams Pool');
        dbms_output.put_line('+    or increasing Apply parallelism.');
      end if;
      dbms_output.put_line('+');
    end if;
  end loop;

   -- logminer spill time
  for rec in logminer_spill_time(logminer_spill_threshold) loop
    dbms_output.put_line('+ <b>WARNING</b>:  Excessive spill time for Capture process ''' 
                          || rec.capture_name || '''!');
    if verbose then
      dbms_output.put_line('+    Spill time implies that the Logminer component used by Capture ');
      dbms_output.put_line('+    does not have enough memory allocated to it.  This condition ');
      dbms_output.put_line('+    occurs when the system workload contains many DDLs and/or LOB');
      dbms_output.put_line('+    transactions.  Consider increasing the size of memory allocated to the');
      dbms_output.put_line('+    Capture process by increasing the ''_SGA_SIZE'' Capture parameter.');
    end if;
    dbms_output.put_line('+');
  end loop;

  -- sql executions in rule sets
  for rec in complex_rule_sets_cap loop
    complex_rules := TRUE;
    dbms_output.put_line('+ <b>WARNING</b>:  Complex rules exist for Capture process ''' 
                          || rec.capture_name || ' and rule set ''' 
                          || rec.owner || '''.''' || rec.name || '''!');
  end loop;

  for rec in complex_rule_sets_apply loop
    complex_rules := TRUE;
    dbms_output.put_line('+ <b>WARNING</b>:  Complex rules exist for Apply process ''' 
                          || rec.apply_name || ' and rule set ''' 
                          || rec.owner || '''.''' || rec.name || '''!');
  end loop;

  if verbose and complex_rules then 
    dbms_output.put_line('+    Complex rules require SQL evaluations per message by a XStream ');
    dbms_output.put_line('+    process.  This slows down performance and should be avoided ');
    dbms_output.put_line('+    if possible.  Examine the rules in the rule set (for example');
    dbms_output.put_line('+    by looking at DBA_RULE_SET_RULES and DBA_RULES) and avoid uses');
    dbms_output.put_line('+    of the ''like'' operator and function/procedure calls in rule'); 
    dbms_output.put_line('+    conditions unless absolutely necessary.'); 
  end if;
  dbms_output.put_line('+');
end;
/

prompt <hr>
prompt <h2> <a name="Database Information"> Database Information </h2>
prompt <ul>
prompt   <li><a href="#Database Information"> Database Information </a></li>
prompt   <li><a href="#Instance Information"> Instance Information </a></li>
prompt   <li><a href="#Database Registry Information"> Database Registry Information</a></li>
prompt   <li><a href="#Database Registry History"> Database Registry History </a></li>
--prompt   <li><a href="#NLS Database Parameters"> NLS Database Parameters </a></li>
prompt   <li><a href="#Global Name"> Global Name </a></li>
prompt   <li><a href="#Key Database parameters"> Key Database parameters </a></li>
prompt   <li><a href="#XStream Administrator"> XStream Administrator </a></li>
prompt   <li><a href="#XStream related Queues in Database"> XStream related Queues in Database </a></li>
prompt   <li><a href="#Minimum Archive Log Necessary to Restart Capture"> Minimum Archive Log Necessary to Restart Capture </a></li>
prompt   <li><a href="#Standby Redo Logs"> Standby Redo Logs </a></li>
prompt </ul>
prompt

prompt <h3> <a name="Database Information"> Database Information </h3>

set numf 9999999999999999999
set pages 9999

COL MIN_LOG FORMAT A7
COL PK_LOG FORMAT A6
COL UI_LOG FORMAT A6
COL FK_LOG FORMAT A6
COL ALL_LOG FORMAT A6
COL FORCE_LOG FORMAT A10
col archive_change# format 999999999999999999
col archivelog_change# format 999999999999999999
COL NAME HEADING 'Name'
col platform_name format a30 wrap
col current_scn format 99999999999999999

SELECT DBid,name,created
     , SUPPLEMENTAL_LOG_DATA_MIN MIN_LOG
     , SUPPLEMENTAL_LOG_DATA_PK PK_LOG
     , SUPPLEMENTAL_LOG_DATA_UI UI_LOG
     , SUPPLEMENTAL_LOG_DATA_FK FK_LOG
     , SUPPLEMENTAL_LOG_DATA_ALL ALL_LOG
     , FORCE_LOGGING FORCE_LOG
     , resetlogs_time,log_mode, archive_change#
     , open_mode,database_role,archivelog_change# 
     , current_scn, min_required_capture_change#
     , platform_id, platform_name 
  from v$database;

prompt <h3> <a name="Instance Information"> Instance Information </h3>

col host format a20 wrap 
col blocked heading 'Blocked?'  format a8
col shutdown_pending Heading 'Shutdown|Pending?' format a8
col parallel Heading 'Parallel' format a8
col archiver Heading 'Archiver'
col active_state Heading 'Active|State' 
col instance heading 'Instance'
col name heading 'Name'
col host Heading 'Host'
col version heading 'Version'
col startup_time heading 'Startup|Time'
col status Heading 'Status'
col logins Heading 'Logins'
col instance_role Heading 'Instance|Role'

select instance_number INSTANCE
     , instance_name NAME
     , HOST_NAME HOST
     , VERSION
     , STARTUP_TIME
     , STATUS
     , PARALLEL
     , ARCHIVER
     , LOGINS
     , SHUTDOWN_PENDING
     , INSTANCE_ROLE
     , ACTIVE_STATE, BLOCKED  
  from gv$instance;

prompt <h3> <a name="Database Registry Information">Database Registry Information </h3>

col comp_id format a10 wrap Head 'Comp_ID'
col comp_name format a35 wrap Head 'Comp_Name'
col version format a10 wrap Head Version
col schema format a10 Head Schema
col modified Head Modified

select comp_id, comp_name,version,status,modified,schema 
  from DBA_REGISTRY;

prompt <h3> <a name="Database Registry History">Database Registry History </h3>

select * from dba_registry_history;

--prompt <h3> <a name="NLS Database Parameters"> NLS Database Parameters </h3>
--
--col parameter format a30 wrap
--col value format a30 wrap
--
--select * from NLS_DATABASE_PARAMETERS;

prompt <h3> <a name="Global Name"> Global Name </h3>

select global_name from global_name;

prompt <h3> <a name="Key Database parameters"> Key Database parameters </h3>

col name HEADING 'Parameter|Name' format a30
col value HEADING 'Parameter|Value' format a15
col description HEADING 'Description' format a60 word

select name,value,description from v$parameter where name in
   ('aq_tm_processes', 'archive_lag_target', 
    'job_queue_processes','_job_queue_interval',
    'shared_pool_size', 'sga_max_size', 
    'memory_max_target','memory_target',
    'sga_target','streams_pool_size',
    'global_names', 'compatible','log_parallelism',
    'logmnr_max_persistent_sessions', 
    'processes', 'sessions'
    );
	
prompt <h3> <a name="XStream Administrator"> XStream Administrator </h3>

column username heading 'Administrator|Name'
column local_privileges Heading 'Local|Privileges' format a10
column access_from_remote Heading 'Remote|Access' format a10

select * from dba_xstream_administrator;

prompt <h3> <a name="XStream related Queues in Database"> XStream related Queues in Database </h3>

COLUMN OWNER HEADING 'Owner' FORMAT A10
COLUMN NAME HEADING 'Queue Name' FORMAT A30
COLUMN QUEUE_TABLE HEADING 'Queue Table' FORMAT A30
COLUMN ENQUEUE_ENABLED HEADING 'Enqueue|Enabled' FORMAT A7
COLUMN DEQUEUE_ENABLED HEADING 'Dequeue|Enabled' FORMAT A7
COLUMN USER_COMMENT HEADING 'Comment' FORMAT A20
COLUMN PRIMARY_INSTANCE HEADING 'Primary|Instance|Owner'FORMAT 999999
column SECONDARY_INSTANCE HEADING 'Secondary|Instance|Owner' FORMAT 999999
COLUMN OWNER_INSTANCE HEADING 'Owner|Instance' FORMAT 999999
column NETWORK_NAME HEADING 'Network|Name' FORMAT A30

SELECT q.OWNER, q.NAME, t.QUEUE_TABLE
     , q.enqueue_enabled, q.dequeue_enabled
     , t.primary_instance, t.secondary_instance, t.owner_instance
     , network_name, q.USER_COMMENT
  FROM DBA_QUEUES q, DBA_QUEUE_TABLES t, DBA_XSTREAM_ADMINISTRATOR u
  WHERE t.OBJECT_TYPE = 'SYS.ANYDATA'
  AND q.owner       = u.username
  AND t.owner       = u.username
  AND q.QUEUE_TABLE = t.QUEUE_TABLE
  AND q.OWNER       = t.OWNER
  order by owner,queue_table,name;

prompt <h3> <a name="Minimum Archive Log Necessary to Restart Capture"> Minimum Archive Log Necessary to Restart Capture </h3>

set serveroutput on
DECLARE
 hScn number := 0;
 lScn number := 0;
 sScn number;
 ascn number;
 alog varchar2(1000);
begin
  select min(start_scn), min(applied_scn) into sScn, ascn
    from dba_capture;

  DBMS_OUTPUT.ENABLE(2000); 

  for cr in (select distinct(a.ckpt_scn)
             from system.logmnr_restart_ckpt$ a
             where a.ckpt_scn <= ascn and a.valid = 1
             and exists (select * from system.logmnr_log$ l
               where a.ckpt_scn between l.first_change# and l.next_change#)
             order by a.ckpt_scn desc)
  loop
    if (hScn = 0) then
       hScn := cr.ckpt_scn;
    else
       lScn := cr.ckpt_scn;
       exit;
    end if;
  end loop;

  if lScn = 0 then
    lScn := sScn;
  end if;

 dbms_output.put_line('Capture will restart from SCN ' || lScn ||' in the following file:');
   for cr in (select name, first_time  
               from DBA_REGISTERED_ARCHIVED_LOG 
               where lScn between first_scn and next_scn order by thread#)
  loop
     dbms_output.put_line(cr.name||' ('||cr.first_time||')');
  end loop;
end;
/

prompt <h3> <a name="Standby Redo Logs"> Standby Redo Logs </h3>

select * from v$standby_log 
  order by thread#,sequence#,first_change#;

select * from v$standby_log 
 order by first_change#,thread#,sequence#;
	

prompt <hr>
prompt <hr>
prompt <h2> <a name="XStream Configuration"> XStream Configuration </h2>
prompt <ul>
prompt   <li><a href="#XStream Outbound Servers"> XStream Outbound Servers </a></li>
prompt   <li><a href="#XStream Outbound Progress Tables"> XStream Outbound Progress Tables </a></li>
prompt   <li><a href="#XStream Rules"> XStream Rules </a></li>
prompt   <li><a href="#XStream Table Subsetting Rules"> XStream Table Subsetting Rules </a></li>
prompt </ul>
prompt

COLUMN source_database     HEADING 'Source|Database'       format a40 wrap
COLUMN server_name         HEADING 'Server|Name'
COLUMN capture_name        HEADING 'Capture|Process'
COLUMN capture_user        HEADING 'Capture|User'
COLUMN committed_data_only HEADING 'Committed|Data Only'
COLUMN start_scn           HEADING 'Start SCN'             format 9999999999999999
COLUMN start_scn_with_time HEADING 'Start SCN|(Time)'      
COLUMN connect_user        Heading 'Connect|User'
Column create_date         Heading 'Create|Date'
Column start_time          Heading 'Start Time'
column username            heading 'Administrator|Name'
column local_privileges    Heading 'Local|Privileges'      format a10
column access_from_remote  Heading 'Remote|Access'         format a10
column queue_owner         Heading 'Queue|Owner'
column queue_name          Heading 'Queue|Name'
column apply_user          Heading 'Apply|User'
column User_comment        Heading 'User|Comment'

prompt <h3> <a name="XStream Outbound Servers"> XStream Outbound Servers </h3>

SELECT server_name
     , status
     , connect_user
     , capture_name
     , source_database
     , start_scn ||' ('|| start_time||')' start_scn_with_time
     , capture_user
     , queue_owner
     , queue_name
     , user_comment
     , create_date
     , committed_data_only
  FROM dba_xstream_outbound
  ORDER by server_name;

prompt <h3> <a name="XStream Outbound Progress Tables"> XStream Outbound Progress Tables </h3>

col processed_low_position format a40 wrap
col applied_low_position   format a40 wrap
col applied_high_position  format a40 wrap
col spill_position         format a40 wrap

SELECT *
  FROM dba_xstream_outbound_progress
  ORDER BY server_name;

prompt <h3> <a name="XStream Rules"> XStream Rules </h3>

col streams_name Head 'Name'
col streams_type head 'Process|Type'
col schema_name Head 'Schema|Name'
col streams_rule_type Head 'Rule|Granularity'
col rule_set_owner Head 'Rule Set|Owner'
col rule_set_name Head 'Rule Set|Name'
col rule_owner Head 'Rule|Owner'
col rule_name Head 'Rule|Name'
col Rule_set_type Head 'Rule Set|Type'
col Rule_type head 'Rule|Type'
col Rule_condition Head 'Rule|Condition'
col object_name Head 'Object|Name'
col dml_condition Head 'DML|Condition'
col original_rule_condition  Head 'Orig Rule|Condition'
col same_rule_condition Head 'Rule Condition|Same as Orig?' format a14
col include_tagged_lcr Head 'Include|Tagged?' format a8
col subsetting_operation Head 'Subsetting|Operation' format a10

select * 
  from dba_xstream_rules
  order by streams_name, streams_type desc, streams_rule_type asc, schema_name,object_name;

prompt <h3> <a name="XStream Table Subsetting Rules"> XStream Table Subsetting Rules </h3>

col NAME format a25 wraP
col object format A25 WRAP
col source_database format a15 wrap
col RULE format a35 wrap
col TYPE format a15 wrap
col dml_condition format a40 wrap

select streams_name NAME,schema_name||'.'||object_name OBJECT
     , RULE_TYPE || 'TABLE RULE' TYPE
     , rule_owner||'.'||rule_name RULE
     , DML_CONDITION , SUBSETTING_OPERATION
  from dba_xstream_rules
  where streams_type = 'APPLY'
  and (dml_condition is not null or subsetting_operation is not null)
  order by 1,2,3;

prompt <hr>

prompt <hr>
prompt <hr>
prompt <h2> <a name="Capture"> Capture Processes </h2> 
prompt <ul>
prompt   <li><a href="#Capture Process Information"> Capture Process Information </a></li>
prompt   <li><a href="#Non-Default Capture Process Parameters"> Non-Default Capture Process Parameters </a></li>
prompt   <li><a href="#Capture Rules configured with High Level XStream Package"> Capture Rules configured with High Level XStream Package </a></li>
prompt   <li><a href="#Capture Rules by Rule Set"> Capture Rules by Rule Set </a></li>
prompt   <li><a href="#Capture Rules with negative Rule Set"> Capture Rules with negative Rule Set </a></li>
prompt   <li><a href="#Capture Rule Transformations by Rule Set"> Capture Rule Transformations by Rule Set </a></li>
prompt   <li><a href="#Registered Log Files for Capture"> Registered Log Files for Capture </a></li>
prompt   <li><a href="#Capture Extra Attributes"> Capture Extra Attributes </a></li>
prompt   <li><a href="#Tables prepared for Capture"> Tables prepared for Capture </a></li>
prompt   <li><a href="#Schemas prepared for Capture"> Schemas prepared for Capture </a></li>
prompt   <li><a href="#Database prepared for Capture"> Database prepared for Capture </a></li>
prompt   <li><a href="#Tables with Supplemental Logging"> Tables with Supplemental Logging </a></li>
prompt   <li><a href="#Table Level Supplemental Log Groups enabled for Capture"> Table Level Supplemental Log Groups enabled for Capture </a></li>
prompt   <li><a href="#Supplementally Logged Columns"> Supplementally Logged Columns </a></li>
prompt </ul>
prompt

col capture_name HEADING 'Capture|Name' format a30 wrap
col status HEADING 'Status' format a10 wrap
col QUEUE HEADING 'Queue' format a25 wrap
col RSN HEADING 'Positive|Rule Set' format a25 wrap
col RSN2 HEADING 'Negative|Rule Set' format a25 wrap
col capture_type HEADING 'Capture|Type' format a10 wrap
col error_message HEADING 'Capture|Error Message' format a60 word
col logfile_assignment HEADING 'Logfile|Assignment'
col checkpoint_retention_time HEADING 'Days to |Retain|Checkpoints'
col Status_change_time HEADING 'Status|Timestamp'
col error_number HEADING 'Error|Number'
col version HEADING 'Version'
col purpose HEADING 'Purpose'

SELECT capture_name, queue_owner||'.'||queue_name QUEUE, capture_type, purpose,status
     , rule_set_owner||'.'||rule_set_name RSN, negative_rule_set_owner||'.'||negative_rule_set_name RSN2
     , checkpoint_retention_time, version, logfile_assignment,error_number, status_change_time, error_message 
  FROM DBA_CAPTURE 
  order by capture_name;

prompt <h3> <a name="Capture Process Information"> Capture Process Information </h3>

col QUEUE HEADING 'Queue' format a25 wrap
col RSN HEADING 'Positive|Rule Set' format a25 wrap
col RSN2 HEADING 'Negative|Rule Set' format a25 wrap
col capture_type HEADING 'Capture|Type' format a10 wrap
col source_database HEADING 'Source|Database' format a30 wrap
col first_scn HEADING 'First|SCN' 
col start_scn HEADING 'Start|SCN'  
col captured_scn HEADING 'Captured|SCN'
col applied_scn HEADING 'Applied|SCN'
col last_enqueued_scn HEADING 'Last|Enqueued|SCN'
col required_checkpoint_scn HEADING 'Required|Checkpoint|SCN'
col max_checkpoint_scn HEADING 'Maximum|Checkpoint|SCN'
col source_dbid HEADING 'Source|Database|ID'
col source_resetlogs_scn HEADING 'Source|ResetLogs|SCN'
col logminer_id HEADING 'Logminer|Session|ID'
col source_resetlogs_time HEADING 'Source|ResetLogs|Time'

SELECT capture_name, capture_type, source_database
     , captured_scn, applied_scn, last_enqueued_scn, required_checkpoint_scn
     , max_checkpoint_scn, first_scn, start_scn ||' ('||start_time||') ' start_scn
     , source_dbid, source_resetlogs_scn, source_resetlogs_time, logminer_id
  FROM DBA_CAPTURE 
  order by capture_name;

prompt <h3> <a name="Non-Default Capture Process Parameters"> Non-Default Capture Process Parameters </h3>

col CAPTURE_NAME  HEADING 'Capture|Name' format a30 wrap
col parameter HEADING 'Parameter|Name' format a28
col value HEADING 'Parameter|Value' format a20
col set_by_user HEADING 'Usr|Set?' format a3

select cp.* from dba_capture_parameters cp, dba_capture c
  where c.capture_name = cp.capture_name
  and c.purpose = 'XStream Out'
  and cp.set_by_user='YES'
  order by cp.capture_name, cp.parameter;

prompt <h3> <a name="Capture Rules configured with High Level XStream Package"> Capture Rules configured with High Level XStream Package </h3>

col NAME Heading 'Capture|Name' format a25 wrap
col object format a45 wrap heading 'Object'

col source_database format a15 wrap
col rule_set_type heading 'Rule Set|Type'
col RULE format a45 wrap  heading 'Rule |Name'
col TYPE format a15 wrap heading 'Rule |Type'
col dml_condition format a40 wrap heading 'Rule|Condition'
col include_tagged_lcr heading 'Tagged|LCRs?' format a7
col same_rule_condition Head 'Rule Condition|Same as Orig?' format a14

select streams_name                                                        CAPTURE_NAME
     , schema_name||'.'||object_name                                       OBJECT
     , rule_set_type
     , SOURCE_DATABASE
     , STREAMS_RULE_TYPE ||' '||Rule_type                                  TYPE 
     , INCLUDE_TAGGED_LCR, same_rule_condition, rule_owner||'.'||rule_name RULE
  from dba_xstream_rules 
  where streams_type ='CAPTURE' 
  order by capture_name,object, source_database, rule_set_type,rule;

prompt <h3> <a name="Capture Rules by Rule Set"> Capture Rules by Rule Set </h3>

col capture_name format a25 wrap  heading 'Capture|Name'
col RULE_SET format a25 wrap heading 'Rule Set|Name'
col RULE_NAME format a25 wrap heading 'Rule|Name'
col condition format a50 wrap heading 'Rule|Condition'
set long 4000 

select c.capture_name
     , rsr.rule_set_owner||'.'||rsr.rule_set_name RULE_SET 
     , rsr.rule_owner||'.'||rsr.rule_name         RULE_NAME
     , r.rule_condition                           CONDITION 
  from dba_rule_set_rules rsr, DBA_RULES r, DBA_CAPTURE c
  where c.purpose          = 'XStream Out'
  and   rsr.rule_name      = r.rule_name 
  and   rsr.rule_owner     = r.rule_owner 
  and   rsr.rule_set_name  = c.rule_set_name
  and   rsr.rule_set_owner = c.rule_set_owner 
  and   c.purpose          = 'XStream Out'
  order by c.capture_name, rsr.rule_set_owner, rsr.rule_set_name;

prompt <h3> <a name="Capture Rules with negative Rule Set"> Capture Rules with negative Rule Set </h3>

select c.capture_name
     , rsr.rule_set_owner||'.'||rsr.rule_set_name RULE_SET 
     , rsr.rule_owner||'.'||rsr.rule_name         RULE_NAME
     , r.rule_condition                           CONDITION 
  from dba_rule_set_rules rsr, DBA_RULES r ,DBA_CAPTURE c
  where c.purpose          = 'XStream Out'
  and   rsr.rule_name      = r.rule_name 
  and   rsr.rule_owner     = r.rule_owner 
  and   rsr.rule_set_name  = c.negative_rule_set_name
  and   rsr.rule_set_owner = c.negative_rule_set_owner 
  and   c.purpose          = 'XStream Out'
  order by rsr.rule_set_owner,rsr.rule_set_name;

prompt <h3> <a name="Capture Rule Transformations by Rule Set"> Capture Rule Transformations by Rule Set </h3>

col RULE_SET format a25 wrap heading 'Rule Set|Name'
col RULE_NAME format a25 wrap heading 'Rule|Name'
col condition format a60 wrap heading 'Rule|Condition'
set long 4000

col action_context_name format a32 wrap
col action_context_value format a32 wrap

select c.capture_name
     , rsr.rule_set_owner||'.'||rsr.rule_set_name RULE_SET
     , r.*
  from dba_rule_set_rules rsr, dba_xstream_transformations r, dba_capture c
  where rsr.rule_name      = r.rule_name
  and   rsr.rule_owner     = r.rule_owner
  and   rsr.rule_set_owner = c.rule_set_owner
  and   rsr.rule_set_name  = c.rule_set_name
  and   c.purpose          = 'XStream Out'
  order by c.capture_name
         , rsr.rule_set_owner,rsr.rule_set_name
         , r.rule_owner, r.rule_name,transform_type desc, step_number, precedence;

prompt <h3> <a name="Registered Log Files for Capture"> Registered Log Files for Capture </h3>

COLUMN CONSUMER_NAME HEADING 'Capture|Process|Name' FORMAT A15
COLUMN SOURCE_DATABASE HEADING 'Source|Database' FORMAT A10
COLUMN SEQUENCE# HEADING 'Sequence|Number' FORMAT 999999
COLUMN NAME HEADING 'Archived Redo Log|File Name' format a35
column first_scn HEADING 'Archived Log|First SCN' 
COLUMN FIRST_TIME HEADING 'Archived Log Begin|Timestamp' 
column next_scn HEADING 'Archived Log|Last SCN' 
COLUMN NEXT_TIME HEADING 'Archived Log Last|Timestamp' 
COLUMN MODIFIED_TIME HEADING 'Archived Log|Registered Time'
COLUMN DICTIONARY_BEGIN HEADING 'Dictionary|Build|Begin' format A6
COLUMN DICTIONARY_END HEADING 'Dictionary|Build|End' format A6
COLUMN PURGEABLE HEADING 'Purgeable|Archive|Log' format a9

SELECT r.CONSUMER_NAME,
       r.SOURCE_DATABASE,
       r.SEQUENCE#, 
       r.NAME, 
       r.first_scn,
       r.FIRST_TIME,
       r.next_scn,
       r.next_time,
       r.MODIFIED_TIME,
       r.DICTIONARY_BEGIN, 
       r.DICTIONARY_END, 
       r.purgeable
  FROM DBA_REGISTERED_ARCHIVED_LOG r, DBA_CAPTURE c
  WHERE r.CONSUMER_NAME = c.CAPTURE_NAME
  AND   c.purpose       = 'XStream Out' 
  ORDER BY source_database, consumer_name, r.first_scn; 

prompt <h3> <a name="Capture Extra Attributes"> Capture Extra Attributes </h3>

COLUMN CAPTURE_NAME HEADING 'Capture Process' FORMAT A30
COLUMN ATTRIBUTE_NAME HEADING 'Attribute Name' FORMAT A15
COLUMN INCLUDE HEADING 'Include Attribute in LCRs?' FORMAT A30
COLUMN ROW_ATTRIBUTE HEADING 'Row' format A3
COLUMN DDL_ATTRIBUTE Heading 'DDL' format A3

select ca.capture_name, ca.attribute_name
     , ca.row_attribute, ca.ddl_attribute, ca.include
  from dba_capture_extra_attributes ca, dba_capture c
  where c.purpose ='XStream Out'
  and c.capture_name = ca.capture_name;

prompt <h3> <a name="Tables prepared for Capture">  Tables prepared for Capture </h3>

col table_owner format a30 HEADING 'Table|Owner'
col table_name format a30 HEADING 'Table|Name'
col timestamp heading 'Timestamp'
col supplemental_log_data_pk HEADING 'PK|Logging'
col supplemental_log_data_ui HEADING 'UI|Logging'
col supplemental_log_data_fk HEADING 'FK|Logging'
col supplemental_log_data_all HEADING 'All|Logging'

select cpt.* from dba_capture_prepared_tables cpt, dba_users u
  where u.username = cpt.table_owner
  and u.oracle_maintained = 'N'
  order by cpt.table_owner, cpt.table_name;

prompt <h3> <a name="Schemas prepared for Capture"> Schemas prepared for Capture </h3>

col schema_name heading 'Schema|Name'
 
select cps.* from dba_capture_prepared_schemas cps, dba_users u
  where u.username = cps.schema_name
  and u.oracle_maintained = 'N'
  order by cps.schema_name;

prompt <h3> <a name="Database prepared for Capture"> Database prepared for Capture </h3>

select * from dba_capture_prepared_database;

prompt <h3> <a name="Tables with Supplemental Logging"> Tables with Supplemental Logging </h3>

col OWNER format a30 wrap
col table_name format a30 wrap

select distinct lg.owner, lg.table_name 
  from dba_log_groups lg, dba_users u
  where u.username        = lg.owner
  and u.oracle_maintained = 'N'
  order by lg.owner, lg.table_name;

prompt <h3> <a name="Table Level Supplemental Log Groups enabled for Capture"> Table Level Supplemental Log Groups enabled for Capture </h3>

col object format a40 wrap
col column_name format a30 wrap
col log_group_name format a25 wrap

select lg.owner||'.'||lg.table_name                                                             OBJECT
     , lg.log_group_name
     , lg.log_group_type
     , decode(lg.always,'ALWAYS','Unconditional','CONDITIONAL','Conditional',NULL,'Conditional') ALWAYS
     , lg.generated
  from dba_log_groups lg, dba_users u
  where u.username        = lg.owner
  and u.oracle_maintained = 'N'
  order by lg.owner,lg.table_name;

prompt <h3> <a name="Supplementally Logged Columns"> Supplementally Logged Columns </h3>

col logging_property heading 'Logging|Property' format a9

select lgc.owner||'.'||lgc.table_name OBJECT
     , lgc.log_group_name
     , lgc.column_name, lgc.position, lgc.logging_property
  from dba_log_group_columns lgc, dba_users u
  where u.username = lgc.owner
  and u.oracle_maintained = 'N'
  order by lgc.owner, lgc.table_name;


prompt <hr>
prompt <h2> <a name="Apply Processes"> Apply Processes </h2>
prompt <ul>
prompt   <li><a href="#Apply Process Information"> Apply Process Information </a></li>
prompt   <li><a href="#Non-Default Apply Process Parameters"> Non-Default Apply Process Parameters </a></li>
prompt   <li><a href="#Apply Rules Configured"> Apply Rules Configured </a></li>
prompt   <li><a href="#Apply Rules by Rule Set"> Apply Rules by Rule Set </a></li>
prompt   <li><a href="#Apply Rules in negative Rule Set"> Apply Rules in negative Rule Set </a></li>
prompt   <li><a href="#Apply Rule Transformations by Rule Set"> Apply Rule Transformations by Rule Set </a></li>
prompt   <li><a href="#Buffered Queue History for last day"> Buffered Queue History for last day </a></li>
prompt   <li><a href="#Suspicious Rules - Check for missing Rules in DBA_RULES"> Suspicious Rules - Check for missing Rules in DBA_RULES </a></li>
prompt   <li><a href="#Suspicious Rules - Check for extra Rules in DBA_RULES"> Suspicious Rules - Check for extra Rules in DBA_RULES </a></li>
prompt   <li><a href="#Suspicious Rules - Check for Rule_Conditions do not match bewteen XStream and Rules"> Suspicious Rules - Check for Rule_Conditions do not match bewteen XStream and Rules </a></li>
prompt   <li><a href="#Suspicious Rules - Check for Source Database Name DOES not match for Capture Rules"> Suspicious Rules - Check for Source Database Name DOES not match for Capture Rules </a></li>
prompt   <li><a href="#Suspicious Rules - Check for Global Rule for Capture specified but Condition not modified"> Suspicious Rules - Check for Global Rule for Capture specified but Condition not modified </a></li>
prompt   <li><a href="#Suspicious Rules - Check for no Rule Set defined for Capture"> Suspicious Rules - Check for no Rule Set defined for Capture </a></li>
prompt   <li><a href="#Suspicious Rules - Check for Apply Rules with no Source Database specified"> Suspicious Rules - Check for Apply Rules with no Source Database specified </a></li>
prompt   <li><a href="#Suspicious Rules - Check for Schema Rules for non_existant Schema"> Suspicious Rules - Check for Schema Rules for non-existant Schema </a></li>
prompt   <li><a href="#Fast Evaluation Rule Set Rules for Queues"> Fast Evaluation Rule Set Rules for Queues </a></li>
prompt </ul>
prompt

col apply_name format a25 wrap heading 'Apply|Name'
col queue format a25 wrap heading 'Queue|Name'
col apply_tag format a7 wrap  heading 'Apply|Tag'
col ruleset format a25 wrap heading 'Rule Set|Name'
col apply_user format a15 wrap heading 'Apply|User'
col apply_captured format a15 wrap heading 'Captured or|User Enqueued'
col RSN HEADING 'Positive|Rule Set' format a25 wrap
col RSN2 HEADING 'Negative|Rule Set' format a25 wrap
col message_delivery_mode HEADING 'Message|Delivery' format a15
col purpose HEADING Purpose format a25

select apply_name
     , purpose
     , status
     , queue_owner||'.'||queue_name                         QUEUE
     , apply_user
     , apply_tag
     , rule_set_owner||'.'||rule_set_name                   RSN
     , negative_rule_set_owner||'.'||negative_rule_set_name RSN2
  from dba_apply
  order by apply_name;

prompt <h3> <a name="Apply Process Information"> Apply Process Information </h3>

col max_applied_message_number HEADING 'Maximum Applied|Message Number' 
col error_message HEADING 'Apply|Error Message' format a60 wrap

select apply_name
     , max_applied_message_number
     , status, status_change_time
     , error_number
     , error_message 
  from dba_apply 
  order by apply_name;

prompt <h3> <a name="Non-Default Apply Process Parameters"> Non-Default Apply Process Parameters </h3>

col APPLY_NAME format a30
col parameter format a28
col value format a28

select ap.* 
  from dba_apply_parameters ap, dba_apply a  
  where  a.apply_name = ap.apply_name
  and    a.purpose ='XStream Out'
  and    (ap.set_by_user = 'YES'  or ap.parameter in ('PARALLELISM','MAX_PARALLELISM'))
  order by ap.apply_name, ap.parameter;

prompt <h3> <a name="Apply Rules Configured"> Apply Rules Configured </h3>

col NAME format a25 wrap heading 'Streams|Name'
col object format a25 wrap heading 'Database|Object'
col source_database format a15 wrap heading 'Source|Database'
col RULE format a35 wrap heading 'Rule|Name'
col RULE format a35 wrap heading 'Rule|Name'
col TYPE format a15 wrap heading 'Rule|Type'
col dml_condition format a40 wrap heading 'Rule|Condition'
col same_rule_condition Head 'Rule Condition|Same as Orig?' format a14

select streams_name                       APPLY_NAME
     , schema_name||'.'||object_name      OBJECT
     , rule_set_type
     , SOURCE_DATABASE
     , STREAMS_RULE_TYPE ||' '||Rule_type TYPE 
     , INCLUDE_TAGGED_LCR
     , same_rule_condition
     , rule_owner||'.'||rule_name         RULE
  from dba_xstream_rules 
  where streams_type  = 'APPLY' 
  order by apply_name, object, source_database, rule_set_type, rule;

prompt <h3> <a name="Apply Rules by Rule Set"> Apply Rules by Rule Set </h3>

col RULE_SET format a25 wrap
col RULE_NAME format a25 wrap
col condition format a60 wrap
set long 4000

select a.apply_name
     , rsr.rule_set_owner||'.'||rsr.rule_set_name RULE_SET 
     , rsr.rule_owner||'.'||rsr.rule_name         RULE_NAME
     , r.rule_condition                           CONDITION 
  from dba_rule_set_rules rsr, dba_rules r, dba_apply a
  where rsr.rule_name      = r.rule_name 
  and   rsr.rule_owner     = r.rule_owner 
  and   rsr.rule_set_owner = a.rule_set_owner
  and   rsr.rule_set_name  = a.rule_set_name
  and   a.purpose          = 'XStream Out'
  order by a.apply_name, rsr.rule_set_owner, rsr.rule_set_name;

prompt <h3> <a name="Apply Rules in negative Rule Set"> Apply Rules in negative Rule Set </h3>

select a.apply_name
     , rsr.rule_set_owner||'.'||rsr.rule_set_name RULE_SET 
     , rsr.rule_owner||'.'||rsr.rule_name         RULE_NAME
     , r.rule_condition                           CONDITION 
  from dba_rule_set_rules rsr, DBA_RULES r ,DBA_APPLY a
  where rsr.rule_name      = r.rule_name 
  and   rsr.rule_owner     = r.rule_owner 
  and   rsr.rule_set_owner = a.negative_rule_set_owner 
  and   rsr.rule_set_name  = a.negative_rule_set_name 
  and   a.purpose          = 'XStream Out'
  order by a.apply_name,  rsr.rule_set_owner, rsr.rule_set_name;

prompt <h3> <a name="Apply Rule Transformations by Rule Set"> Apply Rule Transformations by Rule Set </h3>

col action_context_name format a32 wrap
col action_context_value format a32 wrap
col RULE_SET format a25 wrap
col RULE_NAME format a25 wrap
col condition format a60 wrap
set long 4000

select a.apply_name
     , rsr.rule_set_owner||'.'||rsr.rule_set_name RULE_SET 
     , r.* 
  from dba_rule_set_rules rsr, dba_streams_transformations r, dba_apply a
  where rsr.rule_name      = r.rule_name 
  and   rsr.rule_owner     = r.rule_owner 
  and   rsr.rule_set_name  = a.rule_set_name
  and   rsr.rule_set_owner = a.rule_set_owner
  and   a.purpose          = 'XStream Out'
  order by a.apply_name
         , rsr.rule_set_owner,rsr.rule_set_name
         , r.rule_owner, r.rule_name,transform_type desc, step_number, precedence;


prompt <h3> <a name="Buffered Queue History for last day"> Buffered Queue History for last day </h3>

col snap_id format 999999 HEADING 'Snap ID'
col BEGIN_INTERVAL_TIME format a28 HEADING 'Interval|Begin|Time'
col END_INTERVAL_TIME format a28 HEADING 'Interval|End|Time'
col INSTANCE_NUMBER HEADING 'Instance|Number'
col Queue format a28 wrap Heading 'Queue|Name'
col num_msgs    HEADING 'Current|Number of Msgs|in Queue'
col cnum_msgs   HEADING 'Cumulative|Total Msgs|for Queue'
col spill_msgs  HEADING 'Current|Spilled Msgs|in Queue'
col cspill_msgs HEADING 'Cumulative|Total Spilled|for Queue'
col dbid        HEADING 'Database|Identifier'
col total_spilled_msg HEADING 'Cumulative|Total Spilled|Messages'

select s.begin_interval_time,s.end_interval_time
     , xo.capture_name
     , bq.queue_schema||'.'||bq.queue_name Queue
     , bq.num_msgs, bq.cnum_msgs
     , bq.spill_msgs, bq.cspill_msgs
     ,bq.instance_number
  from  dba_hist_buffered_queues bq, dba_hist_snapshot s, dba_xstream_outbound xo
  where bq.snap_id           = s.snap_id   
  and   s.end_interval_time >= systimestamp-1
  and   bq.queue_schema      = xo.queue_owner
  and   bq.queue_name        = xo.queue_name
  order by bq.queue_schema,bq.queue_name,s.end_interval_time;

prompt <h3> <a name="Suspicious Rules - Check for missing Rules in DBA_RULES"> Suspicious Rules - Check for missing Rules in DBA_RULES </h3>

col object    format a45 wrap
col rule_name format a30
col rule      format a45 wrap

prompt Rows are returned if a rule is defined in DBA_XSTREAM_TABLE_RULES (or SCHEMA, GLOBAL, too)
prompt but does not exist in the DBA_RULES view.
prompt

select rule_owner,rule_name from dba_xstream_rules 
MINUS
select rule_owner,rule_name from dba_rules;

prompt <h3> <a name="Suspicious Rules - Check for extra Rules in DBA_RULES"> Suspicious Rules - Check for extra Rules in DBA_RULES </h3>
prompt Rows are returned if a rule is defined in the DBA_RULES view 
prompt but does not exist in the DBA_XSTREAM_RULES view.
prompt

select rule_owner,rule_name from dba_rules 
MINUS 
select rule_owner,rule_name from dba_xstream_rules;

prompt <h3> <a name="Suspicious Rules - Check for Rule_Conditions do not match bewteen XStream and Rules"> Suspicious Rules - Check for Rule_Conditions do not match bewteen XStream and Rules </h3>
prompt Rows are returned if the rule condition is different between the DBA_XSTREAM_TABLE_RULES view
prompt and the DBA_RULES view.  This indicates that a manual modification has been performed on the 
prompt underlying rule. DBA_XSTREAM_TABLE_RULES always shows the initial configuration rule condition. 
prompt

select s.streams_type, s.streams_name
     , r.rule_owner||'.'||r.rule_name RULE
     , r.rule_condition 
  from dba_xstream_rules s, dba_rules r
  where r.rule_name = s.rule_name 
  and  r.rule_owner = s.rule_owner 
  and  dbms_lob.substr(s.rule_condition) != dbms_lob.substr(r.rule_condition);

prompt <h3> <a name="Suspicious Rules - Check for Source Database Name does not match for Capture Rules"> Suspicious Rules - Check for Source Database Name does not match for Capture Rules </h3>
prompt Rows are returned if the source database column in the  DBA_XSTREAM_RULES view
prompt for capture defined at this site does not match the 
prompt global_name of this site.  For capture rules, the source database must match the global_name
prompt of database.  
prompt

select streams_type
     , streams_name
     , r.rule_owner||'.'||r.rule_name RULE 
  from dba_xstream_rules r
  where source_database is not null 
  and source_database != (select global_name from global_name) 
  and streams_type in ('CAPTURE'); 

prompt <h3> <a name="Suspicious Rules - Check for Global Rule for Capture specified but Condition not modified"> Suspicious Rules - Check for Global Rule for Capture specified but Condition not modified </h3>
prompt Rows are returned if a global rule is defined in the DBA_XSTREAM_GLOBAL_RULES view
prompt and the rule condition in the DBA_RULES view has not been modified.  
prompt

select streams_name
     , r.rule_owner||'.'||r.rule_name RULE 
  from dba_xstream_rules s , dba_rules r
  where streams_type = 'CAPTURE' 
  and rule_type='GLOBAL' 
  and r.rule_name=s.rule_name 
  and r.rule_owner=s.rule_owner 
  and dbms_lob.substr(s.rule_condition) = dbms_lob.substr(r.rule_condition);

prompt <h3> <a name="Suspicious Rules - Check for no Rule Set defined for Capture"> Suspicious Rules - Check for no Rule Set defined for Capture </h3>
prompt Capture requires a rule set to be defined to assure that only supported datatypes are captured.
prompt

select capture_name
     , capture_type
     , source_database 
  from dba_capture 
  where rule_set_name is null 
  and negative_rule_set_name is null;

prompt <h3> <a name="Suspicious Rules - Check for Apply Rules with no Source Database specified"> Suspicious Rules - Check for Apply Rules with no Source Database specified </h3>
prompt Rows are returned if no source database is specified in the DBA_XSTREAM_TABLE_RULES 
prompt (SCHEMA,GLOBAL) view.  An apply process can perform transactions from a single source database.  
prompt In a typical replication environment, the source database name must be specified.  In the single
prompt site case where captured events from the source database are handled by an apply process on the
prompt same database, the source database column does not need to be specified. 
prompt

select streams_name
     , s.rule_owner||'.'||s.rule_name     RULE
     , s.schema_name||'.'|| s.object_name OBJECT
  from dba_xstream_rules s, dba_rules r
  where s.streams_type = 'APPLY' 
  and s.source_database is null 
  and r.rule_name=s.rule_name 
  and r.rule_owner=s.rule_owner 
  and dbms_lob.substr(s.rule_condition) = dbms_lob.substr(r.rule_condition);

prompt <h3> <a name="Suspicious Rules - Check for Schema Rules for non_existant Schema"> Suspicious Rules - Check for Schema Rules for non_existant Schema </h3>

select s.streams_type, s.streams_name
     , s.rule_owner||'.'||s.rule_name  RULE
     , s.schema_name
     , ac.nvn_name ACTION_CONTEXT_NAME
     , ac.nvn_value.accessvarchar2()   ACTION_CONTEXT_VALUE
  from dba_xstream_rules s , dba_rules r, dba_users u, table(r.rule_action_context.actx_list) ac
  where s.schema_name is null 
  and   u.username   = s.schema_name 
  and   r.rule_owner = s.rule_owner 
  and   r.rule_name  = s.rule_name 
  and   ac.nvn_value.accessvarchar2() is null;

prompt <h3> <a name="Fast Evaluation Rule Set Rules for Queues"> Fast Evaluation Rule Set Rules for Queues </h3>

col RULE_SET Heading 'Rule Set' format a25 wrap
col RULE_NAME Heading 'Rule' format a25 wrap
col condition Heading 'Rule Condition' format a60  wrap
set long 4000

select rsr.rule_set_owner||'.'||rsr.rule_set_name Rule_set
     , rsr.rule_owner||'.'||rsr.rule_name rule
     , r.rule_condition 
  from dba_rule_set_rules rsr , dba_rules r
  where rsr.rule_set_name like '%_R'
  and   rsr.rule_name  = r.rule_name 
  and   rsr.rule_owner = r.rule_owner
  order by rsr.rule_set_owner, rsr.rule_set_name, rsr.rule_owner, rsr.rule_name;

prompt <h3> <a name="XStream Out Support Mode"> XStream Out Support Mode </h3>
prompt Lists XStream unsupported tables that can be supported with XStream
 
select xs.* 
  from DBA_XSTREAM_OUT_SUPPORT_MODE xs, dba_users u
  where xs.owner = u.username
  and   u.oracle_maintained ='N'
  and   xs.support_mode = 'ID KEY';

prompt <h3> <a name="XStream Sessions order by Action"> XStream Sessions order by Action </h3>
prompt SVR is server connection type:  DED=DEDICATED;  SHR=SHARED 

col module format a30 wrap
col action format a40 wrap
col program format a30
col process format a15 wrap
col SVR format a3 Heading 'SVR'

select inst_id
     , logon_time
     , sid, serial#
     , module, action
     , process
     , program
     , status
     , decode(server,'DEDICATED','DED','SHR') SVR,event 
  from gv$session 
  where module like 'Xstream%'
  order by inst_id, module, action;

prompt <h3> <a name="LOGMNR_SESSION$ Table"> LOGMNR_SESSION$ Table </h3>

select * from system.logmnr_session$;

prompt <h3> <a name="Logminer Parameters"> Logminer Parameters </h3>

SELECT session#, type, scn, name, value
  FROM SYSTEM.logmnr_parameter$
  ORDER BY session#, name; 

prompt <h3> <a name="Logminer Statistics"> Logminer Statistics </h3>

select capture_name, name, value from
  (select 1 priority_order, c.capture_name, name, value
    from gv$xstream_capture c, gv$logmnr_stats l
    where c.logminer_id = l.session_id
    and name in ('bytes paged out', 'pageout time (seconds)',
                  'bytes of redo mined', 'bytes checkpointed',
                  'checkpoint time (seconds)',
                  'resume from low memory', 'distinct txns in queue'
                 )
  union all
  select 2 priority_order, capture_name, name, value  
    from gv$xstream_capture c, gv$logmnr_stats l
    where c.logminer_id = l.session_id
  )   
  order by capture_name,priority_order,name;

col capture_name format a15
column name format a40
column value format a30 

select x.inst_id, x.con_id, c.capture_name, x.name,x.value
  from x$krvxsv x, cdb_capture c
  where value != '0'
  and   c.logminer_id=x.session_id
  and   c.con_id = x.con_id
  and   c.purpose = 'XStream Out'
  order by capture_name, name;

select x.inst_id, x.con_id, c.capture_name, x.name,x.value
  from x$krvxsv x, cdb_capture c
  where value != '0'
  and   c.logminer_id=x.session_id
  and   c.con_id = x.con_id
  and   c.purpose = 'XStream Out'
  order by capture_name, name;

prompt <h3> <a name="Logminer Session Statistics"> Logminer Session Statistics </h3>

select ls.* from  gv$logmnr_session ls, dba_capture c
   where c.capture_name = ls.session_name
   and c.purpose = 'XStream Out'
   order by session_name;

--
-- prompt <h3> <a name="Logminer Cache Objects"> Logminer Cache Objects </h3>
-- prompt Objects of interest to XStream from each source database
--
-- col count(*) format 9999999999999999  heading 'Number of|Interesting|DB Objects';
--
-- select logmnr_uid, count(*) 
--   from system.logmnrc_gtlo
--   group by logmnr_uid;
--
-- prompt Intcol Verification
--
-- select logmnr_uid, obj#, objv#, intcol#
--   from system.logmnrc_gtcs
--   group by logmnr_uid, obj#, objv#, intcol#
--   having count(1) > 1
--   order by 1,2,3,4;
--
-- prompt Segcol Verification  
--
-- select a.logmnr_uid,a.obj#,a.objv#,a.segcol#, a.intcol# 
--   from system.logmnrc_gtcs a
--   where exists ( select 1 from system.logmnrc_gtcs b where
--                            a.logmnr_uid = b.logmnr_uid and
--                            a.obj# = b.obj# and
--                            a.objv# = b.objv# and
--                            a.segcol# = b.segcol# and
--                            a.segcol# <> 0 and
--                            a.intcol# <> b.intcol#);
--

prompt <h3> <a name="LCR Cache Information"> LCR Cache Information </h3>
prompt Internal LCRs

select * from x$kngfl 
  order by streams_name_kngfl,colcount_kngfl;

prompt External LCRs

select * from x$kngfle
   order by streams_name_kngfl,colcount_kngfl;

prompt <h3> <a name="Streams Pool memory Information"> Streams Pool memory Information </h3>

col name heading 'NAME'
col value heading 'VALUE'

select * from x$knlasg;

prompt <h3> Cache statistics summary </h3>

select CAPNAME_KNSTCAPCACHE as capture
     , CACHENAME_KNSTCAPCACHE as cache
     , NUM_LCRS_KNSTCAPCACHE as lcrs
     , NUM_COLS_KNSTCAPCACHE as cols
     , TOTAL_MEM_KNSTCAPCACHE/(1024*1024) as mem 
  from x$knstcapcache order by 1,2;

prompt <h3> Cache statistics detail </h3> 

select * from x$knstcapcache;

prompt <h3> Queue Memory and Flow Control Values </h3>

select * from x$kwqbpmt;

prompt <h3> <a name="PGA Memory"> PGA Memory </h3>

col value format 999999999999999999

select * from gv$pgastat;

prompt <h3> <a name="Current Long Running Transactions"> Current Long Running Transactions </h3>
prompt Current Database transactions open for more than 20 minutes

col runlength HEAD 'Txn Open|Minutes' format 9999.99
col sid HEAD 'Session' format a13
col xid HEAD 'Transaction|ID' format a18
col terminal HEAD 'Terminal' format a10
col program HEAD 'Program' format a27 wrap

select t.inst_id, sid||','||serial# sid,xidusn||'.'||xidslot||'.'||xidsqn xid
     , (sysdate -  start_date ) * 1440 runlength 
     , terminal, program 
  from gv$transaction t, gv$session s 
  where t.addr=s.taddr 
  and (sysdate - start_date) * 1440 > 20  
  order by runlength desc;

prompt <h3> <a name="Streams Pool Advice"> Streams Pool Advice </h3>

col streams_pool_size_factor format 999.99 HEADING 'Stream Pool Size|Factor'
col streams_pool_size_for_estimate HEADING 'Stream Pool Size|Estimate'
col estd_spill_count  HEADING 'Spill Count|Estimated'
col estd_spill_time   HEADING 'Spill Time |Estimated'
col estd_unspill_count  HEADING 'UnSpill Count|Estimated'
col estd_unspill_time   HEADING 'UnSpill Time |Estimated'

select streams_pool_size_factor,streams_pool_size_for_estimate,
       estd_spill_count, estd_spill_time,
       estd_unspill_count, estd_unspill_time      
  from v$streams_pool_advice;

prompt <h3> <a name="Streams Pool Statistics"> Streams Pool Statistics </h3>

col Total_memory_allocated Head 'Total MB Memory |Allocated'
col current_size Head 'Streams Pool|Size'
col SGA_TARGET_value Head 'SGA_TARGET|Value'
col shrink_phase Head 'Shrink|Phase'
col Advice_disabled Head 'Advice|Disabled'

select * 
  from gv$streams_pool_statistics;

select TOTAL_MEMORY_ALLOCATED/(1024*1024) as used_MB
     , CURRENT_SIZE/(1024*1024) as  max_MB
     , decode(current_size, 0, to_number(null),(total_memory_allocated/current_size)*100) as pct_Streams_pool 
  from gv$streams_pool_statistics;

prompt <h3> <a name="Streams Pool Statistics for Capture"> Streams Pool Statistics for Capture </h3>

set serveroutput on
select capture_name
     , sga_used/(1024*1024) as used_MB
     , sga_allocated/(1024*1024) as alloced_MB
     , total_messages_captured as msgs_captured
     , total_messages_enqueued as msgs_enqueued 
  from gv$xstream_capture;

prompt <h3> <a name="Memory Used by Logminer Sessions"> Memory Used by Logminer Sessions </h3>

select session_name
     , l.USED_MEMORY_SIZE/(1024*1024) as used_MB
     , l.MAX_MEMORY_SIZE/(1024*1024) as max_MB
     , (l.USED_MEMORY_SIZE/l.MAX_MEMORY_SIZE)*100 as pct_logminer_mem_used
     , decode(s.current_size, 0,to_number(null),(l.max_memory_size/s.current_size)*100) pct_streams_pool 
  from gv$logmnr_session l, gv$streams_pool_statistics s 
  where l.inst_id=s.inst_id 
  order by session_name;

prompt <hr>
prompt <hr>
prompt <h2> <a name="Capture Statistics"> Capture Statistics <h2>
prompt <ul>
prompt   <li><a href="#Total Memory (Allocated and Used) for Capture processing (capture+logminer)"> Total Memory (Allocated and Used) for Capture processing (capture+logminer) </a></li>
prompt   <li><a href="#Logminer Statistics"> Logminer Statistics </a></li>
prompt   <li><a href="#Open Capture Transactions">  Open Capture Transactions [ Count | Detail] </a></li>
prompt   <li><a href="#Count of large transactions (lcrs>10000)"> Count of large transactions (lcrs>10000) </a></li>
prompt   <li><a href="#Messages in Buffer Queue"> Messages in Buffer Queue </a></li>
prompt </ul>
prompt

COLUMN PROCESS_NAME HEADING "Capture|Process|Number" FORMAT A7
COLUMN CAPTURE_NAME HEADING 'Capture|Name' FORMAT A10
COLUMN SID HEADING 'Session|ID' FORMAT 99999999999999
COLUMN SERIAL# HEADING 'Session|Serial|Number' 
COLUMN STATE HEADING 'State' FORMAT A17
column STATE_CHANGED_TIME HEADING 'Last|State Change|Time'
COLUMN TOTAL_MESSAGES_CAPTURED HEADING 'Redo Entries|Scanned'  
COLUMN TOTAL_MESSAGES_ENQUEUED HEADING 'Total|LCRs|Enqueued'  
COLUMN TOTAL_MESSAGES_CREATED HEADING 'Total|Messages|Created'  
COLUMN CAPTURE_TIME HEADING 'Capture Update|Timestamp'
Column PURPOSE  HEADING 'Capture|Purpose'
column CCA Heading 'CCA?'
column SGA_USED  Heading 'Streams Pool|Used|MB'
column SGA_ALLOCATED Heading 'Streams Pool| Allocated|MB'
column BYTES_MINED Heading 'Redo|Mined|MB '
column SESSION_RESTART_SCN Heading 'SCN at |Startup'

COLUMN LATENCY_SECONDS HEADING 'Latency|Seconds' FORMAT 9999999999999999
COLUMN CREATE_TIME HEADING 'Event Creation|Time' FORMAT A19
COLUMN ENQUEUE_TIME HEADING 'Last|Enqueue |Time' FORMAT A19
COLUMN ENQUEUE_MESSAGE_NUMBER HEADING 'Last Queued|Message Number' FORMAT 9999999999999999
COLUMN ENQUEUE_MESSAGE_CREATE_TIME HEADING 'Last Queued|Message|Create Time'FORMAT A19
COLUMN CAPTURE_MESSAGE_CREATE_TIME HEADING 'Last Redo|Message|Create Time' FORMAT A19
COLUMN CAPTURE_MESSAGE_NUMBER HEADING 'Last Redo|Message Number' FORMAT 9999999999999999
COLUMN AVAILABLE_MESSAGE_CREATE_TIME HEADING 'Available|Message|Create Time' FORMAT A19
COLUMN AVAILABLE_MESSAGE_NUMBER HEADING 'Available|Message Number' FORMAT 9999999999999999
COLUMN STARTUP_TIME HEADING 'Startup Timestamp' FORMAT A19

COLUMN MSG_STATE HEADING 'Message State' FORMAT A13
COLUMN CONSUMER_NAME HEADING 'Consumer' FORMAT A30

COLUMN START_DATE HEADING 'Start Date'
COLUMN LATENCY HEADING 'Latency|Seconds' FORMAT 99999999

SELECT SUBSTR(s.PROGRAM,INSTR(S.PROGRAM,'(')+1,4) PROCESS_NAME,
       c.CAPTURE_NAME,
       C.STARTUP_TIME,
       c.SID,
       c.SERIAL#,
       c.STATE,
       c.state_changed_time,
       c.TOTAL_MESSAGES_CAPTURED,
       c.TOTAL_MESSAGES_ENQUEUED, total_messages_created,
       c.sga_used/1024/1024 sga_used,
       c.sga_allocated/1024/1024 sga_allocated,
       c.bytes_of_redo_mined/1024/1024 bytes_mined,
       c.session_restart_scn
  FROM gv$xstream_capture c, gV$SESSION s
  WHERE c.SID = s.SID AND
        c.SERIAL# = s.SERIAL#  order by c.capture_name;

SELECT capture_name, 
   SYSDATE "Current Time",
   capture_time "Capture Process TS",
   capture_message_number,
   capture_message_create_time ,
   enqueue_time ,
   enqueue_message_number,
   enqueue_message_create_time ,
   available_message_number,
   available_message_create_time    
FROM gv$xstream_capture order by capture_name;

COLUMN processed_scn HEADING 'Logminer Last|Processed Message' FORMAT 9999999999999999
COLUMN AVAILABLE_MESSAGE_NUMBER HEADING 'Last Message|Written to Redo' FORMAT 9999999999999999

SELECT c.capture_name, l.processed_scn, c.available_message_number
  FROM gV$LOGMNR_SESSION l, gv$xstream_capture c
  WHERE c.logminer_id = l.session_id 
  order by c.capture_name;

COLUMN CAPTURE_NAME HEADING 'Capture|Name' FORMAT A15
COLUMN TOTAL_PREFILTER_DISCARDED HEADING 'Prefilter|Events|Discarded' FORMAT 9999999999999999
COLUMN TOTAL_PREFILTER_KEPT HEADING 'Prefilter|Events|Kept' FORMAT 9999999999999999
COLUMN TOTAL_PREFILTER_EVALUATIONS HEADING 'Prefilter|Evaluations' FORMAT 9999999999999999
COLUMN UNDECIDED HEADING 'Undecided|After|Prefilter' FORMAT 9999999999999999
COLUMN TOTAL_FULL_EVALUATIONS HEADING 'Full|Evaluations' FORMAT 9999999999999999

SELECT CAPTURE_NAME,
       TOTAL_PREFILTER_DISCARDED,
       TOTAL_PREFILTER_KEPT,
       TOTAL_PREFILTER_EVALUATIONS,
       (TOTAL_PREFILTER_EVALUATIONS - 
         (TOTAL_PREFILTER_KEPT + TOTAL_PREFILTER_DISCARDED)) UNDECIDED,
       TOTAL_FULL_EVALUATIONS
  FROM gv$xstream_capture order by capture_name;

column elapsed_capture HEADING 'Elapsed Time|Capture|(centisecs)'
column elapsed_rule HEADING 'Elapsed Time|Rule Evaluation|(centisecs)'
column elapsed_enqueue HEADING 'Elapsed Time|Enqueuing Messages|(centisecs)'
column elapsed_lcr HEADING 'Elapsed Time|LCR Creation|(centisecs)'
column elapsed_redo HEADING 'Elapsed Time|Redo Wait|(centisecs)'
column elapsed_Pause HEADING 'Elapsed Time|Paused|(centisecs)'

SELECT CAPTURE_NAME, ELAPSED_CAPTURE_TIME elapsed_capture,  
       elapsed_rule_time elapsed_rule,        
       ELAPSED_ENQUEUE_TIME 
       elapsed_enqueue, 
       ELAPSED_LCR_TIME elapsed_lcr,
       ELAPSED_REDO_WAIT_TIME elapsed_redo, 
       ELAPSED_PAUSE_TIME elapsed_pause,       
       total_messages_created
     , total_messages_enqueued
     , total_full_evaluations 
  from gv$xstream_capture 
  order by capture_name;

prompt <h3> <a name="Total Memory (Allocated and Used) for Capture processing (capture+logminer)"> Total Memory (Allocated and Used) for Capture processing (capture+logminer) </h3>

select capture_name
     , (c.sga_allocated + l.max_memory_size)/(1024*1024) Tot_MB_Alloc
     , (c.sga_used + l.used_memory_size)/(1024*1024) Tot_MB_Used 
  from gv$xstream_capture c, gv$logmnr_session  l
  where c.capture_name = l.session_name 
  order by c.capture_name;

COLUMN CAPTURE_NAME HEADING 'Capture|Name' FORMAT A32
COLUMN NAME         HEADING 'Statistic'    FORMAT A32
COLUMN VALUE        HEADING 'Value'        FORMAT 9999999999999999

select capture_name
     , capture_time
     , state
     , sid
     , serial# 
  from gv$xstream_capture 
  order by capture_name;

prompt <h3> <a name="Open Capture Transactions"> Open Capture Transactions [Count | Detail] </h3>

select COMPONENT_NAME
     , count(*) "Open Transactions" 
     , sum(cumulative_message_count) "Total LCRs" 
  from gv$xstream_transaction 
  where COMPONENT_TYPE='CAPTURE' 
  group by COMPONENT_NAME;

select * from gv$xstream_transaction
  where COMPONENT_TYPE='CAPTURE'
  order by COMPONENT_NAME, first_message_number;

prompt <h3> <a name="Count of large transactions (lcrs>10000)"> Count of large transactions (lcrs>10000) </h3>

select COMPONENT_NAME
     , count(*) "Open Transactions"
     , sum(cumulative_message_count) "Total LCRs" 
  from gv$xstream_transaction 
  where COMPONENT_TYPE='CAPTURE'  
  and cumulative_message_count > 10000 
  group by COMPONENT_NAME;

prompt <h3> <a name="Messages in Buffer Queue"> Messages in Buffer Queue </h3>

col QUEUE format a50 wrap
col "Message Count" format 9999999999999999 heading 'Current Number of|Outstanding|Messages|in Queue'
col "Spilled Msgs" format 9999999999999999 heading 'Current Number of|Spilled|Messages|in Queue'
col "TOtal Messages" format 9999999999999999 heading 'Cumulative |Number| of Messages|in Queue'
col "Total Spilled Msgs" format 9999999999999999 heading 'Cumulative Number|of Spilled|Messages|in Queue'
col "Expired_Msgs" heading 'Current Number of|Expired|Messages|in Queue'

SELECT queue_schema||'.'||queue_name Queue, startup_time
     , num_msgs "Message Count", spill_msgs "Spilled Msgs"
	 , cnum_msgs "Total Messages", cspill_msgs "Total Spilled Msgs"
	 , expired_msgs  
  FROM gv$buffered_queues 
  ORDER BY 1;

prompt <hr>
prompt <h2> <a name="XStream Outbound Server Statistics"> XStream Outbound Server Statistics </h2> 
prompt <ul>
prompt   <li><a href="#XStream Outbound Progress Table"> XStream Outbound Progress Table </a></li>
prompt   <li><a href="#Outbound Apply Progress"> Outbound Apply Progress </a></li>
prompt </ul>
prompt

col sid HEADING 'Session id'
col serial# HEADING 'Serial#'
col state HEADING 'State'
col spid HEADING 'Spid'
col total_messages_sent HEADING 'Total|Messages|Sent'
col Server_name HEADING 'Outbound|Server|Name' format a22 wrap
col total_messages_sent heading 'Total|Messages|Sent' FORMAT 9999999999999999
col MESSAGE_SEQUENCE Heading 'Message within|Current transaction' 
col message_sequence FORMAT 9999999999999999
col last_sent_message_create_time HEADING 'Last Sent Message|Creation|Time'
col last_sent_message_number HEADING 'Last Sent|Message|SCN'
col last_sent_position HEADING 'Last Sent|Position'
col commitscn  Heading 'Source|Commit|SCN'
col commit_position Heading 'Source|Commit|Position'
col bytes_sent Heading 'Total Bytes|Sent'
col committed_data_only Heading 'Committed|Data|Only'
col startup_time Heading 'Server|Startup|Time'
col elapsed_send_time HEADING 'Elapsed|Send|Time'
col Send_time Heading 'Send Time'

select * from gv$xstream_outbound_server 
  order by server_name;

prompt <h3> <a name="XStream Outbound Progress Table"> XStream Outbound Progress Table </h3>

col processed_low_position format a40 wrap
col oldest_position format a40 wrap

select * 
  from dba_xstream_outbound_progress 
  order by server_name;

prompt <h3> <a name="Outbound Apply Progress"> Outbound Apply Progress </h3>

col oldest_message_number HEADING 'Oldest|Message|SCN'
col apply_time HEADING 'Apply|Timestamp'

select ap.* 
  from dba_apply_progress ap, dba_apply a 
  where a.purpose  ='XStream Out' 
  and ap.apply_name=a.apply_name 
  order by 1;

prompt <hr>
prompt <h2> <a name="Apply Statistics"> Apply Statistics </h2> 
prompt <ul>

prompt <ul>
prompt   <li><a href="#Apply Reader Statistics"> Apply Reader Statistics </a></li>
prompt   <li><a href="#Apply Spilled Transactions"> Apply Spilled Transactions </a></li>
prompt   <li><a href="#Apply Coordinator Statistics"> Apply Coordinator Statistics </a></li>
prompt   <li><a href="#Apply Server Statistics"> Apply Server Statistics </a></li>
prompt   <li><a href="#Apply Server Totals"> Apply Server Totals </a></li>
prompt   <li><a href="#Apply Server Details"> Apply Server Details </a></li>
prompt   <li><a href="#Top Wait Event per Apply Server"> Top Wait Event per Apply Server </a></li>
prompt   <li><a href="#Wait events per Apply Server"> Wait events per Apply Server </a></li>
prompt   <li><a href="#Apply Server Transactions ordered by Apply Server-ID"> Apply Server Transactions ordered by Apply Server-ID </a></li>
prompt   <li><a href="#Apply Server Transactions ordered by Source Commit-SCN"> Apply Server Transactions ordered by Source Commit-SCN </a></li>
prompt   <li><a href="#Open XStream Apply Transactions"> Open XStream Apply Transactions [Count | Detail] </a></li>
prompt   <li><a href="#XStream Message Tracking"> XStream Message Tracking </a></li>
prompt   <li><a href="#Rule Set Statistics"> Rule Statistics </a></li>
prompt   <li><a href="#Rule Statistics"> Rule Statistics </a></li>
prompt </ul>
prompt

prompt <h3> <a name="Apply Reader Statistics"> Apply Reader Statistics </h3>

col oldest_scn_num HEADING 'Oldest|SCN'
col apply_name HEADING 'Apply Name'
col apply_captured HEADING 'Captured or|User-Enqueued LCRs'
col process_name HEADING 'Process'
col state HEADING 'STATE'
col total_messages_dequeued HEADING 'Total Messages|Dequeued'
col total_messages_spilled Heading 'Total Messages|Spilled'
col sga_used HEADING 'SGA Used|[MBytes]'
col sga_allocated HEADING 'SGA Allocated|[MBytes]'
col oldest_transaction_id HEADING 'Oldest|Transaction'
col total_in_memory_lcrs HEADING 'Total|in-Memory|LCRs'
col unassigned_complete_txns HEADING 'Unassigned|Complete|Txns'
col auto_txn_buffer_size HEADING 'Auto|TXN Buffer|Size'

SELECT ap.APPLY_NAME
     ,  DECODE(ap.APPLY_CAPTURED,
                'YES','Captured LCRS',
                'NO','User-Enqueued','UNKNOWN') APPLY_CAPTURED
     ,  SUBSTR(s.PROGRAM,INSTR(S.PROGRAM,'(')+1,4) PROCESS_NAME
     ,  r.STATE
     ,  r.TOTAL_MESSAGES_DEQUEUED
     ,  r.TOTAL_MESSAGES_SPILLED
     ,  round(r.SGA_USED/1024/1024,2) sga_used
     ,  round(r.sga_allocated/1024/1024,2) sga_allocated
     ,  oldest_scn_num
     ,  oldest_xidusn||'.'||oldest_xidslt||'.'||oldest_xidsqn oldest_transaction_id
     ,  total_in_memory_lcrs
  FROM gv$xstream_apply_reader r, gV$SESSION s, DBA_APPLY ap
  WHERE r.SID = s.SID 
  AND   r.SERIAL# = s.SERIAL# 
  AND   r.APPLY_NAME = ap.APPLY_NAME
  order by ap.apply_name;

col creation HEADING 'Dequeued Message|Creation|Timestamp'
col last_dequeue HEADING 'Dequeue |Timestamp'
col dequeued_message_number HEADING 'Last |Dequeued Message|Number'
col last_browse_num HEADING 'Last|Browsed Message|Number'
col latency HEADING 'Apply Reader|Latency|(Seconds)'

SELECT APPLY_NAME
     , (DEQUEUE_TIME-DEQUEUED_MESSAGE_CREATE_TIME)*86400 LATENCY
     , TO_CHAR(DEQUEUED_MESSAGE_CREATE_TIME,'HH24:MI:SS MM/DD') CREATION
     , TO_CHAR(DEQUEUE_TIME,'HH24:MI:SS MM/DD') LAST_DEQUEUE
     , DEQUEUED_MESSAGE_NUMBER
  FROM gv$xstream_apply_reader 
  order by apply_name;

col elapsed_dequeue HEADING 'Elapsed Time|Dequeue|(centisecs)'
col elapsed_schedule HEADING 'Elapsed Time|Schedule|(centisecs)'
col elapsed_spill HEADING 'Elapsed Time|Spill|(centisecs)'
col elapsed_idle HEADING 'Elapsed Time|Idle|(centisecs)'

select apply_name
     , total_messages_dequeued
     , total_messages_spilled
     , elapsed_dequeue_time Elapsed_dequeue
     , elapsed_schedule_time elapsed_schedule
     , elapsed_spill_time elapsed_spill
  from gv$xstream_apply_reader
  order by apply_name;

prompt <h3> <a name="Apply Spilled Transactions"> Apply Spilled Transactions </h3>

col APPLY_NAME	Head 'Apply Name'
col txn_id   HEAD 'Transaction|ID'
col FIRST_SCN	Head 'SCN of First| Message in Txn'
col MESSAGE_COUNT  Head 'Count of |Messages in Txn'
col FIRST_MESSAGE_CREATE_TIME	Head 'First Message|Creation Time'
col SPILL_CREATION_TIME  Head ' Spill |Creation Time'
col transaction_id Head 'XStream|Txn ID'
col first_position Head 'XStream|Position'

select v.apply_name
     , v.xidusn||'.'||v.xidslt||'.'||v.xidsqn txn_id
     , v.first_scn
     , v.first_message_create_time
     , v.message_count
     , v.spill_creation_time
     , v.first_position
     , v.transaction_id
   from dba_apply_spill_txn v, dba_apply a
  where a.apply_name = v.apply_name
  and a.purpose = 'XStream Out'
  order by v.apply_name;

prompt <h3> <a name="Apply Coordinator Statistics"> Apply Coordinator Statistics </h3>

col apply_name HEADING 'Apply Name' format a22 wrap
col process HEADING 'Process' format a7
col RECEIVED HEADING 'Total|Txns|Received' 
col ASSIGNED HEADING 'Total|Txns|Assigned' 
col APPLIED HEADING 'Total|Txns|Applied' 
col STATE HEADING 'State' format a10 word

SELECT apc.APPLY_NAME
     , SUBSTR(s.PROGRAM,INSTR(S.PROGRAM,'(')+1,4) PROCESS
     , apc.STATE
     , apc.TOTAL_RECEIVED RECEIVED
     , apc.TOTAL_ASSIGNED ASSIGNED
     , apc.TOTAL_APPLIED APPLIED
     , apc.unassigned_complete_txns
  FROM gv$xstream_apply_coordinator apc, gv$session s
  WHERE apc.SID = s.SID 
  AND   apc.SERIAL# = s.SERIAL# 
  order by apc.apply_name;

col lwm_msg_ts HEADING 'LWM Message|Creation|Timestamp'
col lwm_msg_nbr HEADING 'LWM Message|SCN'
col lwm_updated HEADING 'LWM Updated|Timestamp'
col hwm_msg_ts HEADING 'HWM Message|Creation|Timestamp'
col hwm_msg_nbr HEADING 'HWM Message|SCN'
col hwm_updated HEADING 'HWM Updated|Timestamp'
col LWM_POSITION HEADING 'XStream LWM|Position'
col HWM_POSITION  HEADING 'XStream HWM|Position'
col PROCESSED_MESSAGE_NUMBER  HEADING 'XStream Processed|Position'

SELECT APPLY_NAME
     , LWM_MESSAGE_CREATE_TIME LWM_MSG_TS
     , LWM_MESSAGE_NUMBER LWM_MSG_NBR
     , LWM_TIME LWM_UPDATED
     , HWM_MESSAGE_CREATE_TIME HWM_MSG_TS
     , HWM_MESSAGE_NUMBER HWM_MSG_NBR
     , HWM_TIME HWM_UPDATED
     , LWM_POSITION
     , HWM_POSITION
     , PROCESSED_MESSAGE_NUMBER
  FROM gv$xstream_apply_coordinator
  order by apply_name;

SELECT APPLY_NAME
     , TOTAL_RECEIVED
     , TOTAL_ASSIGNED
     , TOTAL_APPLIED
     , STARTUP_TIME
     , ELAPSED_SCHEDULE_TIME as elapsed_schedule
     , ELAPSED_IDLE_TIME     as elapsed_idle
  from gv$xstream_apply_coordinator
  order by apply_name;
     
prompt <h3> <a name="Apply Server Statistics"> Apply Server Statistics </h3>

col SRVR format 9999
col ASSIGNED format 9999999999999999 Heading 'Total|Transactions|Assigned'
col MSG_APPLIED heading 'Total|Messages|Applied' FORMAT 9999999999999999
col MESSAGE_SEQUENCE FORMAT 9999999999999999
col applied_message_create_time HEADING 'Applied Message|Creation|Timestamp'
col applied_message_number HEADING 'Last Applied|Message|SCN'
col lwm_updated HEADING 'Applied|Timestamp'
col message_sequence HEADING 'Message|Sequence'
col elapsed_apply_time HEADING 'Elapsed|Apply|Time (cs)'
col elapsed_dequeue_time HEADING 'Elapsed|Dequeue|Time (cs)'
col apply_time Heading 'Apply Time'
col TOTAL_ASSIGNED format 9999999999999999 Heading 'Total|Transactions|Assigned'
col TOTAL_MESSAGES_APPLIED heading 'Total|Messages|Applied' FORMAT 9999999999999999
col cnt HEADING 'Total|Apply|Servers'

prompt <h3> <a name="Apply Server Totals"> Apply Server Totals </h3>

select apply_name
     , count(*) cnt
     , sum(a.total_assigned) total_assigned
     , sum(a.total_messages_applied) total_messages_applied
  from gv$xstream_apply_server a
  group by apply_name  
  order by apply_name;

prompt <h3> <a name="Apply Server Details"> Apply Server Details </h3>

SELECT ap.APPLY_NAME,
       SUBSTR(s.PROGRAM,INSTR(S.PROGRAM,'(')+1,4) PROCESS_NAME,
       a.server_id SRVR,
       a.STATE,
       a.TOTAL_ASSIGNED ASSIGNED,
       a.TOTAL_MESSAGES_APPLIED msg_APPLIED,
       a.APPLIED_MESSAGE_NUMBER, 
       a.APPLIED_MESSAGE_CREATE_TIME ,
       a.MESSAGE_SEQUENCE,
       a.elapsed_dequeue_time
     , a.elapsed_apply_time
     , a.apply_time
  FROM gv$xstream_apply_server a, gV$SESSION s, DBA_APPLY ap
  WHERE a.SID = s.SID 
  AND a.SERIAL# = s.SERIAL# 
  AND a.APPLY_NAME = ap.APPLY_NAME 
  order by a.apply_name, a.server_id;

Col apply_name Heading 'Apply Name' FORMAT A30
Col server_id Heading 'Apply Server Number' FORMAT 99999999
Col event Heading 'Wait Event' FORMAT A64
Col secs Heading 'Seconds Waiting' FORMAT 9999999999999999

prompt <h3> <a name="Top Wait event per server"> Top Wait event per server </h3>

select a.inst_id, a.apply_name, a.server_id, w.event, w.seconds_in_wait secs
  from gv$xstream_apply_server a, gv$session_wait w 
  where a.sid = w.sid   
  order by a.apply_name, a.server_id;

Col apply_name Heading 'Apply Name' FORMAT A30
Col server_id Heading 'Apply Server Number' FORMAT 99999999
Col event Heading 'Wait Event' FORMAT 99999999
Col total_waits Heading 'Total Waits' FORMAT 9999999999999999
Col total_timeouts Heading 'Total Timeouts' FORMAT 9999999999999999
Col time_waited Heading 'Time Waited' FORMAT 9999999999999999
Col average_wait Heading 'Average Wait' FORMAT 9999999999999999
Col max_wait Heading 'Maximum Wait' FORMAT 9999999999999999

prompt <h3> <a name="Wait Events per Apply Server"> Wait Events per Apply Server </h3>

select a.inst_id
     , a.apply_name, a.server_id
     , e.event, e.total_waits, e.total_timeouts
     , e.time_waited, e.average_wait, e.max_wait 
  from gv$xstream_apply_server a, gv$session_event e
  where a.sid = e.sid  
  order by a.apply_name, a.server_id,e.time_waited desc;

col current_txn format a15 wrap

prompt <h3> <a name="Apply Server Transactions ordered by Apply Server-ID"> Apply Server Transactions ordered by Apply Server-ID </h3>

select a.APPLY_NAME, 
   SUBSTR(s.PROGRAM,INSTR(S.PROGRAM,'(')+1,4) PROCESS_NAME,
   server_id SRVR,a.state,
   a.TOTAL_ASSIGNED ASSIGNED,
   a.TOTAL_MESSAGES_APPLIED msg_APPLIED,
   xidusn||'.'||xidslt||'.'||xidsqn CURRENT_TXN,
   commitscn, 
   message_sequence,
   applied_message_number,
   APPLIED_MESSAGE_CREATE_TIME,
   apply_time
  FROM gv$xstream_apply_server a, gV$SESSION s
  WHERE a.SID = s.SID 
  AND a.SERIAL# = s.SERIAL# 
  order by a.apply_name,a.server_id;

prompt <h3> <a name="Apply Server Transactions ordered by Source Commit-SCN"> Apply Server Transactions ordered by Source Commit-SCN </h3>

select a.APPLY_NAME, 
   SUBSTR(s.PROGRAM,INSTR(S.PROGRAM,'(')+1,4) PROCESS_NAME,
   server_id SRVR,a.state,
   a.TOTAL_ASSIGNED ASSIGNED,
   a.TOTAL_MESSAGES_APPLIED msg_APPLIED,
   xidusn||'.'||xidslt||'.'||xidsqn CURRENT_TXN,
   commitscn, 
   message_sequence,
   applied_message_number,
   APPLIED_MESSAGE_CREATE_TIME,
   apply_time
  FROM gv$xstream_apply_server a, gV$SESSION s
  WHERE a.SID = s.SID 
  AND a.SERIAL# = s.SERIAL# 
  order by a.apply_name ,a.commitscn;

prompt <h3> <a name="Open XStream Apply Transactions"> Open XStream Apply Transactions Count </h3>

select component_name, count(*) "Open Transactions"
     , sum(cumulative_message_count) "Total LCRs" 
  from gv$xstream_transaction 
  where component_type='APPLY' 
  group by component_name;

--
-- select * 
--   from gv$xstream_transaction 
--   where component_type='APPLY' 
--   order by component_name, first_message_number;
--

COLUMN ORIGINAL_CAPTURE_NAME HEADING 'Original|Capture|Process' 
column CLONED_CAPTURE_NAME HEADING 'Cloned|Capture|Process'
column original_queue_owner Heading 'Original|Queue|Owner'
column original_queue_name Heading 'Original|Queue|Name'
column cloned_queue_owner Heading 'Cloned|Queue|Owner'
column cloned_queue_name Heading 'Cloned|Queue|Name'
column Original_capture_status HEADING 'Original|Capture|Status'
column Cloned_capture_status Heading 'Cloned|Capture|Status'
column ORiGINAL_STREAMS_NAME HEADING 'Original|Streams|Name'
column Streams_type Heading 'Streams|Type'
Column Script_status Heading 'Script|Status'
column LAG Heading 'Lag'
column Job_owner Heading 'Job|Owner'
Column Job_name Heading 'Job|Name'
Column Job_state Heading 'Job|State'
COLUMN ACTION_TYPE HEADING 'Action|Type'
COLUMN STATUS_UPDATE_TIME HEADING 'Status|Update|Time'
COLUMN STATUS HEADING 'Status' 
COLUMN JOB_NEXT_RUN_DATE HEADING 'Next Job|Run Date'
column creation_time Heading 'Creation|Time'
column Action_threshold Heading 'Action|Threshold'
 
prompt <h3> <a name="XStream Message Tracking"> XStream Message Tracking </h3>

col message_number Heading 'Message|Number'
col tracking_label Heading 'Tracking|Label'
col Component_name Heading 'Component|Name'
col Component_type Heading 'Component|Type'
col action Heading 'Action'
col action_details Heading 'Action|Details'
col Message_creation_time Heading 'Message Creation|Time'
col tracking_id Heading 'Tracking|ID'
col source_database_name Heading 'Source|Database'
col object_owner Heading 'Owner|Name'
col object_name Heading 'Object|Name'
col command_type Heading 'Command|Type'
col message_position Heading 'Message|Position'

select * from gv$xstream_message_tracking 
  where timestamp > sysdate -1
  order by tracking_label,timestamp;

prompt <h3> <a name="Rule Set Statistics"> Rule Set Statistics </h3>

col name HEADING 'Name'

select * from gv$rule_set;

prompt <h3> <a name="Rule Statistics"> Rule Statistics </h3>

select * from gv$rule;

prompt <hr>
prompt <h2> <a name="XStream Process Wait Analysis"> XStream Process Wait Analysis </h2> 
prompt <ul>
prompt   <li><a href="#Logminer Reader Process"> Logminer Reader Process </a></li>
prompt   <li><a href="#Logminer Preparer Processes"> Logminer Preparer Processes </a></li>
prompt   <li><a href="#Logminer Builder Process"> Logminer Builder Process </a></li>
prompt   <li><a href="#Capture Process"> Capture Process </a></li>
prompt   <li><a href="#Apply Reader Process"> Apply Reader Process </a></li>
prompt   <li><a href="#Apply Coordinator Process"> Apply Coordinator Process </a></li>
prompt   <li><a href="#XStream Outbound Server Processes"> XStream Outbound Server Processes </a></li>
prompt </ul>
prompt

set numf 9999999999999
set pages 9999
set verify OFF

COL BUSY FORMAT A4
COL PERCENTAGE FORMAT 999D9
COL event wrapped

-- This variable controls how many minutes in the past to analyze
DEFINE minutes_to_analyze = 30

prompt <h3> Analysis of last \minutes_to_analyze minutes of XStream processes </h3>

PROMPT Note:  When computing the busiest component, be sure to subtract the percentage where BUSY = 'NO'
PROMPT Note:  'no rows selected' means that the process was performing no busy work, or that no such process exists on the system.
PROMPT Note:  A null Wait Event implies running - either on the cpu or waiting for cpu

prompt <h3> <a name="Logminer Reader Process"> Logminer Reader Process </h3>

COL LOGMINER_READER_NAME FORMAT A30 WRAP
BREAK ON LOGMINER_READER_NAME;
COMPUTE SUM LABEL 'TOTAL' OF PERCENTAGE ON LOGMINER_READER_NAME;
SELECT c.capture_name || ' - reader' as logminer_reader_name, 
       ash_capture.event_count, ash_total.total_count, 
       ash_capture.event_count*100/ash_total.total_count percentage, 
       'YES' busy,
       ash_capture.event
FROM (SELECT SESSION_ID,
             SESSION_SERIAL#,
             EVENT,
             COUNT(sample_time) AS EVENT_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60
       GROUP BY session_id, session_serial#, event) ash_capture,
     (SELECT COUNT(DISTINCT sample_time) AS TOTAL_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60) ash_total,
     v$logmnr_process lp, v$xstream_capture c
  WHERE lp.SID = ash_capture.SESSION_ID 
  AND lp.serial# = ash_capture.SESSION_SERIAL#
  AND lp.role = 'reader' and lp.session_id = c.logminer_id
  ORDER BY logminer_reader_name, percentage;

prompt <h3> <a name="Logminer Preparer Processes"> Logminer Preparer Processes </h3>

COL LOGMINER_PREPARER_NAME FORMAT A30 WRAP
BREAK ON LOGMINER_PREPARER_NAME;
COMPUTE SUM LABEL 'TOTAL' OF PERCENTAGE ON LOGMINER_PREPARER_NAME;
SELECT c.capture_name || ' - preparer' || lp.spid as logminer_preparer_name, 
       ash_capture.event_count, ash_total.total_count, 
       ash_capture.event_count*100/ash_total.total_count percentage, 
       'YES' busy,
       ash_capture.event
FROM (SELECT SESSION_ID,
             SESSION_SERIAL#,
             EVENT,
             COUNT(sample_time) AS EVENT_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60
       GROUP BY session_id, session_serial#, event) ash_capture,
     (SELECT COUNT(DISTINCT sample_time) AS TOTAL_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60) ash_total,
     v$logmnr_process lp, v$xstream_capture c
  WHERE lp.SID = ash_capture.SESSION_ID 
  AND lp.serial# = ash_capture.SESSION_SERIAL#
  AND lp.role = 'preparer' and lp.session_id = c.logminer_id
  ORDER BY logminer_preparer_name, percentage;

prompt <h3> <a name="Logminer Builder Process"> Logminer Builder Process </h3>

COL LOGMINER_BUILDER_NAME FORMAT A30 WRAP
BREAK ON LOGMINER_BUILDER_NAME;
COMPUTE SUM LABEL 'TOTAL' OF PERCENTAGE ON LOGMINER_BUILDER_NAME;
SELECT c.capture_name || ' - builder' as logminer_builder_name, 
       ash_capture.event_count, ash_total.total_count, 
       ash_capture.event_count*100/ash_total.total_count percentage, 
       'YES' busy,
       ash_capture.event
FROM (SELECT SESSION_ID,
             SESSION_SERIAL#,
             EVENT,
             COUNT(sample_time) AS EVENT_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60
       GROUP BY session_id, session_serial#, event) ash_capture,
     (SELECT COUNT(DISTINCT sample_time) AS TOTAL_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60) ash_total,
     v$logmnr_process lp, v$xstream_capture c
  WHERE lp.SID = ash_capture.SESSION_ID 
  AND lp.serial# = ash_capture.SESSION_SERIAL#
  AND lp.role = 'builder' and lp.session_id = c.logminer_id
  ORDER BY logminer_builder_name, percentage;

prompt <h3> <a name="Capture Process"> Capture Process </h3>

COL CAPTURE_NAME FORMAT A30 WRAP
BREAK ON CAPTURE_NAME;
COMPUTE SUM LABEL 'TOTAL' OF PERCENTAGE ON CAPTURE_NAME;
SELECT c.capture_name, 
       ash_capture.event_count, ash_total.total_count, 
       ash_capture.event_count*100/ash_total.total_count percentage, 
       DECODE(ash_capture.event, 
              'Capture: waiting for subscribers to catch up', 'NO',
              'Capture: resolve low memory condition', 'NO',
              'Capture: waiting for archive log', 'NO',
              'YES') busy,
       ash_capture.event
FROM (SELECT SESSION_ID,
             SESSION_SERIAL#,
             EVENT,
             COUNT(sample_time) AS EVENT_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60
       GROUP BY session_id, session_serial#, event) ash_capture,
     (SELECT COUNT(DISTINCT sample_time) AS TOTAL_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60) ash_total,
     v$xstream_capture c
  WHERE c.SID = ash_capture.SESSION_ID 
  and c.serial# = ash_capture.SESSION_SERIAL#
  ORDER BY capture_name, percentage;

prompt <h3> <a name="Apply Reader Process"> Apply Reader Process </h3>

COL APPLY_READER_NAME FORMAT A30 WRAP
BREAK ON APPLY_READER_NAME;
COMPUTE SUM LABEL 'TOTAL' OF PERCENTAGE ON APPLY_READER_NAME;
SELECT a.apply_name as apply_reader_name,
       ash.event_count, ash_total.total_count, 
       ash.event_count*100/ash_total.total_count percentage, 
       DECODE(ash.event, 
              'rdbms ipc message', 'NO',
              'YES') busy,
       ash.event
FROM (SELECT SESSION_ID,
             SESSION_SERIAL#,
             EVENT,
             COUNT(sample_time) AS EVENT_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60
       GROUP BY session_id, session_serial#, event) ash,
     (SELECT COUNT(DISTINCT sample_time) AS TOTAL_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60) ash_total,
     v$xstream_apply_reader a
WHERE a.sid = ash.SESSION_ID and a.serial# = ash.SESSION_SERIAL#
ORDER BY apply_reader_name, percentage;

prompt <h3> Apply Coordinator Process </h3>
prompt <h3> <a name="Apply Coordinator Process"> Apply Coordinator Process </h3>

COL APPLY_COORDINATOR_NAME FORMAT A30 WRAP
BREAK ON APPLY_COORDINATOR_NAME;
COMPUTE SUM LABEL 'TOTAL' OF PERCENTAGE ON APPLY_COORDINATOR_NAME;
SELECT a.apply_name as apply_coordinator_name,
       ash.event_count, ash_total.total_count, 
       ash.event_count*100/ash_total.total_count percentage, 
       'YES' busy,
       ash.event
FROM (SELECT SESSION_ID,
             SESSION_SERIAL#,
             EVENT,
             COUNT(sample_time) AS EVENT_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60
       GROUP BY session_id, session_serial#, event) ash,
     (SELECT COUNT(DISTINCT sample_time) AS TOTAL_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60) ash_total,
     v$xstream_apply_coordinator a
  WHERE a.sid = ash.SESSION_ID 
  and a.serial# = ash.SESSION_SERIAL#
  ORDER BY apply_coordinator_name, percentage;

prompt <h3> <a name="XStream Outbound Server Processes"> XStream Outbound Server Processes </h3>

COL SERVER_NAME FORMAT A30 WRAP
BREAK ON SERVER_NAME;
COMPUTE SUM LABEL 'TOTAL' OF PERCENTAGE ON SERVER_NAME;
SELECT a.server_name ,
       ash.event_count, ash_total.total_count, 
       ash.event_count*100/ash_total.total_count percentage, 
       'YES' busy,
       ash.event
FROM (SELECT SESSION_ID,
             SESSION_SERIAL#,
             EVENT,
             COUNT(sample_time) AS EVENT_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60
       GROUP BY session_id, session_serial#, event) ash,
     (SELECT COUNT(DISTINCT sample_time) AS TOTAL_COUNT
       FROM  v$active_session_history
       WHERE sample_time > sysdate - \minutes_to_analyze/24/60) ash_total,
     v$xstream_outbound_server a
  WHERE a.sid = ash.SESSION_ID and a.serial# = ash.SESSION_SERIAL#
  ORDER BY server_name, percentage;

set heading off
select 'STREAMS Health Check (\hcversion) for '||global_name||' on Instance='||instance_name||' generated: '||sysdate o  from global_name, v$instance;

prompt </body>
prompt </html>

spool off
exit
