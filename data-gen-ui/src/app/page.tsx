'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  DatabaseZap,
  History,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { datagenApi, type HealthResponse, type TelemetryResponse } from '@/lib/datagen-api';

export default function ConsoleOverviewPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [scenario, setScenario] = useState('normal');
  const [replayFrom, setReplayFrom] = useState(
    new Date(Date.now() - 3600 * 1000).toISOString().slice(0, 16),
  );
  const [replayTo, setReplayTo] = useState(new Date().toISOString().slice(0, 16));
  const [injectFlightId, setInjectFlightId] = useState('');
  const [injectDelayMin, setInjectDelayMin] = useState('30');

  const loadAll = useCallback(async () => {
    try {
      const [h, t] = await Promise.all([datagenApi.health(), datagenApi.telemetry()]);
      setHealth(h);
      setTelemetry(t);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach data-gen');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const id = setInterval(loadAll, 3000);
    return () => clearInterval(id);
  }, [loadAll]);

  async function runAction(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await fn();
      setNotice(`${label} succeeded.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBusy(false);
    }
  }

  const isPaused = Boolean(health?.engine?.paused);
  const isHealthy = Boolean(health?.success && health?.kafka && health?.postgres);
  const counts = telemetry?.counts;
  const maxBucket = Math.max(1, ...(telemetry?.throughputSeries ?? []).map((b) => b.count));
  const totalFlights = Math.max(1, counts?.flights ?? 1);

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <div className="live-eyebrow">
            <Radio size={13} className="pulse-dot-icon" />
            <span>LIVE SYSTEM TELEMETRY · 3S STREAM</span>
          </div>
          <h1 className="page-title">Telemetry &amp; command center</h1>
          <p className="page-sub">
            Real-time Kafka throughput, rival platform load simulation, flexi pricing, and generator controls.
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => runAction('Sync seed JSONs', () => datagenApi.syncSeed())}
          >
            <DatabaseZap size={14} aria-hidden="true" />
            <span>Sync seed JSONs</span>
          </button>
          <button type="button" className="btn" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && <p className="notice notice--error">{error}</p>}
      {notice && <p className="notice notice--success">{notice}</p>}

      {/* 6-card Telemetry KPI Grid */}
      <div className="kpi-grid kpi-grid--6">
        <div className="card kpi-card">
          <span className="meta-label">Engine health</span>
          <div className="kpi-value" style={{ color: isHealthy ? '#10b981' : '#f43f5e' }}>
            {loading ? 'CHECKING' : isHealthy ? 'ONLINE' : 'OFFLINE'}
          </div>
          <span className="muted-sm">
            PG {health?.postgres ? '✓' : '✕'} · Kafka {health?.kafka ? '✓' : '✕'} · FlightSvc{' '}
            {telemetry?.downstream?.flightServiceUp
              ? `✓ (${telemetry.downstream.latencyMs ?? 0}ms)`
              : '✕'}
          </span>
        </div>

        <div className="card kpi-card">
          <span className="meta-label">Total flights</span>
          <div className="kpi-value mono">{(counts?.flights ?? 0).toLocaleString()}</div>
          <span className="muted-sm">{counts?.schedules ?? 0} periodic schedules</span>
        </div>

        <div className="card kpi-card">
          <span className="meta-label">Global load factor</span>
          <div className="kpi-value mono">
            {(telemetry?.loadStats?.avgOccupancyPct ?? 0).toFixed(1)}%
          </div>
          <span className="muted-sm">
            Rival {(counts?.rivalBookings ?? 0).toLocaleString()} · AeroLink {(counts?.aerolinkBookings ?? 0).toLocaleString()}
          </span>
        </div>

        <div className="card kpi-card">
          <span className="meta-label">Emitted events</span>
          <div className="kpi-value mono">{(counts?.emittedEvents ?? 0).toLocaleString()}</div>
          <span className="muted-sm">
            {health?.engine?.eventsPerSecond ?? '--'} ev/s · {health?.engine?.mode ?? 'normal'}
          </span>
        </div>

        <div className="card kpi-card">
          <span className="meta-label">Network &amp; fleet</span>
          <div className="kpi-value mono">{counts?.airports ?? 0} airports</div>
          <span className="muted-sm">
            {counts?.airlines ?? 0} airlines · {counts?.airplanes ?? 0} aircraft
          </span>
        </div>

        <div className="card kpi-card">
          <span className="meta-label">Stream state</span>
          <div className="kpi-value">
            <span className={`pill ${isPaused ? 'pill--warn' : 'pill--ok'}`}>
              {isPaused ? 'PAUSED' : 'RUNNING'}
            </span>
          </div>
          <span className="muted-sm">Seed #{health?.engine?.seed ?? 42}</span>
        </div>
      </div>

      {/* Telemetry Charts Row */}
      <div className="grid-2">
        <div className="card stack-sm">
          <div className="row-between">
            <h2>Event throughput (last 15 min)</h2>
            <span className="muted-sm mono">
              {(telemetry?.throughputSeries ?? []).reduce((a, b) => a + b.count, 0).toLocaleString()} events
            </span>
          </div>
          <div className="bar-chart">
            {(telemetry?.throughputSeries ?? []).length === 0 ? (
              <p className="muted-sm">No events emitted in the last 15 minutes.</p>
            ) : (
              (telemetry?.throughputSeries ?? []).map((b) => (
                <div key={b.minute} className="bar-col" title={`${b.minute}: ${b.count} events`}>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ height: `${Math.max(8, Math.round((b.count / maxBucket) * 100))}%` }}
                    />
                  </div>
                  <span className="bar-label">{b.minute}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card stack-sm">
          <div className="row-between">
            <h2>Flight status distribution</h2>
            <span className="muted-sm mono">{(counts?.flights ?? 0).toLocaleString()} total</span>
          </div>
          <div className="stack-xs">
            {['scheduled', 'boarding', 'departed', 'arrived', 'delayed', 'cancelled'].map((st) => {
              const val = telemetry?.flightsByStatus?.[st] ?? 0;
              const pct = (val / totalFlights) * 100;
              return (
                <div key={st} className="status-bar-row">
                  <span className={`pill pill--${st}`}>{st}</span>
                  <div className="progress-track">
                    <div className={`progress-fill progress-fill--${st}`} style={{ width: `${Math.max(1, pct)}%` }} />
                  </div>
                  <span className="mono muted-sm" style={{ minWidth: 72, textAlign: 'right' }}>
                    {val.toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Controls Row */}
      <div className="grid-2">
        <motion.section className="card stack-sm" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <h2>Stream &amp; scenario controls</h2>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || isPaused}
              onClick={() => runAction('Pause stream', () => datagenApi.pause())}
            >
              <Pause size={14} aria-hidden="true" />
              <span>Pause</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || !isPaused}
              onClick={() => runAction('Resume stream', () => datagenApi.resume())}
            >
              <Play size={14} aria-hidden="true" />
              <span>Resume</span>
            </button>
            <button
              type="button"
              className="btn btn--danger"
              disabled={busy}
              onClick={() => runAction('Reset & reseed', () => datagenApi.reset())}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Reset &amp; reseed</span>
            </button>
          </div>

          <div className="form-row">
            <label className="field">
              <span>Traffic scenario</span>
              <select className="input" value={scenario} onChange={(e) => setScenario(e.target.value)}>
                <option value="normal">normal (steady load)</option>
                <option value="burst">burst (high velocity)</option>
                <option value="chaos">chaos (delays + surges)</option>
                <option value="seed">seed (minimal)</option>
              </select>
            </label>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => runAction(`Apply scenario ${scenario}`, () => datagenApi.setScenario(scenario))}
            >
              Apply scenario
            </button>
          </div>
        </motion.section>

        <motion.section className="card stack-sm" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <h2>Inject delay event</h2>
          <div className="grid-2">
            <label className="field">
              <span>Flight ID (optional)</span>
              <input
                className="input"
                value={injectFlightId}
                onChange={(e) => setInjectFlightId(e.target.value)}
                placeholder="UUID or blank for random"
              />
            </label>
            <label className="field">
              <span>Delay minutes</span>
              <input
                className="input"
                type="number"
                min={5}
                max={360}
                value={injectDelayMin}
                onChange={(e) => setInjectDelayMin(e.target.value)}
              />
            </label>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() =>
                runAction('Inject delay', () =>
                  datagenApi.injectEvent({
                    type: 'flight.delayed',
                    flightId: injectFlightId.trim() || undefined,
                    delayMinutes: Number(injectDelayMin) || 30,
                  }),
                )
              }
            >
              <Zap size={14} aria-hidden="true" />
              <span>Inject delay</span>
            </button>
          </div>
        </motion.section>
      </div>

      {/* Topological Replay */}
      <section className="card stack-sm">
        <h2>Replay events (topological order)</h2>
        <div className="form-row">
          <label className="field">
            <span>From timestamp</span>
            <input
              className="input"
              type="datetime-local"
              value={replayFrom}
              onChange={(e) => setReplayFrom(e.target.value)}
            />
          </label>
          <label className="field">
            <span>To timestamp</span>
            <input
              className="input"
              type="datetime-local"
              value={replayTo}
              onChange={(e) => setReplayTo(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() =>
              runAction('Replay window', () =>
                datagenApi.replay(new Date(replayFrom).toISOString(), new Date(replayTo).toISOString()),
              )
            }
          >
            <History size={14} aria-hidden="true" />
            <span>Replay window</span>
          </button>
        </div>
      </section>

      {/* Live Kafka Event Stream */}
      <section className="card stack-sm">
        <div className="row-between">
          <h2>
            <Activity size={16} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            Live emitted event stream
          </h2>
          <span className="muted-sm">Latest 25 events</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Event type</th>
                <th>Kafka topic</th>
                <th>Partition key</th>
                <th>Published at</th>
              </tr>
            </thead>
            <tbody>
              {(telemetry?.recentEvents ?? []).length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted-sm">No recent events recorded.</td>
                </tr>
              ) : (
                (telemetry?.recentEvents ?? []).map((ev) => (
                  <tr key={ev.eventId}>
                    <td><span className="mono-badge">{ev.eventType}</span></td>
                    <td className="mono muted-sm">{ev.topic}</td>
                    <td className="mono muted-sm">{ev.partitionKey.slice(0, 18)}</td>
                    <td className="mono muted-sm">{new Date(ev.publishedAt).toLocaleTimeString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
