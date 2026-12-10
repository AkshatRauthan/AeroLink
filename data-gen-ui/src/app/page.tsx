'use client';

import { useCallback, useEffect, useState } from 'react';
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

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Generator overview</h1>
          <p className="page-sub">Live Kafka event stream, scenario controls, and replay.</p>
        </div>
        <button type="button" className="btn" onClick={() => loadHealth()} disabled={busy}>
          Refresh status
        </button>
      </div>

      {error && <p className="notice notice--error">{error}</p>}
      {notice && <p className="notice notice--success">{notice}</p>}

      <div className="metric-grid">
        <div className="metric-card">
          <span className="metric-label">Service health</span>
          <span className="metric-val">{loading ? '...' : health?.status || 'OFFLINE'}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Stream state</span>
          <span className="metric-val">
            {loading ? '...' : health?.paused ? 'PAUSED' : 'RUNNING'}
          </span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Active scenario</span>
          <span className="metric-val">{String(health?.scenario ?? 'default')}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Events / sec</span>
          <span className="metric-val">{String(health?.eventsPerSecond ?? '--')}</span>
        </div>
      </div>

      <section className="panel stack-md">
        <h2>Stream & scenario controls</h2>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => runAction('Pause generator', () => datagenApi.pause())}
          >
            Pause generator
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => runAction('Resume generator', () => datagenApi.resume())}
          >
            Resume generator
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={() => runAction('Reset generator', () => datagenApi.reset())}
          >
            Reset state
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
              From (UTC/local)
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
              To (UTC/local)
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
            Replay window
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
              placeholder="UUID or leave blank for random"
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
          <button type="submit" className="btn" disabled={busy}>
            Inject delay
          </button>
        </form>
      </section>
    </div>
  );
}
