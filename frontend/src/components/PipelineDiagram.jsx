import React from 'react';

const STAGE_META = {
  'archive-logs':   { icon: '🗄️',  name: 'Archive Logs',     metricKey: null },
  'redo-shipping':  { icon: '🔃',  name: 'Redo Shipping',    metricKey: null },
  'capture':        { icon: '🔍',  name: 'Capture',           metricKey: 'LAG_SEC' },
  'streams-pool':   { icon: '🏊',  name: 'Streams Pool',      metricKey: 'PCT_USED' },
  'transactions':   { icon: '📦',  name: 'LCR Queue',         metricKey: null },
  'outbound':       { icon: '📤',  name: 'Outbound (APPLY)',   metricKey: 'LAG_SEC' },
  'ds-outbound':    { icon: '📤',  name: 'D/S Outbound',      metricKey: 'LAG_SEC' },
  'striim':         { icon: '⚡',  name: 'Striim OJET',       metricKey: null },
};

function getNodeMetric(stageData) {
  if (!stageData?.metrics) return null;
  const { stage, metrics, summary } = stageData;

  if (stage === 'capture') {
    const r = metrics.captures?.[0];
    if (r?.LAG_SEC != null) return `Lag: ${Math.max(0, r.LAG_SEC)}s`;
  }
  if (stage === 'streams-pool') {
    const pool = metrics.pool || [];
    const maxPct = pool.reduce((m, r) => Math.max(m, Number(r.PCT_USED || 0)), 0);
    if (pool.length > 0) return `Used: ${maxPct}%`;
  }
  if (stage === 'outbound' || stage === 'ds-outbound') {
    const r = metrics.outbound_servers?.[0];
    if (r?.LAG_SEC != null) return `Lag: ${Math.max(0, r.LAG_SEC)}s`;
    if (r?.STATE) return r.STATE;
  }
  if (stage === 'archive-logs') {
    const r = metrics.generation_rate?.[0];
    const count = r?.LOG_COUNT ?? r?.LOGS_LAST_HOUR;
    if (count != null) return `${count} logs/hr`;
  }
  if (stage === 'transactions') {
    const txns = metrics.transactions || [];
    if (txns.length === 0) return 'No large txns';
    return `${txns.length} large txn(s)`;
  }
  if (stage === 'striim') {
    const lag = metrics.mon?.['Last Event Read Age (s)'];
    if (lag != null) return `Lag: ${lag}`;
  }
  return null;
}

function PipelineNode({ stageData, stageName, onClick, isActive }) {
  const meta = STAGE_META[stageName] || { icon: '●', name: stageName };
  const health = stageData?.health || 'gray';
  const metric = stageData ? getNodeMetric(stageData) : null;

  return (
    <div
      className={`pipeline-node ${health} ${isActive ? 'active' : ''}`}
      onClick={() => onClick(stageName)}
      title={stageData?.summary || 'Not yet queried'}
    >
      <div className="health-dot" />
      <div className="node-icon">{meta.icon}</div>
      <div className="node-name">{meta.name}</div>
      {metric && <div className="node-metric">{metric}</div>}
    </div>
  );
}

export default function PipelineDiagram({ pipelineData, topology, activeStage, onNodeClick }) {
  const stageMap = {};
  if (pipelineData?.stages) {
    for (const s of pipelineData.stages) stageMap[s.stage] = s;
  }

  // In downstream-capture mode the Primary DB only produces archive logs; all compute
  // (Capture, Streams Pool, Transactions, Outbound) runs on the Downstream DB.
  const primarySectionStages = topology === 'downstream'
    ? ['archive-logs']
    : ['archive-logs', 'capture', 'streams-pool', 'transactions', 'outbound'];
  const downstreamSectionStages = topology === 'downstream'
    ? ['redo-shipping', 'capture', 'streams-pool', 'transactions', 'outbound']
    : [];
  const allStages = [...primarySectionStages, ...downstreamSectionStages, 'striim'];

  return (
    <div className="pipeline-wrapper">
      <div className="pipeline-label">OJET Data Flow Pipeline</div>

      <div className="pipeline-scroll">
      {/* DB labels row — NODE_W and ARROW_W must match the CSS values for .pipeline-node and .pipeline-arrow */}
      {(() => {
        const NODE_W  = 140;
        const ARROW_W = 28;
        const sectionW = (n) => n * NODE_W + (n - 1) * ARROW_W;
        const labelStyle = { width: '100%', fontSize: 10, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', paddingBottom: 4, borderBottom: '1px solid var(--border)' };
        return (
          <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: 8, minWidth: 'max-content' }}>
            <div style={{ width: sectionW(primarySectionStages.length) }}>
              <div style={labelStyle}>Oracle Primary DB</div>
            </div>
            {topology === 'downstream' && downstreamSectionStages.length > 0 && (
              <>
                <div style={{ width: ARROW_W }} />
                <div style={{ width: sectionW(downstreamSectionStages.length) }}>
                  <div style={labelStyle}>Oracle Downstream DB</div>
                </div>
              </>
            )}
            <div style={{ width: ARROW_W }} />
            <div style={{ width: NODE_W }}>
              <div style={labelStyle}>Striim</div>
            </div>
          </div>
        );
      })()}

      <div className="pipeline-flow">
        {allStages.map((name, i) => (
          <React.Fragment key={name}>
            <PipelineNode
              stageName={name}
              stageData={stageMap[name]}
              onClick={onNodeClick}
              isActive={activeStage === name}
            />
            {i < allStages.length - 1 && (
              <div className="pipeline-arrow">→</div>
            )}
          </React.Fragment>
        ))}
      </div>
      </div>
    </div>
  );
}
