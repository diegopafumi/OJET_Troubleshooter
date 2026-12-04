import React, { useState } from 'react';

const STAGE_LABELS = {
    'archive-logs': 'Archive Logs',
    'capture':      'Capture',
    'streams-pool': 'Streams Pool',
    'transactions': 'Transactions',
    'outbound':     'Outbound',
    'redo-shipping':'Redo Shipping',
    'striim':       'Striim',
};

export default function AlertHistory({ alerts = [] }) {
    const [open, setOpen] = useState(false);

    const redCount    = alerts.filter(a => a.health === 'red').length;
    const yellowCount = alerts.filter(a => a.health === 'yellow').length;

    return (
        <div style={{ margin: '12px 0', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
            {/* Header */}
            <div
                onClick={() => setOpen(v => !v)}
                style={{
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '9px 14px', cursor: 'pointer',
                    background: 'var(--bg-secondary)', userSelect: 'none',
                }}
            >
                <span style={{ fontSize: 13 }}>📋</span>
                <span style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)', flex: 1 }}>
                    Alert History
                    {alerts.length > 0 && (
                        <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                            ({alerts.length} entries)
                        </span>
                    )}
                </span>
                {redCount > 0 && (
                    <span style={{ fontSize: 10, background: 'var(--red-bg, rgba(239,68,68,0.15))',
                                   color: 'var(--red)', padding: '2px 7px', borderRadius: 10, fontWeight: 600 }}>
                        {redCount} 🔴
                    </span>
                )}
                {yellowCount > 0 && (
                    <span style={{ fontSize: 10, background: 'var(--yellow-bg, rgba(245,158,11,0.15))',
                                   color: 'var(--yellow, #f59e0b)', padding: '2px 7px', borderRadius: 10, fontWeight: 600, marginLeft: 4 }}>
                        {yellowCount} 🟡
                    </span>
                )}
                {alerts.length === 0 && (
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>No alerts recorded yet</span>
                )}
                <span style={{ fontSize: 9, color: 'var(--text-muted)',
                               transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>▼</span>
            </div>

            {open && (
                <div style={{ maxHeight: 320, overflowY: 'auto', background: 'var(--bg-primary)' }}>
                    {alerts.length === 0 ? (
                        <div style={{ padding: '20px', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                            No alerts recorded yet. Alerts appear here as monitoring polls run.
                        </div>
                    ) : (
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                            <thead>
                                <tr style={{ background: 'var(--bg-secondary)', position: 'sticky', top: 0 }}>
                                    <th style={{ padding: '5px 10px', textAlign: 'left', fontWeight: 600, color: 'var(--text-muted)', width: 70 }}>Time</th>
                                    <th style={{ padding: '5px 10px', textAlign: 'left', fontWeight: 600, color: 'var(--text-muted)', width: 100 }}>Stage</th>
                                    <th style={{ padding: '5px 10px', textAlign: 'left', fontWeight: 600, color: 'var(--text-muted)' }}>Alert</th>
                                </tr>
                            </thead>
                            <tbody>
                                {alerts.map((a, i) => (
                                    <tr key={i} style={{ borderBottom: '1px solid var(--border)',
                                                         background: a.health === 'red' ? 'rgba(239,68,68,0.05)' : a.health === 'yellow' ? 'rgba(245,158,11,0.04)' : 'transparent' }}>
                                        <td style={{ padding: '5px 10px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{a.time}</td>
                                        <td style={{ padding: '5px 10px', whiteSpace: 'nowrap' }}>
                                            <span style={{
                                                fontSize: 10, padding: '1px 6px', borderRadius: 8, fontWeight: 600,
                                                background: a.health === 'red' ? 'rgba(239,68,68,0.15)' : a.health === 'yellow' ? 'rgba(245,158,11,0.15)' : 'var(--bg-secondary)',
                                                color: a.health === 'red' ? 'var(--red)' : a.health === 'yellow' ? 'var(--yellow, #f59e0b)' : 'var(--text-secondary)',
                                            }}>
                                                {STAGE_LABELS[a.stage] || a.stage}
                                            </span>
                                        </td>
                                        <td style={{ padding: '5px 10px', color: 'var(--text-primary)', lineHeight: 1.4 }}>{a.message}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    {alerts.length > 0 && (
                        <div style={{ padding: '6px 12px', borderTop: '1px solid var(--border)',
                                      fontSize: 10, color: 'var(--text-muted)', textAlign: 'right' }}>
                            Showing last {alerts.length} / 100 alerts
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
