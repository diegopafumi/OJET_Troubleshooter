import React, { useState } from 'react';
import axios from 'axios';

// Same-origin: relative path so requests go through the Vite proxy (dev) or the
// serving host (prod) to the backend — works for any client, not just localhost.
const API = '';

export default function CollectStats({ primaryDb, downstreamDb, striimConfig, topology }) {
  const [loading, setLoading] = useState(false);
  const [result,  setResult]  = useState(null);
  const [error,   setError]   = useState(null);
  const [hcLoading, setHcLoading] = useState(false);
  const [hcResult,  setHcResult]  = useState(null);
  const [hcError,   setHcError]   = useState(null);

  const hasDb     = !!(primaryDb?.host && primaryDb?.username);
  const hasStriim = !!(striimConfig?.striimUrl && striimConfig?.appName);

  async function collect() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const { data } = await axios.post(`${API}/api/collect-stats`, {
        primaryDb, downstreamDb, striimConfig, topology
      }, { timeout: 300000 });
      setResult(data);
    } catch (e) {
      if (e.code === 'ECONNABORTED') {
        setError('Collection timed out after 5 minutes — a diagnostic query is taking too long (often the Alert Log / V$DIAG_ALERT_EXT on a busy database). Check DB load and retry; individual queries are now capped, so a partial bundle is usually still written to the dashboard folder.');
      } else {
        setError(e.response?.data?.error || e.message);
      }
    } finally {
      setLoading(false);
    }
  }

  async function getHealthcheckScript() {
    setHcLoading(true);
    setHcError(null);
    setHcResult(null);
    try {
      const { data } = await axios.post(`${API}/api/xstream-hc`, { primaryDb }, { timeout: 60000 });
      setHcResult(data);
    } catch (e) {
      setHcError(e.response?.data?.error || e.message);
    } finally {
      setHcLoading(false);
    }
  }

  const ns  = striimConfig?.namespace  || '';
  const app = striimConfig?.appName    || '';
  const src = striimConfig?.sourceName || '';

  const isLegacy = !!primaryDb?.legacyMode;
  const oracleSections = [
    'Archive logs — same queries as Monitoring tab',
    'Daily log switches — last 7 days (Primary)',
    topology === 'downstream' ? 'Redo shipping status (Downstream)' : null,
    `Capture process — ${topology === 'downstream' ? 'Downstream' : 'Primary'}`,
    `Streams pool — ${topology === 'downstream' ? 'Downstream' : 'Primary'}`,
    `Transactions — ${topology === 'downstream' ? 'Downstream' : 'Primary'}`,
    `Outbound server — ${topology === 'downstream' ? 'Downstream' : 'Primary'}`,
    'Capture prepared tables (last 20 days)',
    'Oracle version + patch history (Primary' + (topology === 'downstream' ? ' + Downstream' : '') + ')',
    !isLegacy ? 'Alert log — last 48h (OJET-related entries)' : null,
  ].filter(Boolean);

  const targets = [...new Set((striimConfig?.targetName || '').split(';').map(t => t.trim()).filter(Boolean))];
  const striimSections = [
    `mon ${ns}.${app}`,
    `describe ${ns}.${app}`,
    `mon ${ns}.${src}`,
    `mon ${ns}.${src} -v`,
    `show ${ns}.${src} status`,
    `show ${ns}.${src} status details`,
    `show ${ns}.${src} memory`,
    `show ${ns}.${src} memory details`,
    `show ${ns}.${src} opentransactions`,
    ...(targets.length
      ? targets.map(t => `mon ${ns}.${t}`)
      : ['(Target commands — configure Target Component on the left)']),
  ];

  return (
    <div style={{ padding: '16px 20px 48px', maxWidth: 820 }}>

      {/* Header */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
          📦 Collect Stats for Support
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          Executes all diagnostic queries against Oracle and Striim, compiles the results, and saves
          a text file in the dashboard folder. Share that file with the Striim support team.
        </div>
      </div>

      {/* What will be collected */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 24 }}>

        {/* Oracle */}
        <div style={{
          borderRadius: 8, border: '1px solid var(--border)',
          background: hasDb ? 'var(--bg-card)' : 'var(--bg-secondary)',
          padding: '12px 14px',
          opacity: hasDb ? 1 : 0.5
        }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 2 }}>
            🔶 Oracle ({topology === 'downstream' ? 'Primary + Downstream' : 'Primary'})
          </div>
          {hasDb ? (
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 8 }}>
              {primaryDb.host}:{primaryDb.port}/{primaryDb.sid} · {primaryDb.username}
            </div>
          ) : (
            <div style={{ fontSize: 10, color: 'var(--yellow)', marginBottom: 8 }}>
              ⚠ No primary DB configured
            </div>
          )}
          <ul style={{ margin: 0, paddingLeft: 14 }}>
            {oracleSections.map((s, i) => (
              <li key={i} style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 3, lineHeight: 1.5 }}>{s}</li>
            ))}
          </ul>
        </div>

        {/* Striim */}
        <div style={{
          borderRadius: 8, border: '1px solid var(--border)',
          background: hasStriim ? 'var(--bg-card)' : 'var(--bg-secondary)',
          padding: '12px 14px',
          opacity: hasStriim ? 1 : 0.5
        }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 2 }}>
            ⚡ Striim API Commands
          </div>
          {hasStriim ? (
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 8 }}>
              {striimConfig.striimUrl}
            </div>
          ) : (
            <div style={{ fontSize: 10, color: 'var(--yellow)', marginBottom: 8 }}>
              ⚠ No Striim connection configured
            </div>
          )}
          <ul style={{ margin: 0, paddingLeft: 14 }}>
            {striimSections.map((s, i) => (
              <li key={i} style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 3,
                                   lineHeight: 1.5, fontFamily: 'monospace' }}>{s}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Action button */}
      <button
        onClick={collect}
        disabled={loading || (!hasDb && !hasStriim)}
        style={{
          padding: '10px 28px', borderRadius: 7, fontWeight: 700, fontSize: 14,
          cursor: (loading || (!hasDb && !hasStriim)) ? 'not-allowed' : 'pointer',
          background: (loading || (!hasDb && !hasStriim)) ? 'var(--bg-secondary)' : 'var(--accent)',
          color: (loading || (!hasDb && !hasStriim)) ? 'var(--text-muted)' : '#fff',
          border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10,
          marginBottom: 20
        }}
      >
        {loading
          ? <><span className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} /> Collecting data…</>
          : '📥 Collect & Save'}
      </button>

      {/* Error */}
      {error && (
        <div style={{
          padding: '10px 14px', borderRadius: 6, fontSize: 12,
          background: 'rgba(239,68,68,0.08)', border: '1px solid var(--red-border)',
          color: 'var(--red)', marginBottom: 16
        }}>
          ❌ {error}
        </div>
      )}

      {/* Result */}
      {result && (
        <div style={{
          padding: '14px 16px', borderRadius: 8,
          background: 'rgba(34,197,94,0.06)', border: '1px solid rgba(34,197,94,0.3)'
        }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--green)', marginBottom: 8 }}>
            ✅ Support bundle saved
          </div>

          {/* Filename */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
            <code style={{
              fontSize: 12, padding: '3px 10px', borderRadius: 4,
              background: 'var(--bg-secondary)', border: '1px solid var(--border)',
              color: 'var(--text-primary)', fontFamily: 'monospace'
            }}>
              {result.filename}
            </code>
            <a
              href={`${API}/api/collect-stats/download/${result.filename}`}
              download={result.filename}
              style={{
                fontSize: 11, padding: '3px 12px', borderRadius: 4,
                background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                color: 'var(--blue)', textDecoration: 'none', fontWeight: 600
              }}
            >
              ⬇ Download
            </a>
          </div>

          {/* Path */}
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: result.errorCount > 0 ? 10 : 0 }}>
            Saved to: <span style={{ fontFamily: 'monospace' }}>{result.path}</span>
          </div>

          {/* Partial errors */}
          {result.errorCount > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary style={{ fontSize: 12, cursor: 'pointer', color: 'var(--yellow)', fontWeight: 600 }}>
                ⚠ {result.errorCount} section(s) had errors (file still saved — click to view)
              </summary>
              <div style={{ marginTop: 6, paddingLeft: 8 }}>
                {Object.entries(result.errors).map(([k, v]) => (
                  <div key={k} style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                    <span style={{ fontFamily: 'monospace', color: 'var(--yellow)', fontWeight: 600 }}>{k}</span>: {v}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {/* Oracle XStream Health Check script */}
      <div style={{
        marginTop: 28, padding: '14px 16px', borderRadius: 8,
        border: '1px solid var(--border)', background: 'var(--bg-card)'
      }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
          🩺 Oracle XStream Health Check script
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 12 }}>
          Detects the Oracle version of the primary database and gives you Oracle&apos;s own XStream
          health check script for that release (11g, 12c or 19c+). Run it on the database server and send
          the HTML report to Oracle Support when they request it. The dashboard does not run it.
        </div>
        <button
          onClick={getHealthcheckScript}
          disabled={hcLoading || !hasDb}
          style={{
            padding: '7px 18px', borderRadius: 6, fontWeight: 600, fontSize: 12,
            cursor: (hcLoading || !hasDb) ? 'not-allowed' : 'pointer',
            background: 'var(--bg-secondary)', color: hasDb ? 'var(--text-primary)' : 'var(--text-muted)',
            border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8
          }}
        >
          {hcLoading
            ? <><span className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> Detecting version…</>
            : '📄 Get Health Check script'}
        </button>
        {!hasDb && (
          <div style={{ fontSize: 11, color: 'var(--yellow)', marginTop: 8 }}>⚠ No primary DB configured</div>
        )}

        {hcError && (
          <div style={{
            marginTop: 12, padding: '8px 12px', borderRadius: 6, fontSize: 12,
            background: 'rgba(239,68,68,0.08)', border: '1px solid var(--red-border)', color: 'var(--red)'
          }}>
            ❌ {hcError}
          </div>
        )}

        {hcResult && (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <code style={{
                fontSize: 12, padding: '3px 10px', borderRadius: 4, fontFamily: 'monospace',
                background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)'
              }}>
                {hcResult.filename}
              </code>
              <a
                href={`${API}/api/xstream-hc/download/${hcResult.filename}`}
                download={hcResult.filename}
                style={{
                  fontSize: 11, padding: '3px 12px', borderRadius: 4, fontWeight: 600, textDecoration: 'none',
                  background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--blue)'
                }}
              >
                ⬇ Download
              </a>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Oracle {hcResult.version} → {hcResult.scriptVersion} script
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.6 }}>
              Copy it to the Oracle server and run it as the Oracle software owner (it connects as SYSDBA itself):
              <pre style={{
                margin: '6px 0 0', padding: '8px 10px', borderRadius: 4, fontSize: 11,
                background: 'var(--bg-secondary)', border: '1px solid var(--border)', overflowX: 'auto'
              }}>{`sqlplus /nolog @${hcResult.filename}`}</pre>
              In a CDB, run it against the container Oracle Support asks for. The HTML report is written to the current directory.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
