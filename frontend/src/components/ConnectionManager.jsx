import React, { useState } from 'react';

const DOT_COLORS = {
  green:  'var(--green)',
  yellow: 'var(--yellow)',
  red:    'var(--red)',
  gray:   'var(--text-muted)',
};

function ConfirmModal({ connName, onConfirm, onCancel }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center'
    }}
      onClick={onCancel}
    >
      <div style={{
        background: 'var(--bg-card)', border: '1px solid var(--border)',
        borderRadius: 10, padding: '24px 28px', maxWidth: 360, width: '90%',
        boxShadow: '0 8px 32px rgba(0,0,0,0.4)'
      }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
          Remove Connection?
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 20, lineHeight: 1.5 }}>
          Are you sure you want to remove{' '}
          <strong style={{ color: 'var(--text-primary)' }}>{connName || 'this connection'}</strong>?
          This cannot be undone.
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button
            className="btn btn-ghost btn-sm"
            style={{ padding: '6px 18px' }}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            className="btn btn-sm"
            style={{
              padding: '6px 18px', background: 'var(--red)', color: '#fff',
              border: '1px solid var(--red-border)', borderRadius: 6, fontWeight: 700, cursor: 'pointer'
            }}
            onClick={onConfirm}
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ConnectionManager({ connections, activeConnId, fleetData, onSelect, onAdd, onDelete }) {
  const [pendingDelete, setPendingDelete] = useState(null); // { id, name }

  return (
    <div className="sidebar-section">
      {pendingDelete && (
        <ConfirmModal
          connName={pendingDelete.name}
          onConfirm={() => { onDelete(pendingDelete.id); setPendingDelete(null); }}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div className="sidebar-section-title" style={{ marginBottom: 0 }}>Connections</div>
        <button
          className="btn btn-ghost btn-sm"
          style={{ fontSize: 10, padding: '2px 8px' }}
          onClick={onAdd}
          title="Add a new connection"
        >
          + Add
        </button>
      </div>

      {connections.length === 0 && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '8px 4px', textAlign: 'center' }}>
          No connections yet — click <strong>+ Add</strong> to start.
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {connections.map(conn => {
          const h = fleetData?.[conn.id]?.health || 'gray';
          const isActive = conn.id === activeConnId;
          const host = conn.primaryDb?.host || '';
          const sid  = conn.primaryDb?.cdbMode
            ? (conn.primaryDb?.cdbSid || 'CDB$ROOT')
            : (conn.primaryDb?.sid || '');
          return (
            <div
              key={conn.id}
              onClick={() => onSelect(conn.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '7px 10px', borderRadius: 7, cursor: 'pointer',
                background: isActive ? 'rgba(59,130,246,0.12)' : 'var(--bg-card)',
                border: `1px solid ${isActive ? 'rgba(59,130,246,0.35)' : 'var(--border)'}`,
                transition: 'background 0.12s, border-color 0.12s',
              }}
            >
              {/* Health dot */}
              <span style={{
                display: 'inline-block', width: 8, height: 8, borderRadius: '50%',
                background: DOT_COLORS[h] || DOT_COLORS.gray, flexShrink: 0
              }} />

              {/* Connection info */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontSize: 12, fontWeight: 600,
                  color: isActive ? 'var(--blue)' : 'var(--text-primary)',
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                }}>
                  {conn.name || 'Unnamed'}
                </div>
                {host && (
                  <div style={{
                    fontSize: 10, color: 'var(--text-muted)', fontFamily: 'monospace',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                  }}>
                    {host}{sid ? `/${sid}` : ''}
                  </div>
                )}
              </div>

              {/* Delete button */}
              <button
                className="btn btn-ghost btn-sm"
                style={{ padding: '0 4px', fontSize: 12, color: 'var(--red)',
                         borderColor: 'transparent', flexShrink: 0 }}
                onClick={e => { e.stopPropagation(); setPendingDelete({ id: conn.id, name: conn.name }); }}
                title="Remove this connection"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
