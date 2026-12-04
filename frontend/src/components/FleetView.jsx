import React, { useState } from 'react';

const HEALTH_COLOR = {
  green:  { bg: 'rgba(34,197,94,0.08)',  border: 'rgba(34,197,94,0.3)',  dot: 'var(--green)',      label: 'Healthy' },
  yellow: { bg: 'rgba(234,179,8,0.08)',  border: 'rgba(234,179,8,0.35)', dot: 'var(--yellow)',     label: 'Warning' },
  red:    { bg: 'rgba(239,68,68,0.08)',   border: 'rgba(239,68,68,0.35)', dot: 'var(--red)',        label: 'Critical' },
  gray:   { bg: 'var(--bg-secondary)',    border: 'var(--border)',         dot: 'var(--text-muted)', label: 'Not Checked' },
};

const FLEET_POLL_OPTIONS = [
  { value: 30,   label: '30 sec' },
  { value: 60,   label: '1 min' },
  { value: 300,  label: '5 min' },
  { value: 600,  label: '10 min' },
  { value: 1800, label: '30 min' },
  { value: 3600, label: '1 hour' },
  { value: 0,    label: 'Manual only' },
];

function HealthDot({ health, size = 10 }) {
  const h = HEALTH_COLOR[health] || HEALTH_COLOR.gray;
  return (
    <span style={{
      display: 'inline-block', width: size, height: size, borderRadius: '50%',
      background: h.dot, flexShrink: 0,
      boxShadow: health === 'red' ? `0 0 6px ${h.dot}` : health === 'green' ? `0 0 4px ${h.dot}` : 'none'
    }} />
  );
}

function StatusBadge({ health, label }) {
  const h = HEALTH_COLOR[health] || HEALTH_COLOR.gray;
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 10,
      background: h.bg, border: `1px solid ${h.border}`, color: h.dot,
      letterSpacing: '0.03em'
    }}>
      {label || h.label}
    </span>
  );
}

// ── Detailed card (existing behaviour) ──────────────────────────────────────
function FleetCard({ conn, data, onSelect }) {
  const h = data?.health || 'gray';
  const style = HEALTH_COLOR[h] || HEALTH_COLOR.gray;
  const primaryHost = conn.primaryDb?.host;
  const primarySid  = conn.primaryDb?.cdbMode ? (conn.primaryDb?.cdbSid || 'CDB$ROOT') : (conn.primaryDb?.sid || '');
  const appName     = conn.striimConfig?.appName;
  const topology    = conn.topology || 'primary';

  return (
    <div
      onClick={() => onSelect(conn.id)}
      style={{
        background: style.bg, border: `1.5px solid ${style.border}`,
        borderRadius: 12, padding: '18px 20px', cursor: 'pointer',
        transition: 'transform 0.12s, box-shadow 0.12s',
        display: 'flex', flexDirection: 'column', gap: 12,
      }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = `0 6px 24px rgba(0,0,0,0.15)`; }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = ''; }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <HealthDot health={h} size={12} />
          <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>{conn.name}</span>
        </div>
        <StatusBadge health={h} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 10, color: 'var(--text-muted)', minWidth: 44 }}>Oracle</span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
            {primaryHost ? `${primaryHost}/${primarySid}` : '—'}
          </span>
          {conn.primaryDb?.cdbMode && (
            <span style={{ fontSize: 9, padding: '1px 5px', borderRadius: 4,
                           background: 'rgba(59,130,246,0.15)', color: 'var(--blue)', fontWeight: 600 }}>CDB</span>
          )}
        </div>
        {topology === 'downstream' && conn.downstreamDb?.host && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', minWidth: 44 }}>Downstream</span>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
              {conn.downstreamDb.host}/{conn.downstreamDb.sid || conn.downstreamDb.cdbSid || ''}
            </span>
          </div>
        )}
        {appName && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', minWidth: 44 }}>Striim</span>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{appName}</span>
          </div>
        )}
      </div>

      {data?.captureSummary && (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 7, padding: '8px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            <HealthDot health={data.oracleHealth || 'gray'} size={8} />
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Capture</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {data.captureSummary}
          </div>
        </div>
      )}

      {data?.poolSummary && (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 7, padding: '8px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            <HealthDot health={data.poolHealth || 'gray'} size={8} />
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Streams Pool</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {data.poolSummary}
          </div>
        </div>
      )}

      {data?.outboundSummary && (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 7, padding: '8px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            <HealthDot health={data.outboundHealth || 'gray'} size={8} />
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Outbound (Apply)</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {data.outboundSummary}
          </div>
        </div>
      )}

      {data?.striimSummary && (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 7, padding: '8px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            <HealthDot health={data.striimHealth || 'gray'} size={8} />
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Striim</span>
            {data.hasExceptions && (
              <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 4,
                             background: 'rgba(234,179,8,0.15)', color: 'var(--yellow)',
                             border: '1px solid rgba(234,179,8,0.35)', marginLeft: 'auto' }}>
                ⚠ exceptions
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', wordBreak: 'break-word' }}>
            {data.striimSummary}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto' }}>
        <span style={{ fontSize: 11, color: 'var(--blue)', fontWeight: 600 }}>View Details →</span>
      </div>
    </div>
  );
}

// ── Compact card ─────────────────────────────────────────────────────────────
function CompactCard({ conn, data, onSelect }) {
  const h = data?.health || 'gray';
  const style = HEALTH_COLOR[h] || HEALTH_COLOR.gray;
  const primaryHost = conn.primaryDb?.host;
  const primarySid  = conn.primaryDb?.cdbMode ? (conn.primaryDb?.cdbSid || 'CDB$ROOT') : (conn.primaryDb?.sid || '');

  // Pick the worst non-green detail line to show as the hint
  const worstLine = (() => {
    if (!data) return null;
    if (data.oracleHealth   === 'red')    return data.captureSummary;
    if (data.poolHealth     === 'red')    return data.poolSummary;
    if (data.outboundHealth === 'red')    return data.outboundSummary;
    if (data.striimHealth   === 'red')    return data.striimSummary;
    if (data.oracleHealth   === 'yellow') return data.captureSummary;
    if (data.poolHealth     === 'yellow') return data.poolSummary;
    if (data.outboundHealth === 'yellow') return data.outboundSummary;
    if (data.striimHealth   === 'yellow') return data.striimSummary;
    return null;
  })();

  return (
    <div
      onClick={() => onSelect(conn.id)}
      style={{
        background: style.bg, border: `1.5px solid ${style.border}`,
        borderRadius: 8, padding: '10px 14px', cursor: 'pointer',
        display: 'flex', alignItems: 'center', gap: 10,
        transition: 'filter 0.1s',
      }}
      onMouseEnter={e => e.currentTarget.style.filter = 'brightness(1.15)'}
      onMouseLeave={e => e.currentTarget.style.filter = ''}
    >
      <HealthDot health={h} size={10} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)',
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {conn.name}
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'monospace',
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {primaryHost ? `${primaryHost}/${primarySid}` : '—'}
        </div>
        {worstLine && (
          <div style={{ fontSize: 10, color: style.dot, marginTop: 2,
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {worstLine.length > 52 ? worstLine.substring(0, 52) + '…' : worstLine}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main FleetView ────────────────────────────────────────────────────────────
export default function FleetView({ connections, fleetData, fleetTs, isFleetLoading, onSelectConnection, onRefresh, pollInterval, onPollIntervalChange }) {
  const [filter, setFilter] = useState('all');
  const [mode,   setMode]   = useState('detailed');

  const counts = { green: 0, yellow: 0, red: 0, gray: 0 };
  connections.forEach(c => {
    const h = fleetData[c.id]?.health || 'gray';
    counts[h] = (counts[h] || 0) + 1;
  });
  const overall = counts.red > 0 ? 'red' : counts.yellow > 0 ? 'yellow' : counts.green > 0 ? 'green' : 'gray';

  const visible = filter === 'all'
    ? connections
    : connections.filter(c => (fleetData[c.id]?.health || 'gray') === filter);

  const filterBtn = (key, label, health) => {
    const count = key === 'all' ? connections.length : counts[health] || 0;
    const isActive = filter === key;
    const hc = health ? HEALTH_COLOR[health] : null;
    return (
      <button
        key={key}
        onClick={() => setFilter(key)}
        style={{
          fontSize: 11, padding: '3px 10px', borderRadius: 5, cursor: 'pointer',
          border: `1px solid ${isActive && hc ? hc.border : 'var(--border)'}`,
          background: isActive ? (hc ? hc.bg : 'var(--bg-secondary)') : 'transparent',
          color: isActive && hc ? hc.dot : isActive ? 'var(--text-primary)' : 'var(--text-muted)',
          fontWeight: isActive ? 600 : 400,
          transition: 'all 0.1s',
        }}
      >
        {label} <span style={{ opacity: 0.75 }}>{count}</span>
      </button>
    );
  };

  const modeBtn = (key, label) => (
    <button
      key={key}
      onClick={() => setMode(key)}
      style={{
        fontSize: 11, padding: '3px 10px', cursor: 'pointer', border: 'none',
        background: mode === key ? 'var(--bg-secondary)' : 'transparent',
        color: mode === key ? 'var(--text-primary)' : 'var(--text-muted)',
        fontWeight: mode === key ? 600 : 400,
        borderRadius: 4,
      }}
    >
      {label}
    </button>
  );

  return (
    <div style={{ padding: '0 0 32px' }}>
      {/* ── Row 1: title + timestamp + refresh controls ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <HealthDot health={overall} size={14} />
            <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>DB Inventory</span>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--bg-secondary)',
                           padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border)' }}>
              {connections.length} connection{connections.length !== 1 ? 's' : ''}
            </span>
          </div>
          {fleetTs && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              Last checked: {new Date(fleetTs).toLocaleTimeString()}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {counts.red    > 0 && <StatusBadge health="red"    label={`${counts.red} critical`} />}
          {counts.yellow > 0 && <StatusBadge health="yellow" label={`${counts.yellow} warning`} />}
          {counts.green  > 0 && <StatusBadge health="green"  label={`${counts.green} healthy`} />}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 8 }}>
            <div className="poll-select-row" style={{ marginBottom: 0 }}>
              <label style={{ fontSize: 11, color: 'var(--text-muted)', marginRight: 4 }}>Interval:</label>
              <select
                value={pollInterval ?? 60}
                onChange={e => onPollIntervalChange && onPollIntervalChange(Number(e.target.value))}
                style={{ fontSize: 11 }}
              >
                {FLEET_POLL_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={onRefresh} disabled={isFleetLoading}>
              {isFleetLoading ? <span className="spinner" /> : '↺'} Check All
            </button>
          </div>
        </div>
      </div>

      {/* ── Row 2: filter bar + mode toggle ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {filterBtn('all',    'All',      null)}
          {filterBtn('red',    'Critical', 'red')}
          {filterBtn('yellow', 'Warning',  'yellow')}
          {filterBtn('green',  'Healthy',  'green')}
        </div>
        <div style={{ display: 'flex', gap: 2, background: 'var(--bg-card)',
                      border: '1px solid var(--border)', borderRadius: 6, padding: 2 }}>
          {modeBtn('detailed', 'Detailed')}
          {modeBtn('compact',  'Compact')}
        </div>
      </div>

      {/* ── Grid ── */}
      {connections.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">🌐</div>
          <h3>No connections configured</h3>
          <p>Add a connection using the sidebar to start monitoring.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">✓</div>
          <h3>No {filter === 'red' ? 'critical' : filter === 'yellow' ? 'warning' : 'healthy'} connections</h3>
          <p>Nothing to show for this filter.</p>
        </div>
      ) : mode === 'detailed' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
          {visible.map(conn => (
            <FleetCard key={conn.id} conn={conn} data={fleetData[conn.id]} onSelect={onSelectConnection} />
          ))}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8 }}>
          {visible.map(conn => (
            <CompactCard key={conn.id} conn={conn} data={fleetData[conn.id]} onSelect={onSelectConnection} />
          ))}
        </div>
      )}
    </div>
  );
}
