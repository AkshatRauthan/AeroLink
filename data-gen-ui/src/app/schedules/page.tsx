'use client';

import { useCallback, useEffect, useState } from 'react';
import { datagenApi } from '@/lib/datagen-api';

export default function SchedulesAndFlightsPage() {
  const [schedules, setSchedules] = useState<Array<Record<string, unknown>>>([]);
  const [flights, setFlights] = useState<Array<Record<string, unknown>>>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [schedRes, flightRes] = await Promise.all([
        datagenApi.listSchedules(),
        datagenApi.listFlights(50, statusFilter || undefined),
      ]);
      setSchedules(Array.isArray(schedRes) ? schedRes : []);
      setFlights(Array.isArray(flightRes) ? flightRes : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schedules and flights');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleMaterialize() {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await datagenApi.materializeSchedules();
      setNotice('Schedules materialized into upcoming flights.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Materialization failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Schedules & flights</h1>
          <p className="page-sub">
            {schedules.length} periodic schedules · {flights.length} flights shown
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={handleMaterialize}
          >
            Materialize schedules
          </button>
          <button type="button" className="btn" disabled={loading} onClick={load}>
            Refresh
          </button>
        </div>
      </div>

      {error && <p className="notice notice--error">{error}</p>}
      {notice && <p className="notice notice--success">{notice}</p>}

      <section className="stack-sm">
        <h2>Periodic flight schedules</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Flight #</th>
                <th>Currency</th>
                <th>Return</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {schedules.length === 0 ? (
                <tr>
                  <td colSpan={5}>{loading ? 'Loading...' : 'No schedules found.'}</td>
                </tr>
              ) : (
                schedules.slice(0, 25).map((s, idx) => (
                  <tr key={String(s.id ?? idx)}>
                    <td>{String(s.id ?? '').slice(0, 8)}</td>
                    <td>{String(s.flight_number ?? s.flightNumber ?? '--')}</td>
                    <td>{String(s.default_currency ?? s.defaultCurrency ?? 'INR')}</td>
                    <td>{String(s.return_trip ?? s.returnTrip ?? false)}</td>
                    <td>{String(s.is_active ?? s.isActive ?? true)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="stack-sm">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <h2>Generated flights</h2>
          <select
            aria-label="Filter flights by status"
            className="select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="scheduled">scheduled</option>
            <option value="delayed">delayed</option>
            <option value="cancelled">cancelled</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Flight #</th>
                <th>Status</th>
                <th>Departure (UTC)</th>
                <th>Arrival (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {flights.length === 0 ? (
                <tr>
                  <td colSpan={5}>{loading ? 'Loading...' : 'No flights found.'}</td>
                </tr>
              ) : (
                flights.map((f, idx) => (
                  <tr key={String(f.id ?? idx)}>
                    <td>{String(f.id ?? '').slice(0, 8)}</td>
                    <td>{String(f.flight_number ?? f.flightNumber ?? '--')}</td>
                    <td>{String(f.status ?? '--')}</td>
                    <td>{String(f.scheduled_departure_utc ?? f.scheduledDepartureUtc ?? '--')}</td>
                    <td>{String(f.scheduled_arrival_utc ?? f.scheduledArrivalUtc ?? '--')}</td>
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
