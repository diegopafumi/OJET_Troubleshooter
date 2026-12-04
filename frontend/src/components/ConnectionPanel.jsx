import React, { useState } from 'react';
import axios from 'axios';

const POLL_OPTIONS = [
  { value: 60,   label: '1 min' },
  { value: 300,  label: '5 min' },
  { value: 600,  label: '10 min' },
  { value: 1800, label: '30 min' },
  { value: 3600, label: '1 hour' },
  { value: 0,    label: 'Manual only' }
];

const EMPTY_DB     = { host: '', port: '1521', sid: '', username: '', password: '', cdbMode: false, cdbSid: 'CDB$ROOT', legacyMode: false, ssl: false, sslDn: '', walletLocation: '' };
const EMPTY_STRIIM = { striimUrl: '', authMode: 'userpass', username: '', password: '', apiToken: '', namespace: '', appName: '', sourceName: '', targetName: '' };

function SectionTitle({ label, onDisconnect }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
      <div className="sidebar-section-title" style={{ marginBottom: 0 }}>{label}</div>
      <button
        className="btn btn-ghost btn-sm"
        style={{ fontSize: 10, padding: '2px 8px', color: 'var(--red)', borderColor: 'var(--red-border)' }}
        onClick={onDisconnect}
        title="Disconnect and clear values"
      >
        ✕ Disconnect
      </button>
    </div>
  );
}

function DbFields({ config, onChange, connStatus, onTest }) {
  const field = (name, label, type = 'text', placeholder = '') => (
    <div className="form-group">
      <label>{label}</label>
      <input
        type={type}
        placeholder={placeholder}
        value={config[name] || ''}
        onChange={e => onChange({ ...config, [name]: e.target.value })}
      />
    </div>
  );

  return (
    <div>
      <div className="form-row">
        {field('host', 'Host / IP', 'text', '10.0.0.1')}
        {field('port', 'Port', 'text', '1521')}
      </div>

      {/* CDB Mode toggle — hidden on 11g (no Multitenant support) */}
      {!config.legacyMode && (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10,
                    padding: '7px 10px', borderRadius: 6,
                    background: config.cdbMode ? 'rgba(59,130,246,0.1)' : 'var(--bg-card)',
                    border: `1px solid ${config.cdbMode ? 'rgba(59,130,246,0.3)' : 'var(--border)'}`,
                    cursor: 'pointer' }}
           onClick={() => onChange({ ...config, cdbMode: !config.cdbMode })}>
        <input
          type="checkbox"
          checked={!!config.cdbMode}
          onChange={e => onChange({ ...config, cdbMode: e.target.checked })}
          style={{ accentColor: 'var(--blue)', width: 14, height: 14, cursor: 'pointer' }}
          onClick={e => e.stopPropagation()}
        />
        <span style={{ fontSize: 12, fontWeight: 600, color: config.cdbMode ? 'var(--blue)' : 'var(--text-secondary)' }}>
          CDB / Multitenant mode
        </span>
      </div>
      )}

      {config.cdbMode ? (
        <>
          {/* CDB Root service */}
          <div className="form-group">
            <label>CDB Root Service</label>
            <input
              type="text"
              placeholder="CDB$ROOT"
              value={config.cdbSid || ''}
              onChange={e => onChange({ ...config, cdbSid: e.target.value })}
            />
          </div>
          {/* PDB label */}
          <div className="form-group">
            <label>PDB Service / SID</label>
            <input
              type="text"
              placeholder="PDB1"
              value={config.sid || ''}
              onChange={e => onChange({ ...config, sid: e.target.value })}
            />
          </div>
          {/* CDB/PDB routing note */}
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 8,
                        padding: '6px 8px', background: 'var(--bg-secondary)',
                        borderRadius: 5, border: '1px solid var(--border)', lineHeight: 1.5 }}>
            <strong style={{ color: 'var(--blue)' }}>CDB Root</strong> → Capture, Streams Pool,
            Transactions, Outbound Server, Archive Logs<br />
            <strong style={{ color: 'var(--text-secondary)' }}>PDB</strong> → Table instantiation,
            supplemental logging (future)
          </div>
        </>
      ) : (
        field('sid', 'Service / SID', 'text', 'ORCL or PDB1')
      )}

      {field('username', 'Username', 'text', 'system')}
      {field('password', 'Password', 'password')}

      {/* SSL / TCPS toggle */}
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 8, marginBottom: config.ssl ? 8 : 10,
          padding: '7px 10px', borderRadius: 6, cursor: 'pointer',
          background: config.ssl ? 'rgba(99,102,241,0.08)' : 'var(--bg-card)',
          border: `1px solid ${config.ssl ? 'rgba(99,102,241,0.35)' : 'var(--border)'}`,
        }}
        onClick={() => onChange({ ...config, ssl: !config.ssl, port: !config.ssl ? '2484' : '1521' })}
      >
        <input
          type="checkbox"
          checked={!!config.ssl}
          onChange={e => onChange({ ...config, ssl: e.target.checked, port: e.target.checked ? '2484' : '1521' })}
          style={{ accentColor: 'var(--blue)', width: 14, height: 14, cursor: 'pointer' }}
          onClick={e => e.stopPropagation()}
        />
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: config.ssl ? 'var(--blue)' : 'var(--text-secondary)' }}>
            Use SSL / TCPS (Oracle Wallet)
          </div>
          {!config.ssl && (
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
              Enable for connections requiring a client wallet
            </div>
          )}
        </div>
      </div>

      {config.ssl && (
        <div style={{
          padding: '10px 12px', borderRadius: 6, marginBottom: 10,
          background: 'rgba(99,102,241,0.05)', border: '1px solid rgba(99,102,241,0.2)'
        }}>
          <div className="form-group" style={{ marginBottom: 8 }}>
            <label style={{ color: 'var(--blue)' }}>SSL Server Cert DN</label>
            <input
              type="text"
              placeholder="CN=192.168.1.100"
              value={config.sslDn || ''}
              onChange={e => onChange({ ...config, sslDn: e.target.value })}
            />
          </div>
          <div className="form-group" style={{ marginBottom: 4 }}>
            <label style={{ color: 'var(--blue)' }}>Wallet Location</label>
            <input
              type="text"
              placeholder="/opt/oracle/instantclient_21_6/network/wallet/name"
              value={config.walletLocation || ''}
              onChange={e => onChange({ ...config, walletLocation: e.target.value })}
            />
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Path to the Oracle wallet directory <strong>on this server</strong>. For RAC, enter comma-separated
            hosts in the Host field above (e.g. <code>172.22.0.51,172.22.0.52</code>). Port auto-set to 2484.
          </div>
        </div>
      )}

      {/* Read-only user toggle */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10,
                    padding: '7px 10px', borderRadius: 6, cursor: 'pointer',
                    background: config.readOnlyUser ? 'rgba(234,179,8,0.08)' : 'var(--bg-card)',
                    border: `1px solid ${config.readOnlyUser ? 'rgba(234,179,8,0.35)' : 'var(--border)'}` }}
           onClick={() => onChange({ ...config, readOnlyUser: !config.readOnlyUser })}>
        <input
          type="checkbox"
          checked={!!config.readOnlyUser}
          onChange={e => onChange({ ...config, readOnlyUser: e.target.checked })}
          style={{ accentColor: 'var(--yellow)', width: 14, height: 14, cursor: 'pointer' }}
          onClick={e => e.stopPropagation()}
        />
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: config.readOnlyUser ? 'var(--yellow)' : 'var(--text-secondary)' }}>
            Read-only user
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
            Disables BUILD and Instantiation buttons)
          </div>
        </div>
      </div>

      <button className="btn btn-ghost btn-sm" style={{ width: '100%' }} onClick={onTest}>
        Test Connection
      </button>
      {connStatus && (
        <div className={`conn-status ${connStatus.ok ? 'ok' : connStatus.ok === false ? 'err' : ''}`}>
          {connStatus.ok === true ? '✓' : connStatus.ok === false ? '✗' : '…'} {connStatus.message}
        </div>
      )}
    </div>
  );
}

export default function ConnectionPanel({
  connectionName,  setConnectionName,
  primaryDb,    setPrimaryDb,
  downstreamDb, setDownstreamDb,
  striimConfig, setStriimConfig,
  topology,     setTopology,
  pollInterval, setPollInterval,
  isPolling,    onStartStop,
  onDisconnectAll,
  onResetValidation
}) {
  const [primaryStatus,    setPrimaryStatus]    = useState(null);
  const [downstreamStatus, setDownstreamStatus] = useState(null);

  async function testConnection(dbConfig, setStatus, onAutoDetect) {
    setStatus({ ok: null, message: 'Testing…' });
    try {
      const r = await axios.post('/api/test-connection', dbConfig);
      const { db_name, cdb, version, legacyMode } = r.data;
      const extra = db_name ? ` (${db_name}${legacyMode ? '' : `, CDB: ${cdb}`})` : '';
      const legacyBadge = legacyMode ? ' — Oracle 11g detected' : '';
      setStatus({ ok: true, message: `Connected${extra}${legacyBadge}`, legacyMode: !!legacyMode });
      if (onAutoDetect) onAutoDetect({ legacyMode: !!legacyMode, version });
    } catch (err) {
      setStatus({ ok: false, message: err.response?.data?.message || err.message });
    }
  }

  async function disconnectDb(clearFn, setStatus) {
    clearFn(EMPTY_DB);
    setStatus(null);
    if (onResetValidation) onResetValidation();
    axios.post('/api/cleanup').catch(() => {});
  }

  function disconnectStriim() {
    setStriimConfig(EMPTY_STRIIM);
  }

  const sfld = (name, label, type = 'text', placeholder = '') => (
    <div className="form-group">
      <label>{label}</label>
      <input
        type={type}
        placeholder={placeholder}
        value={striimConfig[name] || ''}
        onChange={e => setStriimConfig({ ...striimConfig, [name]: e.target.value })}
      />
    </div>
  );

  return (
    <div>
      {/* Connection Name — fleet mode only (hidden in single-connection mode) */}
      {setConnectionName && (
        <div className="sidebar-section">
          <div className="sidebar-section-title">Connection Name</div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <input
              type="text"
              placeholder="e.g. Production Oracle 19c"
              value={connectionName || ''}
              onChange={e => setConnectionName(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Topology */}
      <div className="sidebar-section">
        <div className="sidebar-section-title">Topology</div>
        <div className="topology-toggle">
          <button
            className={`topology-btn ${topology === 'primary' ? 'active' : ''}`}
            onClick={() => setTopology('primary')}>
            Primary Only
          </button>
          <button
            className={`topology-btn ${topology === 'downstream' ? 'active' : ''}`}
            onClick={() => !primaryDb.legacyMode && setTopology('downstream')}
            disabled={!!primaryDb.legacyMode}
            title={primaryDb.legacyMode ? 'Not supported on Oracle 11g' : undefined}
            style={primaryDb.legacyMode ? { opacity: 0.4, cursor: 'not-allowed' } : {}}>
            + Downstream
          </button>
        </div>
        {primaryDb.legacyMode && (
          <div style={{ fontSize: 10, color: 'var(--yellow)', marginTop: 4,
                        padding: '4px 8px', background: 'rgba(234,179,8,0.08)',
                        border: '1px solid rgba(234,179,8,0.25)', borderRadius: 5 }}>
            ⚠ Oracle 11g — Downstream and CDB mode not available
          </div>
        )}
      </div>

      {/* Primary DB */}
      <div className="sidebar-section">
        <SectionTitle
          label="Primary Database"
          onDisconnect={() => disconnectDb(setPrimaryDb, setPrimaryStatus)}
        />
        <DbFields
          config={primaryDb}
          onChange={setPrimaryDb}
          connStatus={primaryStatus}
          onTest={() => testConnection(primaryDb, setPrimaryStatus,
            ({ legacyMode }) => setPrimaryDb(prev => ({ ...prev, legacyMode }))
          )}
        />
      </div>

      {/* Downstream DB */}
      {topology === 'downstream' && (
        <div className="sidebar-section">
          <SectionTitle
            label="Downstream Database"
            onDisconnect={() => disconnectDb(setDownstreamDb, setDownstreamStatus)}
          />
          <DbFields
            config={downstreamDb}
            onChange={setDownstreamDb}
            connStatus={downstreamStatus}
            onTest={() => testConnection(downstreamDb, setDownstreamStatus)}
          />
        </div>
      )}

      {/* Striim */}
      <div className="sidebar-section">
        <SectionTitle
          label="Striim Connection"
          onDisconnect={disconnectStriim}
        />
        {sfld('striimUrl', 'Striim URL', 'text', 'http://10.0.0.2:9080 or https://az-us.us-striim.dev/12345')}

        {/* Auth mode toggle */}
        <div className="form-group">
          <label>Authentication</label>
          <div className="topology-toggle" style={{ marginTop: 4 }}>
            <button
              className={`topology-btn ${(striimConfig.authMode || 'userpass') === 'userpass' ? 'active' : ''}`}
              onClick={() => setStriimConfig({ ...striimConfig, authMode: 'userpass' })}>
              User / Password
            </button>
            <button
              className={`topology-btn ${striimConfig.authMode === 'token' ? 'active' : ''}`}
              onClick={() => setStriimConfig({ ...striimConfig, authMode: 'token' })}>
              API Token
            </button>
          </div>
        </div>

        {striimConfig.authMode === 'token' ? (
          <div className="form-group">
            <label>API Token</label>
            <input
              type="password"
              placeholder="2KvfZbqo2ch5.1kT41AWFaOnfNWP4"
              value={striimConfig.apiToken || ''}
              onChange={e => setStriimConfig({ ...striimConfig, apiToken: e.target.value })}
            />
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4, lineHeight: 1.4 }}>
              Personal API token from Striim Cloud → Settings → Connect via REST API.
            </div>
          </div>
        ) : (
          <div className="form-row">
            {sfld('username', 'Username', 'text', 'admin')}
            {sfld('password', 'Password', 'password')}
          </div>
        )}

        {sfld('namespace', 'Namespace', 'text', 'admin')}
        {sfld('appName', 'App Name', 'text', 'MY_OJET_APP')}
        {sfld('sourceName', 'Source Component', 'text', 'OJET_SOURCE')}
        {sfld('targetName', 'Target Component (Collect Stats Report)', 'text', 'DB_WRITER  (use ; for multiple)')}
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: -4, marginBottom: 4, lineHeight: 1.4 }}>
          App Name = Striim application. Source Component = OJET reader inside the app.
          Target(s) optional — separate multiple with <code>;</code> (e.g. <code>DB_WRITER;FILE_WRITER</code>).
        </div>
      </div>

      {/* Poll + controls */}
      <div className="sidebar-section">
        <div className="sidebar-section-title">Auto-Refresh</div>
        <div className="poll-select-row" style={{ marginBottom: 12 }}>
          <label>Interval:</label>
          <select value={pollInterval} onChange={e => setPollInterval(Number(e.target.value))}>
            {POLL_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <button
          className={`btn ${isPolling ? 'btn-danger' : 'btn-primary'}`}
          style={{ width: '100%', marginBottom: 8 }}
          onClick={onStartStop}
        >
          {isPolling ? '⏹ Stop Monitoring' : '▶ Start Monitoring'}
        </button>
        <button
          className="btn btn-ghost btn-sm"
          style={{ width: '100%', color: 'var(--red)', borderColor: 'var(--red-border)' }}
          onClick={onDisconnectAll}
        >
          ✕ Clear Session
        </button>
      </div>
    </div>
  );
}
