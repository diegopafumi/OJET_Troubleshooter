// Optional DogStatsD emitter. Loaded only when STATSD_ENABLED=true.
const HEALTH = { green: 0, yellow: 1, red: 2 };
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const nonNeg = (v) => { const n = num(v); return n !== null && n >= 0 ? n : null; };
const sanitize = (s) => String(s ?? 'unknown').replace(/[^A-Za-z0-9_.\-\/]/g, '_');

export async function createEmitter({ host, port, prefix, log }) {
  const { default: StatsD } = await import('hot-shots');
  const client = new StatsD({
    host, port, prefix, protocol: 'udp',
    errorHandler: (err) => log.warn(`StatsD error: ${err.message}`),
  });

  function emitPipeline(conn, result) {
    const base = [`connection:${sanitize(conn.name || conn.id)}`, `topology:${sanitize(result.topology || 'primary')}`];
    const g = (name, value, tags = []) => { if (value !== null && value !== undefined) client.gauge(name, value, [...base, ...tags]); };

    g('health.overall', HEALTH[result.overallHealth] ?? 0);
    // Oracle-only health: a Striim REST hiccup must not page the DBA.
    const oracleWorst = result.stages.filter(s => s.stage !== 'striim')
      .reduce((w, s) => Math.max(w, HEALTH[s.health] ?? 0), 0);
    g('health.oracle', oracleWorst);
    const alertCount = result.stages.reduce((n, s) => n + (s.alerts?.length || 0), 0);
    g('alerts.count', alertCount);

    for (const s of result.stages) {
      g('stage.health', HEALTH[s.health] ?? 0, [`stage:${sanitize(s.stage)}`]);
      const m = s.metrics || {};
      switch (s.stage) {
        case 'capture':
          for (const r of m.captures || []) {
            const t = [`capture:${sanitize(r.CAPTURE_NAME)}`];
            g('capture.checkpoint_gap_scn', num(r.CHECKPOINT_GAP), t);
            g('capture.applied_diff_scn',   num(r.CAPTURED_APPLY_DIFF), t);
            g('capture.lag_seconds',        nonNeg(r.LAG_SEC), t);
            g('capture.memory_pct',         num(r.MEM_PCT), t);
            g('capture.enabled',            r.STATUS === 'ENABLED' ? 1 : 0, t);
          }
          for (const r of m.logmnr_session || []) {
            g('logminer.memory_pct', num(r.USAGE_PCT ?? r.PCT_USED), [`session:${sanitize(r.SESSION_NAME)}`]);
          }
          break;
        case 'streams-pool':
          for (const r of m.pool || []) {
            const t = [`inst:${sanitize(r.INST_ID)}`];
            g('streams_pool.used_pct', num(r.PCT_USED), t);
            g('streams_pool.free_mb',  num(r.FREE_MB), t);
          }
          g('spill.txn_count', (m.spill_txn || []).length);
          for (const r of m.sysaux || []) g('sysaux.used_pct', num(r.PCT_USED));
          break;
        case 'transactions':
          g('transactions.large_count',        (m.transactions || []).length);
          g('transactions.long_running_count', (m.long_running || []).length);
          break;
        case 'outbound':
        case 'outbound-downstream':
          for (const r of m.outbound_servers || []) {
            const t = [`server:${sanitize(r.SERVER_NAME)}`];
            g('outbound.lag_seconds', nonNeg(r.LAG_SEC), t);
            g('outbound.in_transit',  num(r.IN_TRANSIT), t);
          }
          for (const r of m.apply_reader || []) g('apply_reader.util_pct', num(r.UTIL_PCT), [`apply:${sanitize(r.APPLY_NAME)}`]);
          g('outbound.apply_errors', (m.apply_errors || []).length);
          g('spill.txn_count', (m.spill_txn || []).length, ['source:outbound']);
          break;
        case 'archive-logs':
          g('archive.sequence_gaps', (m.sequence_gaps || []).length);
          break;
        case 'redo-shipping': {
          const holes = m.holes || [];
          g('redo_shipping.holes', holes.length);
          g('redo_shipping.largest_hole', holes.reduce((mx, h) => Math.max(mx, num(h.TOTAL_MISSING_IN_HOLE) || 0), 0));
          break;
        }
        case 'striim': {
          const lag = parseFloat(String(m.mon?.['Last Event Read Age (s)'] ?? '').replace(/[^0-9.]/g, ''));
          g('striim.source_lag_seconds', Number.isFinite(lag) ? lag : null);
          break;
        }
      }
    }
  }

  function emitError(conn) {
    client.gauge('health.overall', 2, [`connection:${sanitize(conn.name || conn.id)}`, 'topology:unknown', 'reason:poll_failed']);
  }

  return { emitPipeline, emitError, close: () => new Promise((r) => client.close(() => r())) };
}
