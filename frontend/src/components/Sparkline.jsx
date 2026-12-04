import React from 'react';

/**
 * Tiny SVG sparkline.
 * points: array of numbers (last N poll values)
 * color: stroke color string
 * width/height: SVG dimensions
 */
export default function Sparkline({ points = [], color = 'var(--blue)', width = 80, height = 28, label = '' }) {
    if (!points || points.length < 2) {
        return (
            <div style={{ width, height, display: 'flex', alignItems: 'center',
                          justifyContent: 'center', fontSize: 9, color: 'var(--text-muted)' }}>
                {points.length < 2 ? 'collecting…' : ''}
            </div>
        );
    }

    const min = Math.min(...points);
    const max = Math.max(...points);
    const range = max - min || 1;
    const pad = 3;
    const W = width  - pad * 2;
    const H = height - pad * 2;

    const coords = points.map((v, i) => {
        const x = pad + (i / (points.length - 1)) * W;
        const y = pad + (1 - (v - min) / range) * H;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const lastVal = points[points.length - 1];
    const firstVal = points[0];
    const trend = lastVal > firstVal ? '▲' : lastVal < firstVal ? '▼' : '—';
    const trendColor = lastVal > firstVal ? 'var(--red)' : lastVal < firstVal ? 'var(--green, #22c55e)' : 'var(--text-muted)';

    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <svg width={width} height={height} style={{ overflow: 'visible' }}>
                <polyline
                    points={coords.join(' ')}
                    fill="none"
                    stroke={color}
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity="0.8"
                />
                {/* Last point dot */}
                {(() => {
                    const last = coords[coords.length - 1].split(',');
                    return <circle cx={last[0]} cy={last[1]} r="2.5" fill={color} />;
                })()}
            </svg>
            <div style={{ fontSize: 9, color: trendColor, fontWeight: 700 }}>{trend}</div>
        </div>
    );
}
