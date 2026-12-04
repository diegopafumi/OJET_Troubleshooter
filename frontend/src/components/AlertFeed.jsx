import React from 'react';

const STAGE_SHORT = {
  'archive-logs': 'ARCH',
  'capture':      'CAPT',
  'streams-pool': 'POOL',
  'transactions': 'LCR',
  'outbound':     'OUTBD',
  'ds-outbound':  'DS-OB',
  'striim':       'STRIIM',
};

export default function AlertFeed({ pipelineData }) {
  const alerts = [];

  if (pipelineData?.stages) {
    for (const stage of pipelineData.stages) {
      if (stage.health === 'green') continue;
      for (const msg of (stage.alerts || [])) {
        alerts.push({ stage: stage.stage, health: stage.health, msg });
      }
    }
  }

  return (
    <div className="alert-feed">
      <div className="alert-feed-header">
        <div className="alert-feed-title">
          Active Alerts {alerts.length > 0 && `(${alerts.length})`}
        </div>
        {alerts.length === 0 && pipelineData && (
          <span style={{ fontSize: 11, color: 'var(--green)' }}>✓ All clear</span>
        )}
      </div>
      <div className="alert-feed-body">
        {alerts.length === 0 ? (
          <div className="alert-feed-empty">
            {pipelineData
              ? '✓ No active alerts — pipeline is healthy'
              : 'Start monitoring to see alerts'}
          </div>
        ) : (
          alerts.map((a, i) => (
            <div key={i} className="alert-feed-item">
              <span className={`alert-stage-tag ${a.health}`}>
                {STAGE_SHORT[a.stage] || a.stage}
              </span>
              <span className="alert-msg">{a.msg}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
