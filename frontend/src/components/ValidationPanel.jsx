import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';

const STATUS_ICON  = { pass: '✅', fail: '❌', warn: '⚠️', error: '🔴' };
const STATUS_CLASS = { pass: 'val-pass', fail: 'val-fail', warn: 'val-warn', error: 'val-error' };

const CATEGORY_LABEL = {
  oracle:     '🔷 Oracle Primary DB',
  downstream: '🔶 Oracle Downstream DB',
  tables:     '📋 Table Readiness',
};

// Tables shown first so the user-specific check is always visible without scrolling
const CATEGORY_ORDER = ['tables', 'oracle', 'downstream'];

// Mini data table rendered inside an expanded check row
function DataTable({ rows }) {
  if (!rows || rows.length === 0) return <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>No rows returned.</div>;
  const cols = Object.keys(rows[0]);
  return (
    <div style={{ overflowX: 'auto', marginTop: 6 }}>
      <table className="val-data-table">
        <thead>
          <tr>{cols.map(c => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {cols.map(c => {
                const val = row[c] ?? '—';
                const str = String(val);
                const isLong = str.length > 60;
                return (
                  <td
                    key={c}
                    title={isLong ? str : undefined}
                    style={isLong ? { maxWidth: 280, whiteSpace: 'normal', wordBreak: 'break-word' } : undefined}
                  >
                    {val}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CheckRow({ item }) {
  const [open, setOpen] = useState(false);
  const detailRef = useRef(null);
  const hasData   = Array.isArray(item.data) && item.data.length > 0;
  const hasDetail = hasData || !!(item.detail && item.status !== 'pass');

  function toggle() {
    if (!hasDetail) return;
    const next = !open;
    setOpen(next);
    if (next) {
      // Scroll detail into view after render
      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
    }
  }

  return (
    <div className={`val-check-row ${STATUS_CLASS[item.status]}`}>
      <div
        className="val-check-main"
        onClick={toggle}
        style={{ cursor: hasDetail ? 'pointer' : 'default' }}
      >
        <span className="val-check-icon">{STATUS_ICON[item.status] || '○'}</span>
        <span className="val-check-label">{item.label}</span>
        <span className="val-check-value">{item.value || '—'}</span>
        {hasDetail && (
          <span className="val-check-toggle">{open ? '▲' : '▼'}</span>
        )}
      </div>
      {open && (
        <div className="val-check-detail" ref={detailRef}>
          {item.detail && (
            <div style={{ marginBottom: hasData ? 8 : 0, whiteSpace: 'pre-wrap' }}>
              {item.detail}
            </div>
          )}
          {hasData && <DataTable rows={item.data} />}
        </div>
      )}
    </div>
  );
}

export default function ValidationPanel({ primaryDb, downstreamDb, striimConfig, topology, autoRun = false }) {
  const [result,           setResult]           = useState(null);
  const [loading,          setLoading]          = useState(false);
  const [error,            setError]            = useState(null);
  const [tableList,        setTableList]        = useState('');
  const [dictBuildStatus,  setDictBuildStatus]  = useState(null);
  const [dictBuildLoading, setDictBuildLoading] = useState(false);
  const [instLoading,      setInstLoading]      = useState(false);
  const [instResult,       setInstResult]       = useState(null);
  const firstFailRef = useRef(null);

  // Auto-run once when the panel mounts (i.e. when the tab is opened)
  useEffect(() => {
    if (autoRun) runValidation();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll to first failure after results arrive
  useEffect(() => {
    if (result && (result.failed > 0 || result.errored > 0)) {
      setTimeout(() => firstFailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 150);
    }
  }, [result]);

  async function runValidation() {
    setLoading(true);
    setError(null);
    try {
      const r = await axios.post('/api/validate', {
        primaryDb,
        downstreamDb: topology === 'downstream' ? downstreamDb : null,
        striimConfig: striimConfig?.striimUrl && striimConfig?.appName ? striimConfig : null,
        topology,
        tableList: tableList.trim() || null,
      });
      setResult(r.data);
    } catch (e) {
      setError(e.response?.data?.message || e.message);
    } finally {
      setLoading(false);
    }
  }

  async function runDictBuild() {
    if (!window.confirm('This will execute DBMS_LOGMNR_D.BUILD on the primary database. A new archive log will be created. Proceed?')) return;
    setDictBuildLoading(true);
    setDictBuildStatus(null);
    try {
      const r = await axios.post('/api/action/dict-build', primaryDb);
      setDictBuildStatus({ ok: true, message: r.data.message });
      runValidation();
    } catch (e) {
      setDictBuildStatus({ ok: false, message: e.response?.data?.message || e.message });
    } finally {
      setDictBuildLoading(false);
    }
  }

  async function runInstantiation() {
    if (!tableList.trim()) {
      alert('Enter tables in the "Tables to validate" field first (e.g. HR.EMPLOYEES; HR.DEPARTMENTS)');
      return;
    }
    if (!window.confirm(`This will execute DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION for each table in the list. Proceed?`)) return;
    setInstLoading(true);
    setInstResult(null);
    try {
      const r = await axios.post('/api/action/run-instantiation', { primaryDb, tableList });
      setInstResult(r.data);
      runValidation();
    } catch (e) {
      setInstResult({ ok: false, message: e.response?.data?.message || e.message, results: [], maxScn: null });
    } finally {
      setInstLoading(false);
    }
  }

  // Group checks by category
  const groups = {};
  if (result?.checks) {
    for (const c of result.checks) {
      if (!groups[c.category]) groups[c.category] = [];
      groups[c.category].push(c);
    }
  }

  const summaryColor = !result ? '' : result.failed > 0 || result.errored > 0 ? 'red' : result.warned > 0 ? 'yellow' : 'green';

  return (
    <div className="validation-panel">
      {/* Header row */}
      <div className="validation-header">
        <div className="validation-title">
          <span>✅ Pre-flight Validation</span>
          {result && (
            <span className={`validation-badge ${summaryColor}`}>
              {result.failed + result.errored > 0
                ? `${result.failed + result.errored} failed`
                : result.warned > 0
                ? `${result.warned} warning(s)`
                : `${result.passed}/${result.total} passed ✓`}
            </span>
          )}
          {result && (
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>
              Last run: {new Date(result.timestamp).toLocaleTimeString()}
            </span>
          )}
        </div>
        <button
          className="btn btn-sm btn-blue"
          onClick={runValidation}
          disabled={loading}
        >
          {loading ? <><span className="spinner" /> Running…</> : '↺ Re-run Validation'}
        </button>
      </div>

      {/* Table list input */}
      <div className="val-table-input">
        <label className="val-table-label">
          Tables to validate
          <span className="val-table-hint">Format: SCHEMA.TABLE separated by semicolons — e.g. HR.EMPLOYEES; HR.DEPARTMENTS; SALES.ORDERS</span>
        </label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <textarea
            className="val-table-textarea"
            placeholder="HR.EMPLOYEES; HR.DEPARTMENTS; SALES.ORDERS"
            value={tableList}
            onChange={e => setTableList(e.target.value)}
            rows={2}
          />
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
          Leave empty to skip per-table checks. Table readiness always queries the Primary DB.
        </div>
      </div>

      {/* Loading state */}
      {loading && !result && (
        <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
          <span className="spinner" style={{ width: 20, height: 20, borderWidth: 3 }} />
          <div style={{ marginTop: 12 }}>Running checks against Oracle…</div>
        </div>
      )}

      {error && (
        <div style={{ padding: '10px 16px', color: 'var(--red)', fontSize: 12 }}>❌ {error}</div>
      )}

      {result && (
        <div className="validation-body">
          {/* Summary bar */}
          <div className="validation-summary">
            <span className="vsumm-item pass">✅ {result.passed} passed</span>
            {result.failed  > 0 && <span className="vsumm-item fail">❌ {result.failed} failed</span>}
            {result.warned  > 0 && <span className="vsumm-item warn">⚠️ {result.warned} warnings</span>}
            {result.errored > 0 && <span className="vsumm-item error">🔴 {result.errored} errors</span>}
          </div>

          {/* Checks grouped by category — fixed order: tables → oracle → downstream */}
          <div className="validation-groups">
            {(() => {
              let firstFailAttached = false;
              return CATEGORY_ORDER.filter(cat => groups[cat]).map(cat => {
                const items = groups[cat];
                const isWide = items.some(i => i.data && i.data.length > 0);
                const hasFail = items.some(i => i.status === 'fail' || i.status === 'error');
                const attachRef = hasFail && !firstFailAttached;
                if (attachRef) firstFailAttached = true;
                return (
                  <div key={cat} ref={attachRef ? firstFailRef : null}
                       className={`validation-group${isWide ? ' wide' : ''}`}>
                    <div className="validation-group-title">{CATEGORY_LABEL[cat] || cat}</div>
                    {cat === 'oracle' && items.some(i => i.id === 'dict_builds') && (
                      <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 6, marginBottom: 8 }}>
                        {/* Action buttons row */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <button
                            className="btn btn-sm btn-blue"
                            onClick={runDictBuild}
                            disabled={dictBuildLoading || !!primaryDb?.readOnlyUser}
                            title={primaryDb?.readOnlyUser
                              ? 'Disabled — read-only user has no EXECUTE on DBMS_LOGMNR_D'
                              : 'Execute DBMS_LOGMNR_D.BUILD on the primary database'}
                            style={primaryDb?.readOnlyUser ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
                          >
                            {dictBuildLoading ? <><span className="spinner" /> Running Build…</> : '⚙ Run Dictionary Build'}
                          </button>
                          <button
                            className="btn btn-sm btn-blue"
                            onClick={runInstantiation}
                            disabled={instLoading || !!primaryDb?.readOnlyUser}
                            title={primaryDb?.readOnlyUser
                              ? 'Disabled — read-only user has no EXECUTE on DBMS_CAPTURE_ADM'
                              : 'Execute DBMS_CAPTURE_ADM.PREPARE_TABLE_INSTANTIATION for each table in the list'}
                            style={primaryDb?.readOnlyUser ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
                          >
                            {instLoading ? <><span className="spinner" /> Running Instantiation…</> : '⚡ Run Instantiation'}
                          </button>
                          {primaryDb?.readOnlyUser && (
                            <span style={{ fontSize: 11, color: 'var(--yellow)' }}>
                              🔒 Read-only user — BUILD and Instantiation disabled
                            </span>
                          )}
                          {dictBuildStatus && (
                            <span style={{ fontSize: 12, color: dictBuildStatus.ok ? 'var(--green)' : 'var(--red)' }}>
                              {dictBuildStatus.ok ? '✅' : '❌'} {dictBuildStatus.message}
                            </span>
                          )}
                        </div>

                        {/* Instantiation result */}
                        {instResult && (
                          <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: 12, color: instResult.ok ? 'var(--green)' : 'var(--red)', fontWeight: 600 }}>
                                {instResult.ok ? '✅' : '❌'} {instResult.message}
                              </span>
                              {instResult.maxScn && (
                                <span style={{ fontSize: 12, color: 'var(--text-secondary)',
                                               background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.25)',
                                               borderRadius: 4, padding: '2px 8px' }}>
                                  Starting SCN: <strong style={{ color: 'var(--blue)' }}>{instResult.maxScn}</strong>
                                  <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 6 }}>
                                    (MAX(SCN)+2 from dba_capture_prepared_tables)
                                  </span>
                                </span>
                              )}
                            </div>
                            {instResult.results?.length > 0 && (
                              <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse' }}>
                                <thead>
                                  <tr>
                                    {['Table', 'Status', 'Error'].map(h => (
                                      <th key={h} style={{ textAlign: 'left', padding: '3px 8px', color: 'var(--text-muted)',
                                                           borderBottom: '1px solid var(--border)', fontWeight: 600 }}>{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {instResult.results.map((r, i) => (
                                    <tr key={i}>
                                      <td style={{ padding: '3px 8px', fontFamily: 'monospace', color: 'var(--text-primary)' }}>{r.TABLE}</td>
                                      <td style={{ padding: '3px 8px', color: r.STATUS.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{r.STATUS}</td>
                                      <td style={{ padding: '3px 8px', color: 'var(--red)', fontSize: 10 }}>{r.ERROR || '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {items.map(item => <CheckRow key={item.id} item={item} />)}
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
