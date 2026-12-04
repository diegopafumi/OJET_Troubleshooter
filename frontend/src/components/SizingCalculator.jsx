import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';

// ─── DML type multipliers ─────────────────────────────────────────────────────
// INSERT  : full new row                           → 1.0×
// UPDATE  : before + after image (SendBeforeImage) → 2.0×
// DELETE  : key columns + metadata, smaller        → 0.8×
// Mixed   : weighted average                       → 1.3×
const DML_OPTIONS = [
  { value: 'mixed',   label: 'Mixed (default)',                multiplier: 1.3 },
  { value: 'insert',  label: 'All INSERTs',                    multiplier: 1.0 },
  { value: 'update',  label: 'All UPDATEs (with before image)',multiplier: 2.0 },
  { value: 'delete',  label: 'All DELETEs',                    multiplier: 0.8 },
];

// TDE does NOT inflate per-LCR size — LCRs carry plaintext (decrypted before LogMiner).
// TDE's real cost is capture latency (block decryption + wallet ops), which means more
// LCRs accumulate in the pool before being sent. We model this as a larger pool safety
// margin (1.20 vs 1.10), not a per-LCR multiplier.
const TDE_CAPTURE_BUFFER = 1.20;  // 20% headroom when TDE is active
const BASE_CAPTURE_BUFFER = 1.10; // 10% headroom without TDE
const LCR_OVERHEAD = 400; // bytes: XID, SCN, position, column metadata, etc.

function calcSizing({ avgRowLen, rowChanges, dmlType, tde, txnHours }) {
  const rc  = Number(rowChanges);
  const arl = Number(avgRowLen);
  const hrs = Number(txnHours) || 0;
  if (!rc || !arl) return null;

  const dml = DML_OPTIONS.find(d => d.value === dmlType) || DML_OPTIONS[0];

  // Effective bytes per LCR — TDE does not change this value
  const bytesPerLCR = (arl * dml.multiplier) + LCR_OVERHEAD;

  // Memory needed to hold the full transaction
  const captureBuffer = tde ? TDE_CAPTURE_BUFFER : BASE_CAPTURE_BUFFER;
  const rawDataGB  = (rc * bytesPerLCR) / 1e9;
  const streamsGB  = rawDataGB * captureBuffer;
  const streamsMB  = Math.ceil(streamsGB * 1024);
  const maxSgaMB   = Math.ceil(streamsMB * 0.80); // 80% for Apply → leaves 20% for LogMiner/Capture

  // Spill thresholds
  const spillCount = Math.ceil(rc * 1.25);
  const ageLimit   = hrs > 0 ? Math.ceil(hrs * 3600 * 1.2) : 36000; // 20% safety buffer

  return {
    bytesPerLCR:  Math.round(bytesPerLCR).toLocaleString(),
    rawDataGB:    rawDataGB.toFixed(3),
    streamsGB:    streamsGB.toFixed(3),
    streamsMB,
    maxSgaMB,
    spillCount:   spillCount.toLocaleString(),
    spillCountRaw: spillCount,
    ageLimit,
    ageLimitHrs:  (ageLimit / 3600).toFixed(1),
  };
}

function Card({ label, value, sub, warn }) {
  return (
    <div style={{
      background: 'var(--bg-secondary)', border: `1px solid ${warn ? 'var(--yellow-border, #78350f)' : 'var(--border)'}`,
      borderRadius: 8, padding: '14px 16px'
    }}>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent)', marginBottom: 4 }}>{value}</div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{sub}</div>
    </div>
  );
}

const SYSAUX_MIN_GB = 16;

export default function SizingCalculator({ preset, onPresetApplied, primaryDb }) {
  const [avgRowLen,  setAvgRowLen]  = useState('');
  const [rowChanges, setRowChanges] = useState('');
  const [dmlType,    setDmlType]    = useState('mixed');
  const [tde,        setTde]        = useState(false);
  const [txnHours,   setTxnHours]   = useState('');
  const [sysaux,     setSysaux]     = useState(null);
  const [sysauxErr,  setSysauxErr]  = useState(null);
  const sysauxFetchedFor = useRef(null);

  // Apply preset from Trx Analyzer when provided
  React.useEffect(() => {
    if (!preset) return;
    if (preset.avgRowLen  != null) setAvgRowLen(preset.avgRowLen);
    if (preset.rowChanges != null) setRowChanges(preset.rowChanges);
    if (preset.dmlType    != null) setDmlType(preset.dmlType);
    if (preset.txnHours   != null) setTxnHours(preset.txnHours);
    if (onPresetApplied) onPresetApplied();
  }, [preset]);

  const [presetApplied, setPresetApplied] = React.useState(false);
  React.useEffect(() => {
    if (preset) { setPresetApplied(true); const t = setTimeout(() => setPresetApplied(false), 4000); return () => clearTimeout(t); }
  }, [preset]);

  const result = calcSizing({ avgRowLen, rowChanges, dmlType, tde, txnHours });

  // Only fetch when sizing results are shown AND primaryDb is set.
  // Cache by connection key to avoid re-fetching on every keystroke.
  useEffect(() => {
    if (!result || !primaryDb?.host || !primaryDb?.sid) return;
    const key = `${primaryDb.host}:${primaryDb.port}:${primaryDb.sid}`;
    if (sysauxFetchedFor.current === key) return;
    sysauxFetchedFor.current = key;
    setSysaux(null);
    setSysauxErr(null);
    axios.post('/api/sysaux', primaryDb)
      .then(r => setSysaux(r.data))
      .catch(e => setSysauxErr(e.response?.data?.error || e.message));
  }, [result, primaryDb?.host, primaryDb?.sid, primaryDb?.port]);

  const hasInput = !!(avgRowLen || rowChanges || txnHours || tde || dmlType !== 'mixed');
  function clearScreen() {
    setAvgRowLen('');
    setRowChanges('');
    setTxnHours('');
    setDmlType('mixed');
    setTde(false);
  }

  const inp = (label, val, set, placeholder, type = 'number') => (
    <div className="form-group">
      <label>{label}</label>
      <input type={type} placeholder={placeholder} value={val}
             onChange={e => set(e.target.value)} />
    </div>
  );

  return (
    <div style={{ padding: '16px 20px 32px', maxWidth: 900 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
        🧮 OJET Sizing Calculator
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: presetApplied ? 8 : 20 }}>
        Estimate STREAMS_POOL_SIZE, MAX_SGA_SIZE, and spill thresholds for your OJET workload.
        Results are ESTIMATES!! — Validate against actual memory usage after deployment.
      </div>
      {presetApplied && (
        <div style={{
          marginBottom: 16, padding: '8px 12px', borderRadius: 6, fontSize: 12,
          background: 'rgba(99,102,241,0.12)', border: '1px solid var(--accent)',
          color: 'var(--accent)', fontWeight: 600
        }}>
          ✓ Values applied from Trx Analyzer
        </div>
      )}

      {/* Inputs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 16 }}>
        {inp('Average Row Length (bytes)', avgRowLen, setAvgRowLen, 'e.g. 500')}
        {inp('Peak Row Changes per Transaction', rowChanges, setRowChanges, 'e.g. 1000000')}
        {inp('Max Transaction Duration (hours)', txnHours, setTxnHours, 'e.g. 2')}

        <div className="form-group">
          <label>DML Type</label>
          <select value={dmlType} onChange={e => setDmlType(e.target.value)}>
            {DML_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 20 }}>
          <input type="checkbox" id="tde" checked={tde} onChange={e => setTde(e.target.checked)}
                 style={{ width: 16, height: 16, cursor: 'pointer' }} />
          <label htmlFor="tde" style={{ cursor: 'pointer', margin: 0 }}>
            TDE Encryption active
            <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>
              Increases pool buffer 10% → 20% (capture latency, not LCR size)
            </div>
          </label>
        </div>
      </div>

      {hasInput && (
        <div style={{ marginBottom: 16 }}>
          <button onClick={clearScreen} style={{
            padding: '8px 14px', borderRadius: 6, fontWeight: 500, fontSize: 12,
            background: 'transparent', color: 'var(--text-muted)',
            border: '1px solid var(--border)', cursor: 'pointer', whiteSpace: 'nowrap'
          }}>
            🧹 Clean Up Screen
          </button>
        </div>
      )}

      {/* Results */}
      {result && (
        <>
          {/* Assumption notes */}
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 16,
                        padding: '8px 12px', background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)', borderRadius: 6 }}>
            <strong style={{ color: 'var(--text-primary)' }}>Assumptions: </strong>
            {DML_OPTIONS.find(d => d.value === dmlType)?.label} (×{DML_OPTIONS.find(d => d.value === dmlType)?.multiplier})
            {tde ? ` · TDE active → pool buffer ×${TDE_CAPTURE_BUFFER} (capture latency, not per-LCR size)` : ` · No TDE → pool buffer ×${BASE_CAPTURE_BUFFER}`}
            {' · '}LCR overhead +{LCR_OVERHEAD} bytes
            {' → '}~{result.bytesPerLCR} bytes/LCR estimated
            {txnHours ? ` · Transaction duration ${txnHours}h → age limit ${result.ageLimitHrs}h` : ' · Age limit defaulted to 10h (no duration entered)'}
          </div>

          {/* Metric cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 20 }}>
            <Card
              label="Estimated bytes / LCR"
              value={`~${result.bytesPerLCR} bytes`}
              sub={tde ? 'TDE has no effect on LCR size (plaintext in memory)' : 'No TDE'}
            />
            <Card
              label="Raw memory needed"
              value={`${result.rawDataGB} GB`}
              sub="Peak transaction × bytes/LCR"
            />
            <Card
              label="STREAMS_POOL_SIZE"
              value={`${result.streamsGB} GB (${result.streamsMB} MB)`}
              sub={tde ? `Raw × ${TDE_CAPTURE_BUFFER} (TDE latency buffer) — set per RAC instance` : `Raw × ${BASE_CAPTURE_BUFFER} — set per RAC instance`}
            />
            <Card
              label="APPLY MAX_SGA_SIZE (OJetConfig)"
              value={`${result.maxSgaMB} MB`}
              sub="80% of pool — leaves 20% for capture + LogMiner"
            />
            <Card
              label="TransactionBufferSpilloverCount"
              value={result.spillCount}
              sub="Peak LCR count × 1.25"
            />
            <Card
              label="TransactionAgeSpilloverLimit"
              value={`${result.ageLimit.toLocaleString()}s (${result.ageLimitHrs}h)`}
              sub={txnHours ? `Transaction duration ${txnHours}h × 1.20 safety` : 'Default 10h — enter duration above to customize'}
              warn={!txnHours}
            />
          </div>

          {/* Oracle command */}
          <div style={{ marginBottom: 12, padding: '12px 16px', background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)', borderRadius: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)', marginBottom: 8 }}>
              Oracle — Alter STREAMS_POOL_SIZE
            </div>
            <pre style={{ margin: 0, color: 'var(--text-muted)', fontSize: 11, whiteSpace: 'pre-wrap' }}>
{`ALTER SYSTEM SET STREAMS_POOL_SIZE = ${result.streamsMB}M SCOPE=BOTH SID='*';`}
            </pre>
          </div>

          {/* Striim TQL snippet */}
          <div style={{ padding: '12px 16px', background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)', borderRadius: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)', marginBottom: 8 }}>
              Striim TQL — Source definition
            </div>
            <pre style={{ margin: 0, color: 'var(--text-muted)', fontSize: 11, whiteSpace: 'pre-wrap' }}>
{`OJetConfig: '{"APPLY":["MAX_SGA_SIZE:${result.maxSgaMB}"]}',
TransactionBufferSpilloverCount: '${result.spillCountRaw}',
TransactionAgeSpilloverLimit: '${result.ageLimit}'`}
            </pre>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8 }}>
              MAX_SGA_SIZE is an Oracle APPLY parameter (set via OJetConfig).
              TransactionBufferSpilloverCount and TransactionAgeSpilloverLimit are Striim TQL source properties — do NOT add them to OJetConfig.
            </div>
          </div>

          {/* SYSAUX tablespace */}
          {(sysaux || sysauxErr) && (() => {
            if (sysauxErr) return (
              <div style={{ marginBottom: 12, padding: '12px 16px', background: 'var(--bg-secondary)',
                            border: '1px solid var(--border)', borderRadius: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)', marginBottom: 4 }}>
                  Oracle — SYSAUX Tablespace
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Could not query SYSAUX: {sysauxErr}</div>
              </div>
            );
            const totalGb  = Number(sysaux.TOTAL_GB);
            const usedGb   = Number(sysaux.USED_GB);
            const freeGb   = Number(sysaux.FREE_GB);
            const pct      = Number(sysaux.PCT_USED);
            const needsGb  = Math.max(0, SYSAUX_MIN_GB - totalGb);
            const addMb    = Math.ceil(needsGb * 1024);
            const statusColor = totalGb >= SYSAUX_MIN_GB ? 'var(--green, #16a34a)' : pct > 80 ? 'var(--red, #dc2626)' : 'var(--yellow, #ca8a04)';
            const statusLabel = totalGb >= SYSAUX_MIN_GB ? '✓ Meets 16 GB minimum' : `⚠ Below 16 GB minimum — needs +${needsGb.toFixed(2)} GB`;
            return (
              <div style={{ marginBottom: 12, padding: '12px 16px', background: 'var(--bg-secondary)',
                            border: '1px solid var(--border)', borderRadius: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)', marginBottom: 8 }}>
                  Oracle — SYSAUX Tablespace
                </div>
                <div style={{ display: 'flex', gap: 24, marginBottom: 10, flexWrap: 'wrap' }}>
                  {[
                    ['Allocated', `${totalGb} GB`],
                    ['Used',      `${usedGb} GB`],
                    ['Free',      `${freeGb} GB`],
                    ['Usage',     `${pct}%`],
                    ['Minimum required', `${SYSAUX_MIN_GB} GB`],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{k}</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{v}</div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 11, fontWeight: 600, color: statusColor, marginBottom: needsGb > 0 ? 8 : 0 }}>
                  {statusLabel}
                </div>
                {needsGb > 0 && (
                  <pre style={{ margin: 0, color: 'var(--text-muted)', fontSize: 11, whiteSpace: 'pre-wrap' }}>
{`ALTER TABLESPACE SYSAUX ADD DATAFILE SIZE ${addMb}M AUTOEXTEND ON NEXT 512M;`}
                  </pre>
                )}
              </div>
            );
          })()}

          {/* Formula footnote */}
          <div style={{ marginTop: 12, fontSize: 10, color: 'var(--text-muted)', lineHeight: 2,
                        padding: '10px 12px', background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)', borderRadius: 6 }}>
            <strong style={{ color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>Formulas used:</strong>
            <div>① bytes/LCR = (AvgRowLen × DML_multiplier) + {LCR_OVERHEAD} bytes overhead</div>
            <div>② Raw = LCR_count × bytes/LCR</div>
            <div>{tde
              ? `③ STREAMS_POOL_SIZE = Raw × ${TDE_CAPTURE_BUFFER}  (TDE active — larger buffer for capture latency)`
              : `③ STREAMS_POOL_SIZE = Raw × ${BASE_CAPTURE_BUFFER}`}
            </div>
            <div>④ APPLY MAX_SGA_SIZE (OJetConfig) = STREAMS_POOL × 0.80</div>
            <div>⑤ TransactionBufferSpilloverCount = LCR_count × 1.25</div>
            {txnHours && <div>⑥ TransactionAgeSpilloverLimit = {txnHours}h × 3600s × 1.20</div>}
            {tde && (
              <div style={{ marginTop: 4, color: 'var(--yellow)', fontStyle: 'italic' }}>
                TDE note: LCR bytes are plaintext in memory — TDE only adds capture latency risk, not per-LCR size.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
