import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import ConnectionPanel from './components/ConnectionPanel.jsx';
import ConnectionManager from './components/ConnectionManager.jsx';
import FleetView from './components/FleetView.jsx';
import PipelineDiagram from './components/PipelineDiagram.jsx';
import StageCard from './components/StageCard.jsx';
import AlertFeed from './components/AlertFeed.jsx';
import AlertHistory from './components/AlertHistory.jsx';
import ValidationPanel from './components/ValidationPanel.jsx';
import ReferencePage from './components/ReferencePage.jsx';
import SizingCalculator from './components/SizingCalculator.jsx';
import TrxAnalyzer from './components/TrxAnalyzer.jsx';
import CollectStats from './components/CollectStats.jsx';
import OracleAlerts from './components/OracleAlerts.jsx';

const LS = {
  get: (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

const EMPTY_DB     = { host: '', port: '1521', sid: '', username: '', password: '', cdbMode: false, cdbSid: 'CDB$ROOT', legacyMode: false };
const EMPTY_STRIIM = { striimUrl: '', username: '', password: '', namespace: '', appName: '', sourceName: '', authMode: 'userpass', apiToken: '' };
const EMPTY_CONN   = (id) => ({
  id, name: '',
  primaryDb:    { ...EMPTY_DB },
  downstreamDb: { ...EMPTY_DB },
  striimConfig: { ...EMPTY_STRIIM },
  topology:     'primary',
  pollInterval: 30,
});

function newId() {
  return 'conn-' + Math.random().toString(36).slice(2, 9);
}

const HEALTH_LABEL = { green: '✓ All Systems Normal', yellow: '⚠ Degraded Performance', red: '✗ Critical Issues Detected' };

export default function App() {
  // ── Multi-connection state ────────────────────────────────────────────────────
  const [connections,    setConnections]    = useState(() => LS.get('connections', []));
  const [activeConnId,   setActiveConnId]   = useState(() => LS.get('activeConnId', null));
  const [configReady,    setConfigReady]    = useState(false);
  const [fleetEnabled,   setFleetEnabled]   = useState(false);

  // Fleet polling state
  const [fleetData,      setFleetData]      = useState({});  // { [connId]: {health,...} }
  const [fleetTs,        setFleetTs]        = useState(null);
  const [isFleetLoading, setIsFleetLoading] = useState(false);
  const [fleetPollInterval, setFleetPollInterval] = useState(() => LS.get('fleetPollInterval', 60));

  // Detail-view state (for the active connection)
  const [isPolling,     setIsPolling]    = useState(false);
  const [isLoading,     setIsLoading]    = useState(false);
  const [pipelineData,  setPipelineData] = useState(null);
  const [lastUpdated,   setLastUpdated]  = useState(null);
  const [error,         setError]        = useState(null);
  const [activeStage,   setActiveStage]  = useState(null);
  const [openCards,     setOpenCards]    = useState({});
  const [activeTab,     setActiveTab]    = useState('monitoring');
  const [alertHistory,    setAlertHistory]    = useState([]);
  const [metricHistory,   setMetricHistory]   = useState({});
  const [validationReset,   setValidationReset]   = useState(0);
  const [analyzerReset,     setAnalyzerReset]     = useState(0);
  const [sizingPreset,      setSizingPreset]      = useState(null);
  const [pendingFleetNav,   setPendingFleetNav]   = useState(false);
  const MAX_HISTORY = 20;

  const timerRef      = useRef(null);
  const saveTimerRef  = useRef(null);
  const fleetTimerRef = useRef(null);

  // ── Derived: active connection ────────────────────────────────────────────────
  const activeConn     = connections.find(c => c.id === activeConnId) || connections[0] || null;
  const primaryDb      = activeConn?.primaryDb    || EMPTY_DB;
  const downstreamDb   = activeConn?.downstreamDb || EMPTY_DB;
  const striimConfig   = activeConn?.striimConfig  || EMPTY_STRIIM;
  const topology       = activeConn?.topology      || 'primary';
  const pollInterval   = activeConn?.pollInterval  || 30;

  // Helper: update a single field on the active connection.
  // Supports function updaters (like React setState) so ConnectionPanel can do
  // setPrimaryDb(prev => ({ ...prev, legacyMode })) after Test Connection.
  const updateConnField = useCallback((field, v) => {
    setConnections(prev => prev.map(c => {
      if (c.id !== activeConnId) return c;
      const newVal = typeof v === 'function' ? v(c[field]) : v;
      return { ...c, [field]: newVal };
    }));
  }, [activeConnId]);

  const setConnectionName = (v) => updateConnField('name', v);
  const setPrimaryDb      = (v) => updateConnField('primaryDb', v);
  const setDownstreamDb   = (v) => updateConnField('downstreamDb', v);
  const setStriimConfig   = (v) => updateConnField('striimConfig', v);
  const setTopology       = (v) => updateConnField('topology', v);
  const setPollInterval   = (v) => updateConnField('pollInterval', v);

  // ── Persist connections to localStorage ──────────────────────────────────────
  useEffect(() => { LS.set('connections', connections); }, [connections]);
  useEffect(() => { LS.set('activeConnId', activeConnId); }, [activeConnId]);

  // ── Load config from backend on mount ────────────────────────────────────────
  useEffect(() => {
    axios.get('/api/config').then(res => {
      const { connections: savedConns, activeConnectionId, fleetEnabled: fe } = res.data;
      setFleetEnabled(!!fe);
      if (Array.isArray(savedConns) && savedConns.length > 0) {
        setConnections(savedConns);
        setActiveConnId(activeConnectionId || savedConns[0]?.id || null);
      } else if (!fe) {
        // Non-fleet mode with no saved connections: create a blank connection so the form is ready
        const id = newId();
        setConnections([EMPTY_CONN(id)]);
        setActiveConnId(id);
      }
    }).catch(() => {}).finally(() => setConfigReady(true));
  }, []);

  // ── Save config to backend when connections change ────────────────────────────
  useEffect(() => {
    if (!configReady) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      axios.post('/api/config', { connections, activeConnectionId: activeConnId }).catch(() => {});
    }, 800);
  }, [configReady, connections, activeConnId]);

  // ── Fleet polling ─────────────────────────────────────────────────────────────
  const pollFleet = useCallback(async () => {
    if (isFleetLoading || connections.length === 0) return;
    setIsFleetLoading(true);
    try {
      const r = await axios.post('/api/fleet', { connections });
      const newData = {};
      for (const result of (r.data.results || [])) {
        newData[result.id] = result;
      }
      setFleetData(newData);
      setFleetTs(r.data.timestamp || new Date().toISOString());
    } catch {}
    finally { setIsFleetLoading(false); }
  }, [connections, isFleetLoading]);

  // Persist fleet poll interval
  useEffect(() => { LS.set('fleetPollInterval', fleetPollInterval); }, [fleetPollInterval]);

  // Auto fleet poll when on fleet tab (fleet mode only), respects fleetPollInterval (0 = manual only)
  useEffect(() => {
    if (fleetTimerRef.current) { clearInterval(fleetTimerRef.current); fleetTimerRef.current = null; }
    if (fleetEnabled && activeTab === 'fleet') {
      pollFleet();
      if (fleetPollInterval > 0) {
        fleetTimerRef.current = setInterval(pollFleet, fleetPollInterval * 1000);
      }
    }
    return () => { if (fleetTimerRef.current) clearInterval(fleetTimerRef.current); };
  }, [activeTab, fleetPollInterval, fleetEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Pipeline fetch (detail view) ─────────────────────────────────────────────
  const fetchPipeline = useCallback(async () => {
    if (isLoading || !activeConn) return;
    setIsLoading(true);
    setError(null);
    try {
      const payload = {
        primaryDb,
        downstreamDb: topology === 'downstream' ? downstreamDb : null,
        striimConfig: striimConfig.striimUrl && striimConfig.appName ? striimConfig : null,
        topology
      };
      const r = await axios.post('/api/pipeline/full', payload);
      setPipelineData(r.data);
      setLastUpdated(new Date().toLocaleTimeString());

      const now = new Date();
      const timeStr = now.toLocaleTimeString();
      const newAlerts = [];
      const stageData = r.data?.stages || {};
      for (const [stageKey, stageResult] of Object.entries(stageData)) {
        if (stageResult?.alerts?.length) {
          for (const msg of stageResult.alerts) {
            newAlerts.push({ time: timeStr, stage: stageKey, message: msg, health: stageResult.health });
          }
        }
      }
      if (newAlerts.length > 0) setAlertHistory(prev => [...newAlerts, ...prev].slice(0, 100));

      const stages   = r.data?.stages || {};
      const capture  = stages['capture'];
      const pool     = stages['streams-pool'];
      const outbound = stages['outbound'];

      const capLag = capture?.metrics?.captures?.[0]?.LAG_SEC;
      if (capLag !== undefined) pushMetric('capture_lag', capLag);

      const poolRows = pool?.metrics?.pool || [];
      if (poolRows.length > 0) {
        const worstPct = Math.max(...poolRows.map(r => Number(r.PCT_USED || 0)));
        pushMetric('pool_pct', worstPct);
      }

      const outLag = outbound?.metrics?.outbound_servers?.[0]?.LAG_SEC;
      if (outLag !== undefined) pushMetric('outbound_lag', outLag);
    } catch (err) {
      setError(err.response?.data?.message || err.message);
    } finally {
      setIsLoading(false);
    }
  }, [primaryDb, downstreamDb, striimConfig, topology, isLoading, activeConn]);

  function pushMetric(key, value) {
    if (value === null || value === undefined || isNaN(Number(value))) return;
    setMetricHistory(prev => {
      const arr = prev[key] || [];
      return { ...prev, [key]: [...arr, Number(value)].slice(-MAX_HISTORY) };
    });
  }

  // Auto-poll detail view
  useEffect(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (isPolling && pollInterval > 0) {
      timerRef.current = setInterval(fetchPipeline, pollInterval * 1000);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isPolling, pollInterval, fetchPipeline]);

  // Clear pipeline data when switching active connection
  const prevActiveIdRef = useRef(activeConnId);
  useEffect(() => {
    if (prevActiveIdRef.current !== activeConnId) {
      prevActiveIdRef.current = activeConnId;
      setPipelineData(null);
      setLastUpdated(null);
      setError(null);
      setAlertHistory([]);
      setMetricHistory({});
      setIsPolling(false);
    }
  }, [activeConnId]);

  // Auto-start monitoring when navigating from Fleet → View Details.
  // Runs after the connection-switch effect (which resets isPolling to false),
  // so the net result is: data clears, then immediately starts fetching again.
  useEffect(() => {
    if (!pendingFleetNav || !activeConn) return;
    setPendingFleetNav(false);
    setIsPolling(true);
    fetchPipeline();
  }, [pendingFleetNav, activeConn?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleStartStop() {
    if (isPolling) { setIsPolling(false); }
    else { setIsPolling(true); fetchPipeline(); }
  }

  async function handleDisconnectAll() {
    setIsPolling(false);
    setPipelineData(null);
    setLastUpdated(null);
    setError(null);
    setOpenCards({});
    setActiveStage(null);
    setConnections(prev => prev.map(c => c.id === activeConnId
      ? { ...c, primaryDb: { ...EMPTY_DB }, downstreamDb: { ...EMPTY_DB }, striimConfig: { ...EMPTY_STRIIM } }
      : c
    ));
    setValidationReset(n => n + 1);
    setAnalyzerReset(n => n + 1);
    axios.post('/api/cleanup').catch(() => {});
  }

  function handleNodeClick(stageName) {
    setActiveStage(stageName);
    setOpenCards(prev => ({ ...prev, [stageName]: true }));
    setTimeout(() => {
      const el = document.getElementById(`stage-${stageName}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  }

  function toggleCard(stageName) {
    setOpenCards(prev => ({ ...prev, [stageName]: !prev[stageName] }));
    setActiveStage(stageName);
  }

  // ── Connection management ─────────────────────────────────────────────────────
  function handleAddConnection() {
    const id = newId();
    const conn = EMPTY_CONN(id);
    setConnections(prev => [...prev, conn]);
    setActiveConnId(id);
    // Switch to monitoring tab so user can fill the form
    setActiveTab('monitoring');
  }

  function handleDeleteConnection(id) {
    setConnections(prev => {
      const next = prev.filter(c => c.id !== id);
      return next;
    });
    if (activeConnId === id) {
      const remaining = connections.filter(c => c.id !== id);
      setActiveConnId(remaining[0]?.id || null);
    }
  }

  function handleSelectConnection(id) {
    setActiveConnId(id);
    setActiveTab('monitoring');
  }

  // Fleet → detail navigation: switch connection, go to Monitoring, auto-start polling
  function handleFleetSelect(connId) {
    setPendingFleetNav(true);
    setActiveConnId(connId);
    setActiveTab('monitoring');
  }

  // ── Build stage list for current topology ─────────────────────────────────────
  const stages = pipelineData?.stages || [];
  const overallHealth = pipelineData?.overallHealth || 'gray';
  const hasData = !!pipelineData;

  const allStages = topology === 'downstream'
    ? ['archive-logs', 'redo-shipping', 'capture', 'streams-pool', 'transactions', 'outbound', 'striim']
    : ['archive-logs', 'capture', 'streams-pool', 'transactions', 'outbound', 'striim'];
  const stageMap = {};
  for (const s of stages) stageMap[s.stage] = s;

  return (
    <div className="app-layout">
      {/* ── Sidebar ─────────────────────────────────────────────────────────── */}
      <div className="sidebar" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto' }}>
        {/* Header */}
        <div className="sidebar-section" style={{ padding: '14px 16px 10px' }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
            ⚡ OJET Dashboard
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Pipeline Monitor v{__APP_VERSION__}</div>
        </div>

        {/* Connection list — fleet mode only */}
        {fleetEnabled && (
          <ConnectionManager
            connections={connections}
            activeConnId={activeConnId}
            fleetData={fleetData}
            onSelect={handleSelectConnection}
            onAdd={handleAddConnection}
            onDelete={handleDeleteConnection}
          />
        )}

        {/* Connection form (for the active connection) */}
        {activeConn && (
          <ConnectionPanel
            connectionName={fleetEnabled ? activeConn.name : undefined}
            setConnectionName={fleetEnabled ? setConnectionName : undefined}
            primaryDb={primaryDb}      setPrimaryDb={setPrimaryDb}
            downstreamDb={downstreamDb} setDownstreamDb={setDownstreamDb}
            striimConfig={striimConfig}  setStriimConfig={setStriimConfig}
            topology={topology}          setTopology={setTopology}
            pollInterval={pollInterval}  setPollInterval={setPollInterval}
            isPolling={isPolling}        onStartStop={handleStartStop}
            onDisconnectAll={handleDisconnectAll}
            onResetValidation={() => setValidationReset(n => n + 1)}
          />
        )}

        {!activeConn && (
          <div style={{ padding: '20px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
            Add a connection to get started.
          </div>
        )}
      </div>

      {/* ── Main content ────────────────────────────────────────────────────── */}
      <div className="main-content">
        {/* Header */}
        <div className="dashboard-header">
          <div className="dashboard-title">
            ⚡ OJET Pipeline Dashboard
            {activeTab !== 'fleet' && activeConn && (
              <span className="badge">{activeConn.name || `${primaryDb.host}/${primaryDb.sid}`}</span>
            )}
            {activeTab !== 'fleet' && (
              <span className="badge" style={{ background: 'transparent', border: '1px solid var(--border)' }}>
                {topology === 'downstream' ? 'Primary + Downstream' : 'Primary Only'}
              </span>
            )}
          </div>
          <div className="header-controls">
            {activeTab !== 'fleet' && lastUpdated && (
              <span className="last-updated">Last updated: {lastUpdated}</span>
            )}
            {activeTab !== 'fleet' && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={fetchPipeline}
                disabled={isLoading || !activeConn}
              >
                {isLoading ? <span className="spinner" /> : '↺'} Refresh
              </button>
            )}
            {activeTab !== 'fleet' && isPolling && (
              <span style={{ fontSize: 11, color: 'var(--green)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: 'var(--green)', animation: 'pulse-red 1.5s infinite' }} />
                Live ({pollInterval}s)
              </span>
            )}
          </div>
        </div>

        {/* Health banner */}
        {hasData && activeTab === 'monitoring' && (
          <div className={`health-banner ${overallHealth}`}>
            <span className="health-label">
              {overallHealth === 'green' ? '✓' : overallHealth === 'yellow' ? '⚠' : '✗'}
            </span>
            <span className="health-text">{HEALTH_LABEL[overallHealth]}</span>
            <span className="health-count">
              {stages.filter(s => s.health === 'red').length > 0 && `${stages.filter(s => s.health === 'red').length} critical  `}
              {stages.filter(s => s.health === 'yellow').length > 0 && `${stages.filter(s => s.health === 'yellow').length} warning`}
            </span>
          </div>
        )}

        {/* Error bar */}
        {error && activeTab === 'monitoring' && (
          <div style={{ background: 'var(--red-bg)', border: '1px solid var(--red-border)', color: 'var(--red)', padding: '10px 14px', borderRadius: 8, fontSize: 13 }}>
            ✗ {error}
          </div>
        )}

        {/* ── Tab bar ── */}
        <div className="tab-bar">
          {fleetEnabled && (
            <button className={`tab-btn ${activeTab === 'fleet' ? 'active' : ''}`}
              onClick={() => setActiveTab('fleet')}>
              🌐 Fleet
            </button>
          )}
          <button className={`tab-btn ${activeTab === 'monitoring' ? 'active' : ''}`}
            onClick={() => setActiveTab('monitoring')}>
            📊 Monitoring
          </button>
          <button className={`tab-btn ${activeTab === 'validation' ? 'active' : ''}`}
            onClick={() => setActiveTab('validation')}>
            ✅ Validation
          </button>
          <button className={`tab-btn ${activeTab === 'reference' ? 'active' : ''}`}
            onClick={() => setActiveTab('reference')}>
            📋 Reference
          </button>
          <button className={`tab-btn ${activeTab === 'trx-analyzer' ? 'active' : ''}`}
            onClick={() => setActiveTab('trx-analyzer')}>
            📊 Trx Analyzer
          </button>
          <button className={`tab-btn ${activeTab === 'sizing' ? 'active' : ''}`}
            onClick={() => setActiveTab('sizing')}>
            🧮 Sizing
          </button>
          <button className={`tab-btn ${activeTab === 'collect-stats' ? 'active' : ''}`}
            onClick={() => setActiveTab('collect-stats')}>
            📦 Collect Stats
          </button>
          <button className={`tab-btn ${activeTab === 'oracle-alerts' ? 'active' : ''}`}
            onClick={() => setActiveTab('oracle-alerts')}>
            ⚠ Alert.log
          </button>
        </div>

        {/* ── Fleet tab — fleet mode only ── */}
        {fleetEnabled && activeTab === 'fleet' && (
          <FleetView
            connections={connections}
            fleetData={fleetData}
            fleetTs={fleetTs}
            isFleetLoading={isFleetLoading}
            onSelectConnection={handleFleetSelect}
            onRefresh={pollFleet}
            pollInterval={fleetPollInterval}
            onPollIntervalChange={setFleetPollInterval}
          />
        )}

        {/* ── Monitoring tab ── */}
        {activeTab === 'monitoring' && (
          <>
            <PipelineDiagram
              pipelineData={pipelineData}
              topology={topology}
              activeStage={activeStage}
              onNodeClick={handleNodeClick}
            />

            {!hasData ? (
              <div className="empty-state">
                <div className="empty-icon">📡</div>
                <h3>No data yet</h3>
                <p>Configure your database connections and click <strong>Start Monitoring</strong> to begin.</p>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 16, alignItems: 'flex-start' }}>
                <div className="stage-cards">
                  {allStages.map(name => {
                    const sd = stageMap[name];
                    if (!sd) return null;
                    return (
                      <StageCard
                        key={name}
                        stageData={sd}
                        isOpen={!!openCards[name]}
                        onToggle={() => toggleCard(name)}
                        sparklineData={
                          name === 'capture'      ? { points: metricHistory['capture_lag']  || [], color: 'var(--yellow)' } :
                          name === 'streams-pool' ? { points: metricHistory['pool_pct']     || [], color: (metricHistory['pool_pct']?.slice(-1)[0] || 0) > 85 ? 'var(--red)' : 'var(--blue)' } :
                          name === 'outbound'     ? { points: metricHistory['outbound_lag'] || [], color: 'var(--blue)' } :
                          {}
                        }
                      />
                    );
                  })}
                  <AlertHistory alerts={alertHistory} />
                </div>
                <div style={{ position: 'sticky', top: 0 }}>
                  <AlertFeed pipelineData={pipelineData} />
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Validation tab ── */}
        {activeTab === 'validation' && (
          <ValidationPanel
            key={validationReset}
            primaryDb={primaryDb}
            downstreamDb={downstreamDb}
            striimConfig={striimConfig}
            topology={topology}
            autoRun={!!(primaryDb.host && primaryDb.username)}
          />
        )}

        {/* ── Reference tab ── */}
        {activeTab === 'reference' && <ReferencePage />}

        {/* ── Trx Analyzer — always mounted so results survive tab switches ── */}
        <div style={{ display: activeTab === 'trx-analyzer' ? 'block' : 'none' }}>
          <TrxAnalyzer
            key={analyzerReset}
            primaryDb={primaryDb}
            onApplyToSizing={preset => setSizingPreset(preset)}
            onSwitchToSizing={() => setActiveTab('sizing')}
          />
        </div>

        {/* ── Sizing Calculator — always mounted so inputs survive tab switches ── */}
        <div style={{ display: activeTab === 'sizing' ? 'block' : 'none' }}>
          <SizingCalculator key={analyzerReset} preset={sizingPreset} onPresetApplied={() => setSizingPreset(null)} primaryDb={primaryDb} />
        </div>

        {/* ── Collect Stats tab ── */}
        {activeTab === 'collect-stats' && (
          <CollectStats
            primaryDb={primaryDb}
            downstreamDb={downstreamDb}
            striimConfig={striimConfig}
            topology={topology}
          />
        )}

        {/* ── Oracle Alerts tab ── */}
        {activeTab === 'oracle-alerts' && (
          <OracleAlerts
            primaryDb={primaryDb}
            downstreamDb={downstreamDb}
            topology={topology}
          />
        )}
      </div>
    </div>
  );
}
