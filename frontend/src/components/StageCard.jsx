import React from 'react';
import Sparkline from './Sparkline.jsx';

const STAGE_LABELS = {
  'alert-log-primary':    '🔔 Alert Log — Primary DB',
  'alert-log-downstream': '🔔 Alert Log — Downstream DB',
  'archive-logs':  'Archive Logs',
  'redo-shipping': 'Redo Log Shipping',
  'capture':       'Capture Process',
  'streams-pool':  'Streams Pool',
  'transactions':  'LCR Queue / Transactions',
  'outbound':      'Outbound Server (APPLY)',
  'ds-outbound':   'Outbound Server (Downstream)',
  'striim':        'Striim OJET App',
};

function MetricTable({ rows, title, compact = false, wrapClass = '' }) {
  if (!rows || rows.length === 0) return null;

  const cols = Object.keys(rows[0]);
  if (cols.length === 0) return null;

  return (
    <div>
      {title && (
        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 14, marginBottom: 6 }}>
          {title}
        </div>
      )}
      <div className={`data-table-wrap${wrapClass ? ' ' + wrapClass : ''}`}>
        <table className={`data-table${compact ? ' compact-cells' : ''}`}>
          <thead>
            <tr>
              {cols.map(c => <th key={c} data-col={c}>{c.replace(/_/g, ' ')}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {cols.map(c => (
                  <td key={c} data-col={c} className={getCellClass(c, row[c], row)}>
                    {row[c] == null ? '—' : typeof row[c] === 'object' ? JSON.stringify(row[c]) : String(row[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function getCellClass(col, val, row = {}) {
  const v = String(val || '');
  const c = col.toLowerCase();

  // Log availability status — flag missing logs as red
  if (c === 'status' && v.toUpperCase() === 'MISSING REQUIRED LOGS') return 'val-red';

  // Archive dest STATUS column (v$archive_dest_status)
  if (c === 'status' && typeof val === 'string') {
    if (val === 'ERROR')  return 'val-red';
    if (val === 'VALID')  return 'val-green';
  }

  // Striim memory session health — anything other than "Normal" is red
  if (['logminersession', 'capturesession', 'applysession', 'streamspool'].includes(c)) {
    if (v.toLowerCase() !== 'normal') return 'val-red';
    return 'val-green';
  }

  // spillcount = real-time active spill (red if > 0)
  // msgs_spilled = cumulative lifetime counter (informational only — never triggers alarm)
  if (c === 'spillcount') {
    const n = parseFloat(v.replace(/[^0-9.]/g, ''));
    if (!isNaN(n) && n > 0) return 'val-red';
    return 'val-green';
  }

  if (c.includes('status') || c.includes('state')) {
    if (v.toUpperCase().includes('WAITING FOR REDO')) return 'val-red';
    if (['aborted', 'error', 'waiting for subscriber', 'down'].some(s => v.toLowerCase().includes(s))) return 'val-red';
    if (['paused', 'waiting'].some(s => v.toLowerCase().includes(s))) return 'val-yellow';
    if (['running', 'enabled', 'sending', 'attached'].some(s => v.toLowerCase().includes(s))) return 'val-green';
  }
  if (c.includes('lag') || c === 'lag_sec') {
    const n = parseFloat(v);
    if (!isNaN(n)) {
      if (n > 1800) return 'val-red';
      if (n > 300)  return 'val-yellow';
    }
  }
  if (c === 'pct_used') {
    const n = parseFloat(v);
    if (!isNaN(n)) {
      if (n > 95) return 'val-red';
      if (n > 85) return 'val-yellow';
    }
  }
  if (c === 'mem_pct') {
    const n = parseFloat(v);
    if (!isNaN(n)) {
      if (n > 90) return 'val-red';
      if (n > 70) return 'val-yellow';
    }
  }
  if (c === 'total_message_count') {
    const n = parseFloat(v);
    if (!isNaN(n)) {
      if (n > 250000) return 'val-red';
      if (n > 50000)  return 'val-yellow';
    }
  }
  if (c === 'hours_open') {
    const n = parseFloat(v);
    if (!isNaN(n)) {
      if (n > 8)  return 'val-red';
      if (n > 2)  return 'val-yellow';
    }
  }
  if (c === 'captured_apply_diff') {
    const n = parseFloat(v);
    if (!isNaN(n)) {
      if (n > 20000000) return 'val-red';
      if (n > 5000000)  return 'val-yellow';
    }
  }
  if (c === 'checkpoint_gap') {
    const n = parseFloat(v);
    if (!isNaN(n)) {
      if (n > 5000000) return 'val-red';
      if (n > 2000000) return 'val-yellow';
    }
  }
  // util_pct = V$XSTREAM_APPLY_READER — only meaningful when Oracle has allocated
  // substantial SGA. At minimum allocation (<50MB), a high % is normal idle baseline.
  if (c === 'util_pct') {
    const n = parseFloat(v);
    const allocMb = Number(row.ALLOC_MB || row.alloc_mb || 0);
    if (!isNaN(n) && allocMb >= 50) {
      if (n > 90) return 'val-red';
      if (n > 70) return 'val-yellow';
    }
  }
  // usage_pct = V$LOGMNR_SESSION — guard against tiny max allocations
  if (c === 'usage_pct') {
    const n = parseFloat(v);
    const maxMb = Number(row.MAX_MB || row.max_mb || 0);
    if (!isNaN(n) && maxMb >= 10) {
      if (n > 90) return 'val-red';
      if (n > 70) return 'val-yellow';
    }
  }
  if (c === 'gap_size' || c === 'total_missing_in_hole') {
    const n = Number(v);
    if (n > 10) return 'val-red';
    if (n > 0)  return 'val-yellow';
  }
  if (c === 'action') {
    if (v.toUpperCase() === 'KEEP')           return 'val-yellow';
    if (v.toUpperCase() === 'SAFE TO DELETE') return 'val-green';
  }
  if (c === 'error_message') {
    if (v && v.trim()) return 'val-red';
  }
  if (typeof v === 'string' && v.toUpperCase().includes('WAITING FOR REDO')) {
    return 'val-red';
  }
  return '';
}

function flattenStriimOutput(data) {
  // Striim often returns [{ KEYNAME: { actual data } }] — drill one level in
  if (Array.isArray(data) && data.length === 1 && data[0] && typeof data[0] === 'object') {
    const keys = Object.keys(data[0]);
    if (keys.length === 1 && typeof data[0][keys[0]] === 'object' && data[0][keys[0]] !== null) {
      return data[0][keys[0]];  // e.g. [{ Status: {...} }] → {...}
    }
  }
  return data;
}

function StriimOutput({ data, title }) {
  if (data === null || data === undefined) return null;
  const resolved = flattenStriimOutput(data);
  const sectionTitle = (
    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 14, marginBottom: 6 }}>
      {title}
    </div>
  );
  if (Array.isArray(resolved)) {
    if (resolved.length === 0) return <>{sectionTitle}<div style={{ fontSize: 11, color: 'var(--text-muted)', paddingBottom: 4 }}>No data</div></>;
    if (typeof resolved[0] === 'object' && resolved[0] !== null) return <MetricTable rows={resolved} title={title} compact />;
    return <>{sectionTitle}<pre style={{ fontSize: 11, color: 'var(--text-secondary)', margin: 0, whiteSpace: 'pre-wrap' }}>{resolved.join('\n')}</pre></>;
  }
  // Plain object → render as single-row horizontal table (matches Striim output format)
  if (typeof resolved === 'object') return <MetricTable rows={[resolved]} title={title} compact />;
  return <>{sectionTitle}<pre style={{ fontSize: 11, color: 'var(--text-secondary)', margin: 0, whiteSpace: 'pre-wrap' }}>{String(resolved)}</pre></>;
}

function MonTable({ obj }) {
  if (!obj || Object.keys(obj).length === 0) return null;
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 14, marginBottom: 6 }}>
        Mon Metrics
      </div>
      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Field</th><th>Value</th></tr>
          </thead>
          <tbody>
            {Object.entries(obj).map(([k, v]) => (
              <tr key={k}>
                <td style={{ color: 'var(--text-muted)' }}>{k}</td>
                <td>{v != null ? String(v) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatusObjTable({ obj, title }) {
  if (!obj || Object.keys(obj).length === 0) return null;
  return (
    <div>
      {title && (
        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 14, marginBottom: 6 }}>
          {title}
        </div>
      )}
      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Field</th><th>Value</th></tr>
          </thead>
          <tbody>
            {Object.entries(obj).map(([k, v]) => (
              <tr key={k}>
                <td style={{ color: 'var(--text-muted)' }}>{k}</td>
                <td className={getCellClass(k, v)}>
                  {v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function StageCard({ stageData, isOpen, onToggle, sparklineData = {} }) {
  if (!stageData) return null;
  const { stage, health, summary, metrics, alerts } = stageData;
  const label = STAGE_LABELS[stage] || stage;

  const renderMetrics = () => {
    if (stage === 'alert-log-primary' || stage === 'alert-log-downstream') {
      const rows = metrics?.alert_log;
      if (!rows || rows.length === 0) {
        return <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '12px 0' }}>No OJET-related alert log entries in the last 24h.</div>;
      }
      return <MetricTable rows={rows} title="Alert Log Entries (last 48h)" wrapClass="alert-log" />;
    }
    if (stage === 'redo-shipping') {
      return (
        <>
          <MetricTable rows={metrics?.shipping_status} title="Registered Archive Log Status" />
          {metrics?.rfs_processes?.length > 0 && (
            <MetricTable rows={metrics.rfs_processes} title="RFS Processes (Real-time Redo Shipping)" />
          )}
          {metrics?.holes?.length > 0 && (
            <MetricTable rows={metrics.holes} title="⚠ Holes Detected in Redo Log Shipping" />
          )}
        </>
      );
    }
    if (stage === 'capture') {
      return (
        <>
          <MetricTable rows={metrics?.captures}          title="Capture Processes" />
          <MetricTable rows={metrics?.apply_parameters}  title="Apply Parameters (OJET Spill Parameters)" />
          {metrics?.logmnr_session?.length > 0 && (
            <MetricTable rows={metrics.logmnr_session}   title="LogMiner Session Memory" />
          )}
        </>
      );
    }
    if (stage === 'archive-logs') {
      return (
        <>
          <MetricTable rows={metrics?.dictionary_builds} title="Dictionary Builds (last 2d)" />
          <MetricTable rows={metrics?.generation_rate} title="Archive Log Rate (per hour, last 24 hours)" />
          {metrics?.sequence_gaps?.some(r => r.GAP_SIZE > 0) && (
            <MetricTable
              rows={metrics.sequence_gaps.filter(r => r.GAP_SIZE > 0)}
              title="⚠ Sequence Gaps Detected"
            />
          )}
          {metrics?.log_cleanup?.length > 0 && (
            <MetricTable rows={metrics.log_cleanup} title="Archive Log Cleanup Guide" />
          )}
          {metrics?.dest_status?.length > 0 && (
            <MetricTable rows={metrics.dest_status} title="Archive Destination Status" />
          )}
        </>
      );
    }
    if (stage === 'streams-pool') {
      return (
        <>
          <MetricTable rows={metrics?.pool}           title="Streams Pool" />
          {metrics?.spill_txn?.length > 0 && (
            <MetricTable rows={metrics.spill_txn}     title="⚠ Transactions Currently Spilled to Disk" />
          )}
          <MetricTable rows={metrics?.sga_parameters} title="SGA / Memory Parameters" />
          {metrics?.sysaux?.length > 0 && (
            <MetricTable rows={metrics.sysaux}        title="SYSAUX Tablespace Usage" />
          )}
          {metrics?.sysaux_files?.length > 0 && (
            <MetricTable rows={metrics.sysaux_files}  title="SYSAUX Datafiles (Autoextend)" />
          )}
          {metrics?.sysaux_objects?.length > 0 && (
            <MetricTable rows={metrics.sysaux_objects} title="Objects in SYSAUX over 500 MB" />
          )}
        </>
      );
    }
    if (stage === 'transactions') {
      return (
        <>
          <MetricTable rows={metrics?.transactions} title="Large XStream Transactions (>1000 msgs)" />
          <MetricTable rows={metrics?.long_running}  title="⏱ Long-Running Open Transactions (>2h)" />
        </>
      );
    }
    if (stage === 'outbound' || stage === 'ds-outbound') {
      return (
        <>
          <MetricTable rows={metrics?.outbound_servers} title="Outbound Servers" />
          {metrics?.apply_reader?.length > 0 && (
            <MetricTable rows={metrics.apply_reader}    title="Apply Reader (Memory &amp; Throughput)" />
          )}
          {metrics?.apply_errors?.length > 0 && (
            <MetricTable rows={metrics.apply_errors}    title="⚠ Apply Errors (DBA_APPLY_ERROR)" />
          )}
          {metrics?.spill_txn?.length > 0 && (
            <MetricTable rows={metrics.spill_txn} title="🔴 Active Spill Transactions (DBA_APPLY_SPILL_TXN)" />
          )}
        </>
      );
    }
    if (stage === 'striim') {
      const src = metrics?.source || {};
      return (
        <>
          <StatusObjTable obj={metrics?.status} title="App Status" />
          <MonTable obj={metrics?.mon} />
          {src.exceptions != null && (
            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--red)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                Exceptions
              </div>
              <StriimOutput data={src.exceptions} title="show exceptions" />
            </div>
          )}
          {(src.status || src.statusDetails || src.memory || src.memoryDetails || src.openTransactions) && (
            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--blue)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                Source Component
              </div>
              <StriimOutput data={src.status}           title="show status" />
              <StriimOutput data={src.statusDetails}    title="show status details" />
              <StriimOutput data={src.memory}           title="show memory" />
              <StriimOutput data={src.memoryDetails}    title="show memory details" />
              <StriimOutput data={src.openTransactions} title="show opentransactions" />
            </div>
          )}
        </>
      );
    }
    return <pre style={{ fontSize: 11, color: 'var(--text-muted)' }}>{JSON.stringify(metrics, null, 2)}</pre>;
  };

  return (
    <div className={`stage-card ${health}`} id={`stage-${stage}`}>
      <div className="stage-card-header" onClick={onToggle}>
        <div className={`stage-health-badge ${health}`} />
        <div className="stage-card-title">{label}</div>
        <div className="stage-card-summary">{summary}</div>
        {sparklineData.points?.length >= 2 && (
          <div style={{ marginLeft: 'auto', paddingRight: 4 }}>
            <Sparkline
              points={sparklineData.points}
              color={sparklineData.color || 'var(--blue)'}
              width={70}
              height={22}
            />
          </div>
        )}
        <div className={`stage-card-chevron ${isOpen ? 'open' : ''}`}>▼</div>
      </div>

      {isOpen && (
        <div className="stage-card-body">
          {alerts && alerts.length > 0 && (
            <div className="stage-alerts">
              {alerts.map((a, i) => (
                <div key={i} className={`alert-item ${health}`}>
                  <span>{health === 'red' ? '🔴' : '🟡'}</span>
                  <span>{a}</span>
                </div>
              ))}
            </div>
          )}
          {renderMetrics()}
        </div>
      )}
    </div>
  );
}
