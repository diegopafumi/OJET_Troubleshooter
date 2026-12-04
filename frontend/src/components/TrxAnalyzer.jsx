import React, { useState } from 'react';
import axios from 'axios';

// Same-origin: relative path so requests go through the Vite proxy (dev) or the
// serving host (prod) to the backend — works for any client, not just localhost.
const API = '';
const fmt = n => Number(n || 0).toLocaleString();

function Badge({ label, pct, color }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: color || 'var(--accent)' }}>{pct}%</div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{label}</div>
    </div>
  );
}

function Metric({ label, value, sub, accent }) {
  return (
    <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: accent ? 'var(--accent)' : 'var(--text-primary)' }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function peakBadge(n) {
  n = Number(n || 0);
  if (n > 250000) return { color: 'var(--red)',    label: 'Critical' };
  if (n > 50000)  return { color: 'var(--yellow)', label: 'High' };
  return { color: 'var(--green)', label: 'Normal' };
}

function SqlBlock({ title, sql }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>{title}</div>
      <pre style={{
        margin: 0, fontSize: 10, color: 'var(--text-muted)', background: 'var(--bg-primary)',
        border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px',
        whiteSpace: 'pre-wrap', overflowX: 'auto', lineHeight: 1.6
      }}>{sql}</pre>
    </div>
  );
}

export default function TrxAnalyzer({ primaryDb, onApplyToSizing, onSwitchToSizing }) {
  const [tableOwner, setTableOwner] = useState('');
  const [tableName,  setTableName]  = useState('OJET_TRX_ANALYZER');
  const [loading,    setLoading]    = useState(false);
  const [result,     setResult]     = useState(null);
  const [error,      setError]      = useState(null);

  const canRun = !!(primaryDb?.host && primaryDb?.username && tableOwner && tableName);
  const fqt = tableOwner && tableName
    ? `"${tableOwner.toUpperCase()}"."${tableName.toUpperCase()}"`
    : '<OWNER>.<TABLE>';

  async function runAnalysis() {
    setLoading(true);
    setError(null);
    try {
      const { data } = await axios.post(`${API}/api/trx-analyzer/analyze`, {
        primaryDb, tableOwner, tableName,
      });
      setResult(data);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }

  function clearScreen() {
    setResult(null);
    setError(null);
  }

  function applyToSizing() {
    if (!result?.sizing) return;
    const s = result.sizing;
    onApplyToSizing({
      avgRowLen:  String(s.avgBytes),
      rowChanges: String(s.peakLCR),
      dmlType:    s.dmlType,
      txnHours:   s.maxDurationHrs > 0 ? String(Math.ceil(s.maxDurationHrs)) : '',
    });
    onSwitchToSizing();
  }

  const s = result?.sizing;
  const ds = result?.datasetStats?.[0];

  // Build SQL strings for display (substituted with actual table name)
  const queries = buildQueries(fqt);

  return (
    <div style={{ padding: '16px 20px 40px', maxWidth: 980 }}>
      {/* Header */}
      <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
        📊 Trx Analyzer
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20 }}>
        Analyze WAEvent metadata to derive sizing inputs automatically.
      </div>

      {/* Config row */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginBottom: 20, flexWrap: 'wrap' }}>
        <div className="form-group" style={{ margin: 0, minWidth: 160 }}>
          <label style={{ fontSize: 11 }}>Table Owner</label>
          <input type="text" placeholder="e.g. OJET_USER" value={tableOwner}
            onChange={e => setTableOwner(e.target.value.trim())} style={{ textTransform: 'uppercase' }} />
        </div>
        <div className="form-group" style={{ margin: 0, minWidth: 220 }}>
          <label style={{ fontSize: 11 }}>Table Name</label>
          <input type="text" placeholder="OJET_TRX_ANALYZER" value={tableName}
            onChange={e => setTableName(e.target.value.trim())} style={{ textTransform: 'uppercase' }} />
        </div>
        <button onClick={runAnalysis} disabled={!canRun || loading} style={{
          padding: '8px 20px', borderRadius: 6, fontWeight: 600, fontSize: 13,
          background: canRun && !loading ? 'var(--accent)' : 'var(--bg-secondary)',
          color: canRun && !loading ? '#fff' : 'var(--text-muted)',
          border: '1px solid var(--border)', cursor: canRun && !loading ? 'pointer' : 'not-allowed',
          whiteSpace: 'nowrap'
        }}>
          {loading ? '⏳ Running…' : '🔍 Run Analysis'}
        </button>
        {result && !loading && (
          <button onClick={runAnalysis} disabled={loading} style={{
            padding: '8px 14px', borderRadius: 6, fontWeight: 500, fontSize: 12,
            background: 'transparent', color: 'var(--text-muted)',
            border: '1px solid var(--border)', cursor: 'pointer', whiteSpace: 'nowrap'
          }}>
            ↺ Re-run
          </button>
        )}
        {(result || error) && !loading && (
          <button onClick={clearScreen} style={{
            padding: '8px 14px', borderRadius: 6, fontWeight: 500, fontSize: 12,
            background: 'transparent', color: 'var(--text-muted)',
            border: '1px solid var(--border)', cursor: 'pointer', whiteSpace: 'nowrap'
          }}>
            🧹 Clean Up Screen
          </button>
        )}
        {!primaryDb?.host && (
          <span style={{ fontSize: 11, color: 'var(--yellow)', alignSelf: 'center' }}>
            ⚠ Configure Primary DB connection first
          </span>
        )}
      </div>

      {/* Error */}
      {error && (
        <div style={{
          padding: '10px 14px', borderRadius: 6, marginBottom: 16,
          background: 'rgba(220,38,38,0.1)', border: '1px solid var(--red)',
          fontSize: 12, color: 'var(--red)'
        }}>{error}</div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {result && s && (
        <>
          {/* Dataset summary strip */}
          {ds && (
            <div style={{
              marginBottom: 14, padding: '8px 14px', borderRadius: 6, fontSize: 12,
              background: 'var(--bg-secondary)', border: '1px solid var(--border)',
              display: 'flex', gap: 24, flexWrap: 'wrap'
            }}>
              <span><strong style={{ color: 'var(--text-primary)' }}>{fmt(ds.TOTAL_ROWS)}</strong> <span style={{ color: 'var(--text-muted)' }}>Total rows</span></span>
              <span><strong style={{ color: 'var(--text-primary)' }}>{fmt(ds.TOTAL_TRANSACTIONS)}</strong> <span style={{ color: 'var(--text-muted)' }}>Transactions (Begin-Commit-End)</span></span>
              <span><strong style={{ color: 'var(--text-primary)' }}>{fmt(ds.TOTAL_DMLS)}</strong> <span style={{ color: 'var(--text-muted)' }}>DML operations</span></span>
              <span><strong style={{ color: 'var(--text-primary)' }}>{Number(ds.AVG_LCRS_PER_TXN || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })}</strong> <span style={{ color: 'var(--text-muted)' }}>Avg LCRs/txn</span></span>
              <span><strong style={{ color: 'var(--text-primary)' }}>{fmt(ds.DISTINCT_TABLES)}</strong> <span style={{ color: 'var(--text-muted)' }}>Distinct Tables</span></span>
            </div>
          )}

          {/* Peak + DML mix */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>Peak Transaction</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--accent)' }}>{fmt(s.peakLCR)}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>LCRs (Events) in a single transaction (per Commit)</div>
              {s.maxDurationHrs > 0 && (
                <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-secondary)' }}>
                  Longest txn: <strong>{s.maxDurationHrs}h</strong>
                </div>
              )}
            </div>
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 12 }}>
                DML Mix — detected: <strong style={{ color: 'var(--accent)', textTransform: 'capitalize' }}>{s.dmlType}</strong>
              </div>
              <div style={{ display: 'flex', gap: 24 }}>
                <Badge label="INSERT" pct={s.insertPct} color="var(--green)" />
                <Badge label="UPDATE" pct={s.updatePct} color="var(--yellow)" />
                <Badge label="DELETE" pct={s.deletePct} color="var(--red)" />
              </div>
            </div>
          </div>

          {/* Histogram */}
          {result.histogram?.length > 0 && (
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8, marginBottom: 12, overflow: 'hidden' }}>
              <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border)', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                Transaction Size Distribution (# of Transactions grouped by # of Events)
              </div>
              <div style={{ padding: '10px 14px' }}>
                {result.histogram.map((row, i) => {
                  const pct = Number(row.PCT || 0);
                  const isLarge = row.SIZE_BUCKET?.includes('100,000') || row.SIZE_BUCKET?.includes('1,000,000');
                  return (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                      <div style={{ width: 150, fontSize: 11, color: 'var(--text-secondary)', flexShrink: 0 }}>{row.SIZE_BUCKET}</div>
                      <div style={{ flex: 1, background: 'var(--bg-primary)', borderRadius: 4, height: 14, overflow: 'hidden' }}>
                        <div style={{
                          width: `${Math.max(pct, 1.5)}%`, height: '100%', borderRadius: 4,
                          minWidth: pct > 0 ? 3 : 0,
                          background: isLarge
                            ? 'linear-gradient(90deg, var(--red), #f87171)'
                            : 'linear-gradient(90deg, var(--accent), #60a5fa)'
                        }} />
                      </div>
                      <div style={{ width: 60, fontSize: 11, color: 'var(--text-muted)', textAlign: 'right', flexShrink: 0 }}>
                        {fmt(row.TXN_COUNT)} ({pct}%)
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Top Tables */}
          {result.topTables?.length > 0 && (
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8, marginBottom: 12, overflow: 'hidden' }}>
              <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border)', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                Top Tables by LCR Volume
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-primary)' }}>
                      {['Table', 'Total LCRs', 'Transactions', 'Avg LCRs/Txn', 'Peak in 1 Txn', 'Sizing concern'].map(h => (
                        <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 10, color: 'var(--text-muted)', fontWeight: 600, borderBottom: '1px solid var(--border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.topTables.map((row, i) => {
                      const badge = peakBadge(row.PEAK_IN_SINGLE_TXN);
                      return (
                        <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '6px 10px', color: 'var(--text-primary)', fontWeight: 500 }}>{row.TABLE_NAME || '—'}</td>
                          <td style={{ padding: '6px 10px', color: 'var(--text-secondary)' }}>{fmt(row.TOTAL_LCRS)}</td>
                          <td style={{ padding: '6px 10px', color: 'var(--text-secondary)' }}>{fmt(row.TXN_COUNT)}</td>
                          <td style={{ padding: '6px 10px', color: 'var(--text-secondary)' }}>
                            {Number(row.AVG_LCRS_PER_TXN || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })}
                          </td>
                          <td style={{ padding: '6px 10px', fontWeight: 600, color: badge.color }}>{fmt(row.PEAK_IN_SINGLE_TXN)}</td>
                          <td style={{ padding: '6px 10px' }}>
                            <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: badge.color + '22', color: badge.color, fontWeight: 600 }}>
                              {badge.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sizing Recommendations */}
          <div style={{ border: '1px solid var(--accent)', borderRadius: 8, marginBottom: 16, overflow: 'hidden' }}>
            <div style={{
              padding: '10px 14px', background: 'rgba(99,102,241,0.08)',
              borderBottom: '1px solid var(--accent)',
              fontSize: 12, fontWeight: 700, color: 'var(--accent)'
            }}>
              Sizing Recommendations — based on peak transaction ({fmt(s.peakLCR)} LCRs · {s.dmlType} DML · {s.avgBytes} bytes/row avg)
            </div>
            <div style={{ padding: '14px 16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 14 }}>
                <Metric label="STREAMS_POOL_SIZE" value={`${s.streamsMB} MB`} sub={`${s.rawDataGB} GB raw × 1.10`} accent />
                <Metric label="TransactionBufferSpilloverCount" value={fmt(s.spillCount)} sub="Peak LCRs × 1.25" accent />
                <Metric label="OJetConfig MAX_SGA_SIZE" value={`${s.maxSgaMB} MB`} sub="80% of STREAMS_POOL" accent />
                <Metric
                  label="TransactionAgeSpilloverLimit"
                  value={`${fmt(s.ageLimit)}s`}
                  sub={s.maxDurationHrs > 0 ? `${s.maxDurationHrs}h observed × 1.20` : 'Default 10h'}
                  accent={s.maxDurationHrs > 0}
                />
              </div>

              {/* Row size note */}
              {rowSizeNote(result, s)}

              {/* Oracle command */}
              <div style={{ marginBottom: 10, padding: '10px 12px', background: 'var(--bg-primary)', border: '1px solid var(--border)', borderRadius: 6 }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 600 }}>Oracle — Alter STREAMS_POOL_SIZE</div>
                <pre style={{ margin: 0, fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
{`ALTER SYSTEM SET STREAMS_POOL_SIZE = ${s.streamsMB}M SCOPE=BOTH SID='*';`}
                </pre>
              </div>

              {/* TQL snippet */}
              <div style={{ padding: '10px 12px', background: 'var(--bg-primary)', border: '1px solid var(--border)', borderRadius: 6 }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 600 }}>Striim TQL — Source properties</div>
                <pre style={{ margin: 0, fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
{`OJetConfig: '{"APPLY":["MAX_SGA_SIZE:${s.maxSgaMB}"]}',
TransactionBufferSpilloverCount: '${s.spillCount}',
TransactionAgeSpilloverLimit: '${s.ageLimit}'`}
                </pre>
              </div>
            </div>
            <div style={{ padding: '10px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: 10, alignItems: 'center' }}>
              <button onClick={applyToSizing} style={{
                padding: '7px 18px', borderRadius: 6, fontWeight: 600, fontSize: 12,
                background: 'var(--accent)', color: '#fff', border: 'none', cursor: 'pointer'
              }}>
                → Apply to Sizing Calculator
              </button>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Pre-fills AvgRowLen, PeakLCRs, DML type and duration</span>
            </div>
          </div>

          {/* Top 10 transactions detail */}
          {result.topTxns?.length > 0 && (
            <details style={{ marginBottom: 12 }}>
              <summary style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', cursor: 'pointer', marginBottom: 8, userSelect: 'none' }}>
                Top 10 Transactions by LCR count
              </summary>
              <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-primary)' }}>
                      {['Rank', 'TxnID', 'LCR Count'].map(h => (
                        <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 10, color: 'var(--text-muted)', fontWeight: 600, borderBottom: '1px solid var(--border)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.topTxns.map((row, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '5px 10px', color: 'var(--text-muted)' }}>#{i + 1}</td>
                        <td style={{ padding: '5px 10px', color: 'var(--text-secondary)', fontFamily: 'monospace', fontSize: 11 }}>{row.TXNID}</td>
                        <td style={{ padding: '5px 10px', fontWeight: 600, color: i === 0 ? 'var(--accent)' : 'var(--text-primary)' }}>{fmt(row.LCR_COUNT)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          {/* ── Queries Used ──────────────────────────────────────────────────── */}
          <details style={{ marginBottom: 12 }}>
            <summary style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', cursor: 'pointer', marginBottom: 12, userSelect: 'none' }}>
              Queries executed against {fqt}
            </summary>
            <div style={{ padding: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8 }}>
              <SqlBlock title="Q1 — Top 10 transactions by LCR count" sql={queries.q1} />
              <SqlBlock title="Q2 — Top 15 tables by total LCR volume" sql={queries.q2} />
              <SqlBlock title="Q3 — DML type breakdown (INSERT / UPDATE / DELETE)" sql={queries.q3} />
              <SqlBlock title="Q4 — Duration of top 3 transactions" sql={queries.q4} />
              <SqlBlock title="Q5 — Average row size from SQLRedoLength" sql={queries.q5} />
              <SqlBlock title="Q6 — Transaction size distribution histogram" sql={queries.q6} />
              <SqlBlock title="Q7 — Dataset summary statistics" sql={queries.q7} />
            </div>
          </details>

          {/* ── Additional Queries (for manual use) ───────────────────────────── */}
          <details style={{ marginBottom: 12 }}>
            <summary style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', cursor: 'pointer', marginBottom: 12, userSelect: 'none' }}>
              Additional queries for deeper analysis (run manually in DBeaver / SQL*Plus)
            </summary>
            <div style={{ padding: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8 }}>
              <SqlBlock
                title="Concurrent LCRs during the largest transaction's lifetime (worst-case buffer pressure)"
                sql={queries.concurrent}
              />
              <SqlBlock
                title="Per-table DML breakdown — INSERT/UPDATE/DELETE mix per table"
                sql={queries.perTableDml}
              />
              <SqlBlock
                title="Tables associated with the top 5 largest transactions"
                sql={queries.topTxnTables}
              />
              <SqlBlock
                title="LAG analysis — min/max/avg commit-to-Striim lag (requires OPERATION_TS + CURR_DT columns)"
                sql={queries.lag}
              />
            </div>
          </details>
        </>
      )}
    </div>
  );
}

function rowSizeNote(result, s) {
  if (result.errors?.rowSize) {
    return (
      <div style={{ marginBottom: 10, fontSize: 11, color: 'var(--yellow)', padding: '6px 10px', background: 'var(--bg-primary)', borderRadius: 6, border: '1px solid var(--border)' }}>
        ⚠ SQLRedoLength not available — using 500 bytes/row default. Adjust in Sizing Calculator after applying.
      </div>
    );
  }
  const rs = result.rowSize?.[0];
  if (!rs) return null;

  const avgBytes = Number(s.avgBytes || 0);
  const maxBytes = Number(rs.MAX_ROW_BYTES || 0);
  const peakLCR  = Number(s.peakLCR || 0);

  // Worst-case: peak transaction filled with max-size rows
  const DML_MULT = { mixed: 1.3, insert: 1.0, update: 2.0, delete: 0.8 };
  const mult = DML_MULT[s.dmlType] || 1.3;
  const LCR_OVERHEAD = 400;
  const worstBytesPerLCR = (maxBytes * mult) + LCR_OVERHEAD;
  const worstGB  = (peakLCR * worstBytesPerLCR) / 1e9;
  const worstMB  = Math.ceil(worstGB * 1.1 * 1024);

  // Ratio: how many times larger is max vs avg
  const ratio = avgBytes > 0 ? Math.round(maxBytes / avgBytes) : 0;
  const isHighRisk = ratio >= 10 || maxBytes >= 5000;

  return (
    <div style={{
      marginBottom: 10, padding: '10px 12px', background: 'var(--bg-primary)',
      borderRadius: 6, border: `1px solid ${isHighRisk ? 'var(--yellow)' : 'var(--border)'}`,
      fontSize: 11
    }}>
      {/* Summary line */}
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: isHighRisk ? 8 : 0 }}>
        <span style={{ color: 'var(--text-muted)' }}>
          SQLRedoLength — avg: <strong style={{ color: 'var(--text-primary)' }}>{fmt(avgBytes)} bytes</strong>
        </span>
        <span style={{ color: 'var(--text-muted)' }}>
          max: <strong style={{ color: isHighRisk ? 'var(--yellow)' : 'var(--text-primary)' }}>{fmt(maxBytes)} bytes</strong>
          {ratio > 1 && <span style={{ color: 'var(--text-muted)' }}> ({ratio}× avg)</span>}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>
          sampled: <strong style={{ color: 'var(--text-primary)' }}>{fmt(rs.TOTAL_OPS)}</strong> DML ops
        </span>
      </div>

      {/* Risk explanation — only when max is meaningfully larger than avg */}
      {isHighRisk && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 2 }}>
          <div style={{ color: 'var(--yellow)', fontWeight: 600, marginBottom: 5 }}>
            ⚠ Large row size gap — worst-case sizing may differ significantly
          </div>
          <div style={{ color: 'var(--text-muted)', lineHeight: 1.7 }}>
            The sizing recommendation above uses the <strong style={{ color: 'var(--text-primary)' }}>average ({fmt(avgBytes)} bytes)</strong> and
            assumes a typical mix of row sizes. However, your largest rows are <strong style={{ color: 'var(--yellow)' }}>{fmt(maxBytes)} bytes</strong> — {ratio}× larger than average.
            <br />
            <br />
            Likely causes:
            <ul style={{ margin: '4px 0 4px 16px', padding: 0 }}>
              <li><strong style={{ color: 'var(--text-primary)' }}>SendBeforeImage: true</strong> — UPDATEs carry both old and new column values, which can double the redo size for wide rows.</li>
              <li>Tables with <strong style={{ color: 'var(--text-primary)' }}>large VARCHAR2 / CLOB / JSON columns</strong> — long strings inflate the SQL redo reconstruction.</li>
            </ul>
            If those wide rows are concentrated inside one of your large transactions, the real memory footprint could be much higher:
            <br />
            <div style={{ marginTop: 6, padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: 5, fontFamily: 'monospace' }}>
              Worst case: {fmt(peakLCR)} LCRs × {fmt(Math.round(worstBytesPerLCR))} bytes/LCR × 1.10 ={' '}
              <strong style={{ color: 'var(--yellow)' }}>{worstMB} MB STREAMS_POOL_SIZE</strong>
              {worstMB > s.streamsMB && (
                <span style={{ color: 'var(--red)', marginLeft: 8 }}>
                  ({worstMB - s.streamsMB} MB more than the avg-based recommendation above)
                </span>
              )}
            </div>
            <br />
            <strong style={{ color: 'var(--text-primary)' }}>Recommendation:</strong> Start with the avg-based sizing, monitor
            {' '}<code>dba_apply_spill_txn</code> and Striim's spill-to-disk alerts after deployment.
            If spills occur on specific tables, raise <code>STREAMS_POOL_SIZE</code> toward the worst-case value ({worstMB} MB).
          </div>
        </div>
      )}
    </div>
  );
}

function buildQueries(fqt) {
  return {
    q1: `SELECT TxnID, COUNT(*) AS LCR_COUNT
FROM ${fqt}
WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
GROUP BY TxnID
ORDER BY LCR_COUNT DESC
FETCH FIRST 10 ROWS ONLY;`,

    q2: `SELECT EntityName AS TABLE_NAME,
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
FETCH FIRST 15 ROWS ONLY;`,

    q3: `SELECT OperationName, COUNT(*) AS OPERATION_COUNT
FROM ${fqt}
GROUP BY OperationName
ORDER BY OPERATION_COUNT DESC;`,

    q4: `WITH top_txns AS (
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
ORDER BY t.LCR_COUNT DESC;`,

    q5: `SELECT
  ROUND(AVG(TO_NUMBER(REGEXP_SUBSTR(SQLRedoLength, '^\\d+'))), 0) AS AVG_ROW_BYTES,
  ROUND(MAX(TO_NUMBER(REGEXP_SUBSTR(SQLRedoLength, '^\\d+'))), 0) AS MAX_ROW_BYTES,
  COUNT(*) AS TOTAL_OPS
FROM ${fqt}
WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
  AND SQLRedoLength IS NOT NULL
  AND REGEXP_LIKE(SQLRedoLength, '^\\d+');`,

    q6: `SELECT SIZE_BUCKET, COUNT(*) AS TXN_COUNT,
       ROUND(COUNT(*) * 100 / SUM(COUNT(*)) OVER (), 1) AS PCT
FROM (
  SELECT CASE
    WHEN lcr_count < 1000    THEN '1 — 999'
    WHEN lcr_count < 10000   THEN '1,000 — 9,999'
    WHEN lcr_count < 100000  THEN '10,000 — 99,999'
    WHEN lcr_count < 1000000 THEN '100,000 — 999,999'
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
ORDER BY MIN_LCR;`,

    q7: `SELECT
  COUNT(*)                                                               AS TOTAL_ROWS,
  COUNT(DISTINCT TxnID)                                                  AS TOTAL_TRANSACTIONS,
  COUNT(CASE WHEN OperationName NOT IN ('BEGIN','COMMIT') THEN 1 END)    AS TOTAL_DMLS,
  ROUND(COUNT(CASE WHEN OperationName NOT IN ('BEGIN','COMMIT') THEN 1 END)
        / NULLIF(COUNT(DISTINCT TxnID), 0), 1)                           AS AVG_LCRS_PER_TXN,
  COUNT(DISTINCT EntityName)                                             AS DISTINCT_TABLES
FROM ${fqt};`,

    concurrent: `-- Step 1: Get the time window of the largest transaction
WITH top_txn AS (
  SELECT TxnID, MIN(TimeStamp) AS START_TS, MAX(COMMIT_TIMESTAMP) AS END_TS
  FROM ${fqt}
  WHERE TxnID = (
    SELECT TxnID FROM (
      SELECT TxnID, COUNT(*) AS cnt
      FROM ${fqt}
      WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
      GROUP BY TxnID
      ORDER BY cnt DESC
    ) WHERE ROWNUM = 1
  )
  GROUP BY TxnID
)
-- Step 2: Count ALL LCRs from ALL transactions active during that window
SELECT COUNT(*) AS CONCURRENT_LCRS_DURING_PEAK_TXN
FROM ${fqt} m, top_txn t
WHERE m.OperationName NOT IN ('BEGIN', 'COMMIT')
  AND m.TimeStamp     <= t.END_TS
  AND m.COMMIT_TIMESTAMP >= t.START_TS;

-- NOTE: This shows how many LCRs OJET must buffer simultaneously at peak.
-- If this exceeds your TransactionBufferSpilloverCount, spill-to-disk will occur.`,

    perTableDml: `SELECT EntityName AS TABLE_NAME,
       COUNT(CASE WHEN OperationName = 'INSERT' THEN 1 END) AS INSERTS,
       COUNT(CASE WHEN OperationName = 'UPDATE' THEN 1 END) AS UPDATES,
       COUNT(CASE WHEN OperationName = 'DELETE' THEN 1 END) AS DELETES,
       COUNT(*) AS TOTAL,
       ROUND(COUNT(CASE WHEN OperationName = 'INSERT' THEN 1 END) * 100 / NULLIF(COUNT(*), 0), 1) AS INS_PCT,
       ROUND(COUNT(CASE WHEN OperationName = 'UPDATE' THEN 1 END) * 100 / NULLIF(COUNT(*), 0), 1) AS UPD_PCT,
       ROUND(COUNT(CASE WHEN OperationName = 'DELETE' THEN 1 END) * 100 / NULLIF(COUNT(*), 0), 1) AS DEL_PCT
FROM ${fqt}
WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
  AND EntityName IS NOT NULL
GROUP BY EntityName
ORDER BY TOTAL DESC
FETCH FIRST 10 ROWS ONLY;`,

    topTxnTables: `-- Tables touched by the 5 largest transactions
SELECT TableName, COUNT(*) AS eventCount, TxnID
FROM ${fqt}
WHERE TxnID IN (
  SELECT TxnID FROM (
    SELECT TxnID, COUNT(*) AS cnt
    FROM ${fqt}
    WHERE OperationName NOT IN ('BEGIN', 'COMMIT')
    GROUP BY TxnID
    ORDER BY cnt DESC
  ) WHERE ROWNUM <= 5
)
GROUP BY TableName, TxnID
ORDER BY TxnID, eventCount DESC;`,

    lag: `-- Requires columns: CURR_DT (ISO timestamp string) and OPERATION_TS (epoch milliseconds NUMBER)
WITH latency_data AS (
  SELECT (
    EXTRACT(DAY    FROM diff_ts) * 86400 +
    EXTRACT(HOUR   FROM diff_ts) * 3600  +
    EXTRACT(MINUTE FROM diff_ts) * 60    +
    EXTRACT(SECOND FROM diff_ts)
  ) AS lag_seconds
  FROM (
    SELECT
      TO_TIMESTAMP_TZ(CURR_DT, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM')
      - (TIMESTAMP '1970-01-01 00:00:00 UTC' + NUMTODSINTERVAL(OPERATION_TS / 1000, 'SECOND'))
    AS diff_ts
    FROM ${fqt}
  )
)
SELECT
  ROUND(MIN(lag_seconds), 3) AS MIN_LAG_S,
  ROUND(AVG(lag_seconds), 3) AS AVG_LAG_S,
  ROUND(MAX(lag_seconds), 3) AS MAX_LAG_S
FROM latency_data;`
  };
}
