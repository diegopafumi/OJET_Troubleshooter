import React, { useState } from 'react';
import axios from 'axios';

const API = '';

export default function OracleAlerts({ primaryDb, downstreamDb, topology }) {
  const [loading, setLoading] = useState(false);
  const [primary, setPrimary] = useState(null);
  const [downstream, setDownstream] = useState(null);
  const [errors, setErrors] = useState({});

  const hasDb = !!(primaryDb?.host);

  async function checkAlerts() {
    setLoading(true);
    setErrors({});
    setPrimary(null);
    setDownstream(null);
    try {
      const { data } = await axios.post(`${API}/api/oracle-alerts`, {
        primaryDb, downstreamDb, topology
      }, { timeout: 60000 });
      setPrimary(data.primary || []);
      setDownstream(data.downstream || []);
      setErrors(data.errors || {});
    } catch (e) {
      setErrors({ request: e.message });
    } finally {
      setLoading(false);
    }
  }

  const Table = ({ rows, title }) => {
    if (!rows || rows.length === 0) {
      return <div style={{ padding: '12px 14px', color: 'var(--text-muted)', fontSize: 12 }}>ℹ {title}: no critical alerts</div>;
    }
    const cols = Object.keys(rows[0]);
    const MAX_COL_WIDTH = { LOG_TIME: 19, CONTAINER_NAME: 20, MESSAGE_LEVEL: 13, MESSAGE_TEXT: 400 };

    // Calculate max width for each column (including header), respect MAX_COL_WIDTH
    const colWidths = cols.map(col => {
      const headerLen = col.length;
      const maxDataLen = Math.max(...rows.map(r => {
        const val = String(r[col] || '');
        return Math.min(val.length, MAX_COL_WIDTH[col] || 80);
      }));
      return Math.max(headerLen, maxDataLen);
    });

    // Build separator line
    const sep = '+' + colWidths.map(w => '-'.repeat(w + 2)).join('+') + '+';

    // Build header row
    const headerCells = cols.map((col, i) => (' ' + col.padEnd(colWidths[i]) + ' '));
    const header = '|' + headerCells.join('|') + '|';

    // Build data rows
    const bodyRows = rows.map(row => {
      const cells = cols.map((col, i) => {
        const maxLen = MAX_COL_WIDTH[col] || 80;
        // Remove newlines and truncate
        const val = String(row[col] || '').replace(/\n/g, ' ').substring(0, maxLen);
        return (' ' + val.padEnd(colWidths[i]) + ' ');
      });
      return '|' + cells.join('|') + '|';
    });

    const table = [sep, header, sep, ...bodyRows, sep].join('\n');

    return (
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>{title}</div>
        <div style={{ overflow: 'auto', borderRadius: 6, border: '1px solid var(--border)' }}>
          <pre style={{ fontSize: '11px', background: 'var(--bg-secondary)', padding: '14px 16px', margin: 0, lineHeight: '1.4', fontFamily: 'monospace', whiteSpace: 'pre', overflowX: 'auto' }}>
            {table}
          </pre>
        </div>
      </div>
    );
  };

  return (
    <div style={{ padding: '16px 20px 48px', maxWidth: '100%' }}>
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
          ⚠ Oracle Alert.log — Last 48h
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          OJET-relevant alerts: archive gaps, large and long-running transactions (with XID), missing multi-version data dictionary (MVDD), Streams Pool, instantiation errors, etc. The CATEGORY column marks LONG_TXN and MVDD messages.
          Queries v$diag_alert_ext on Primary{topology === 'downstream' && downstreamDb?.host ? ' + Downstream' : ''}.
        </div>
      </div>

      <button
        onClick={checkAlerts}
        disabled={loading || !hasDb}
        style={{
          padding: '10px 28px', borderRadius: 7, fontWeight: 700, fontSize: 14,
          cursor: (loading || !hasDb) ? 'not-allowed' : 'pointer',
          background: (loading || !hasDb) ? 'var(--bg-secondary)' : 'var(--accent)',
          color: (loading || !hasDb) ? 'var(--text-muted)' : '#fff',
          border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10,
          marginBottom: 20
        }}
      >
        {loading
          ? <><span className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} /> Checking…</>
          : '🔍 Check Alerts'}
      </button>

      {!hasDb && (
        <div style={{
          padding: '10px 14px', borderRadius: 6, fontSize: 12,
          background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.25)',
          color: 'var(--yellow)', marginBottom: 16
        }}>
          ⚠ No Primary DB configured
        </div>
      )}

      {Object.keys(errors).length > 0 && (
        <div style={{
          padding: '10px 14px', borderRadius: 6, fontSize: 12,
          background: 'rgba(239,68,68,0.08)', border: '1px solid var(--red-border)',
          color: 'var(--red)', marginBottom: 16
        }}>
          ❌ {Object.entries(errors).map(([k, v]) => `${k}: ${v}`).join(' | ')}
        </div>
      )}

      {(primary !== null || downstream !== null) && (
        <div>
          {primary !== null && <Table rows={primary} title="Primary Database" />}
          {downstream !== null && <Table rows={downstream} title="Downstream Database" />}
        </div>
      )}
    </div>
  );
}
