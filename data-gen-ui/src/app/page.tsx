'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { History, Pause, Play, RefreshCw, RotateCcw, Zap } from 'lucide-react';
import { datagenApi, type HealthResponse } from '@/lib/datagen-api';

export default function ConsoleOverviewPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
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

  const loadHealth = useCallback(async () => {
    try {
      const res = await datagenApi.health();
      setHealth(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach data-gen');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
    const id = setInterval(loadHealth, 5000);
    return () => clearInterval(id);
  }, [loadHealth]);

  async function runAction(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await fn();
      setNotice(`${label} succeeded.`);
      await loadHealth();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBusy(false);
    }
  }

  const isPaused = Boolean(health?.engine?.paused);
  const isHealthy = Boolean(health?.success && health?.kafka && health?.postgres);

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Generator overview</h1>
          <p className="page-sub">Live Kafka event stream telemetry, scenario controls, and replay.</p>
        </div>
        <button type="button" className="btn" onClick={() => loadHealth()} disabled={busy}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Refresh status</span>
        </button>
      </div>

      {error && <p className="notice notice--error">{error}</p>}
      {notice && <p className="notice notice--success">{notice}</p>}

      <motion.div
        className="metric-grid"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
      >
        <div className="metric-card">
          <span className="metric-label">Service health</span>
          <span className="metric-val">
            {loading ? '...' : isHealthy ? 'HEALTHY' : health?.success ? 'DEGRADED' : 'OFFLINE'}
          </span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Stream state</span>
          {loading ? (
            <span className="metric-val">...</span>
          ) : (
            <span className={isPaused ? 'status-pill status-pill--paused' : 'status-pill status-pill--live'}>
              {isPaused ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              <span>{isPaused ? 'PAUSED' : 'RUNNING'}</span>
            </span>
          )}
        </div>
        <div className="metric-card">
          <span className="metric-label">Active scenario</span>
          <span className="metric-val">{String(health?.engine?.mode ?? 'normal')}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Events / sec</span>
          <span className="metric-val">{String(health?.engine?.eventsPerSecond ?? '--')}</span>
        </div>
      </motion.div>

      <div className="ops-grid">
        <section className="panel stack-md">
          <h2>Stream &amp; scenario controls</h2>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => runAction('Pause generator', () => datagenApi.pause())}
            >
              <Pause size={15} aria-hidden="true" />
              <span>Pause</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => runAction('Resume generator', () => datagenApi.resume())}
            >
              <Play size={15} aria-hidden="true" />
              <span>Resume</span>
            </button>
            <button
              type="button"
              className="btn btn--danger"
              disabled={busy}
              onClick={() => runAction('Reset generator', () => datagenApi.reset())}
            >
              <RotateCcw size={15} aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction(`Set scenario (${scenario})`, () => datagenApi.setScenario(scenario));
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="scenario-select">
                Traffic scenario
              </label>
              <select
                id="scenario-select"
                className="select"
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
              >
                <option value="normal">normal</option>
                <option value="peak">peak</option>
                <option value="disruption">disruption</option>
                <option value="storm">storm</option>
              </select>
            </div>
            <button type="submit" className="btn" disabled={busy}>
              Apply scenario
            </button>
          </form>
        </section>

        <section className="panel stack-md">
          <h2>Inject delay event</h2>
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              runAction('Inject delay', () =>
                datagenApi.injectEvent({
                  type: 'delay',
                  flightId: injectFlightId.trim() || undefined,
                  delayMinutes: Number(injectDelayMin) || 30,
                }),
              );
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="inject-flight">
                Flight ID (optional)
              </label>
              <input
                id="inject-flight"
                className="input"
                placeholder="UUID or blank for random"
                value={injectFlightId}
                onChange={(e) => setInjectFlightId(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="inject-min">
                Delay minutes
              </label>
              <input
                id="inject-min"
                type="number"
                className="input"
                value={injectDelayMin}
                onChange={(e) => setInjectDelayMin(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              <Zap size={15} aria-hidden="true" />
              <span>Inject delay</span>
            </button>
          </form>
        </section>
      </div>

      <section className="panel stack-md">
        <h2>Replay events (topological order)</h2>
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            runAction('Replay events', () =>
              datagenApi.replay(
                new Date(replayFrom).toISOString(),
                new Date(replayTo).toISOString(),
              ),
            );
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor="replay-from">
              From timestamp
            </label>
            <input
              id="replay-from"
              type="datetime-local"
              className="input"
              value={replayFrom}
              onChange={(e) => setReplayFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="replay-to">
              To timestamp
            </label>
            <input
              id="replay-to"
              type="datetime-local"
              className="input"
              value={replayTo}
              onChange={(e) => setReplayTo(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            <History size={15} aria-hidden="true" />
            <span>Replay window</span>
          </button>
        </form>
      </section>
    </div>
  );
}
