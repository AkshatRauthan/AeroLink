'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Filter, Plane, Search, Zap } from 'lucide-react';
import { datagenApi, type FlightRecord } from '@/lib/datagen-api';
import { useAdminMode } from '@/lib/admin-mode';

const PAGE_SIZE = 50;

export default function SchedulesAndFlightsPage() {
  const { isAdmin } = useAdminMode();
  const [schedules, setSchedules] = useState<Array<Record<string, unknown>>>([]);
  const [flights, setFlights] = useState<FlightRecord[]>([]);
  const [totalFlights, setTotalFlights] = useState(0);

  // Multi-facet flight query filters
  const [query, setQuery] = useState('');
  const [originFilter, setOriginFilter] = useState('');
  const [destFilter, setDestFilter] = useState('');
  const [airlineFilter, setAirlineFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(0);

  // Schedule local filter
  const [schedQuery, setSchedQuery] = useState('');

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
        datagenApi.listFlights({
          q: query.trim() || undefined,
          origin: originFilter.trim() || undefined,
          destination: destFilter.trim() || undefined,
          airline: airlineFilter.trim() || undefined,
          status: statusFilter || undefined,
          date: dateFilter || undefined,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
      ]);
      setSchedules(schedRes);
      setFlights(flightRes.items);
      setTotalFlights(flightRes.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schedules and flights');
    } finally {
      setLoading(false);
    }
  }, [query, originFilter, destFilter, airlineFilter, statusFilter, dateFilter, page]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredSchedules = useMemo(() => {
    const q = schedQuery.trim().toLowerCase();
    if (!q) return schedules;
    return schedules.filter((s) =>
      `${s.flightNumber ?? ''} ${s.returnFlightNumber ?? ''} ${s.defaultCurrency ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [schedules, schedQuery]);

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

  async function handleInjectDelay(flightId: string, flightNumber: string) {
    setBusy(true);
    try {
      await datagenApi.injectEvent({ type: 'flight.delayed', flightId, delayMinutes: 30 });
      setNotice(`Injected 30m delay on ${flightNumber}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inject delay');
    } finally {
      setBusy(false);
    }
  }

  function clearFilters() {
    setQuery('');
    setOriginFilter('');
    setDestFilter('');
    setAirlineFilter('');
    setStatusFilter('');
    setDateFilter('');
    setPage(0);
  }

  const totalPages = Math.max(1, Math.ceil(totalFlights / PAGE_SIZE));

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Schedules &amp; flights explorer</h1>
          <p className="page-sub">
            {schedules.length} periodic schedules · {totalFlights.toLocaleString()} matching flights
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || !isAdmin}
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

      {/* Flight Query & Filter Toolbar */}
      <section className="card stack-sm">
        <div className="row-between">
          <h2>
            <Filter size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            Query &amp; filter flights
          </h2>
          <button type="button" className="btn btn--xs" onClick={clearFilters}>
            Reset filters
          </button>
        </div>

        <div className="filter-grid">
          <label className="field">
            <span>Search flight / airline / airport</span>
            <div className="input-with-icon">
              <Search size={14} />
              <input
                className="input"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="e.g. 6E-101, Air India, DEL..."
              />
            </div>
          </label>
          <label className="field">
            <span>Origin IATA</span>
            <input
              className="input"
              value={originFilter}
              maxLength={3}
              onChange={(e) => {
                setOriginFilter(e.target.value.toUpperCase());
                setPage(0);
              }}
              placeholder="DEL"
            />
          </label>
          <label className="field">
            <span>Destination IATA</span>
            <input
              className="input"
              value={destFilter}
              maxLength={3}
              onChange={(e) => {
                setDestFilter(e.target.value.toUpperCase());
                setPage(0);
              }}
              placeholder="BOM, DXB"
            />
          </label>
          <label className="field">
            <span>Airline IATA</span>
            <input
              className="input"
              value={airlineFilter}
              maxLength={3}
              onChange={(e) => {
                setAirlineFilter(e.target.value.toUpperCase());
                setPage(0);
              }}
              placeholder="AI, 6E, EK"
            />
          </label>
          <label className="field">
            <span>Status</span>
            <select
              className="input"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              <option value="scheduled">scheduled</option>
              <option value="boarding">boarding</option>
              <option value="departed">departed</option>
              <option value="arrived">arrived</option>
              <option value="delayed">delayed</option>
              <option value="cancelled">cancelled</option>
            </select>
          </label>
          <label className="field">
            <span>Departure date</span>
            <input
              className="input"
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(0);
              }}
            />
          </label>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Flight</th>
                <th>Route</th>
                <th>Departure (UTC)</th>
                <th>Load factor</th>
                <th>Flexi fare</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {flights.length === 0 ? (
                <tr>
                  <td colSpan={7} className="muted-sm">
                    {loading ? 'Querying flights...' : 'No flights match your filters.'}
                  </td>
                </tr>
              ) : (
                flights.map((f) => {
                  const occPct = f.totalSeats > 0 ? Math.round((f.bookedSeats / f.totalSeats) * 100) : 0;
                  return (
                    <tr key={f.id}>
                      <td>
                        <strong className="mono">{f.flightNumber}</strong>
                        <div className="muted-sm">
                          {f.airlineIata} · {f.tailNumber || f.airlineName}
                        </div>
                      </td>
                      <td>
                        <div className="row-wrap" style={{ gap: 6 }}>
                          <strong className="mono">{f.originIata}</strong>
                          <Plane size={12} />
                          <strong className="mono">{f.destinationIata}</strong>
                        </div>
                        <div className="muted-sm">
                          {f.originName} → {f.destinationName}
                        </div>
                      </td>
                      <td className="mono muted-sm">
                        {new Date(f.scheduledDepartureUtc).toISOString().replace('T', ' ').slice(0, 16)}
                      </td>
                      <td>
                        <div className="mono">
                          {f.bookedSeats}/{f.totalSeats} ({occPct}%)
                        </div>
                        <div className="progress-track" style={{ marginTop: 4, maxWidth: 120 }}>
                          <div className="progress-fill progress-fill--departed" style={{ width: `${occPct}%` }} />
                        </div>
                      </td>
                      <td className="mono">
                        {f.currency} {f.cabinFares?.ECONOMY ?? '—'}
                        <div className="muted-sm">Tier {f.lastFlexiTier}</div>
                      </td>
                      <td>
                        <span className={`pill pill--${f.status}`}>{f.status}</span>
                      </td>
                      <td>
                        <div className="row-wrap" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn--xs"
                            disabled={busy || !isAdmin}
                            onClick={() => handleInjectDelay(f.id, f.flightNumber)}
                            title="Inject 30m delay"
                          >
                            <Zap size={12} />
                            <span>+30m</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn--xs btn--danger"
                            disabled={busy || !isAdmin}
                            title={!isAdmin ? 'Enable Admin Mode to delete flights' : 'Delete flight'}
                            onClick={async () => {
                              if (!isAdmin) return;
                              await datagenApi.deleteFlight(f.id);
                              await load();
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="row-between">
          <span className="muted-sm">
            Page {page + 1} of {totalPages} · Showing {flights.length} of {totalFlights.toLocaleString()} flights
          </span>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn--xs"
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft size={14} />
              <span>Prev</span>
            </button>
            <button
              type="button"
              className="btn btn--xs"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </section>

      {/* Periodic Flight Schedules */}
      <section className="card stack-sm">
        <div className="row-between">
          <h2>Periodic flight schedules ({filteredSchedules.length})</h2>
          <input
            className="input input--sm"
            style={{ maxWidth: 260 }}
            value={schedQuery}
            onChange={(e) => setSchedQuery(e.target.value)}
            placeholder="Filter schedules (AI-303, INR...)"
          />
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Flight #</th>
                <th>Return #</th>
                <th>Period</th>
                <th>Currency</th>
                <th>Active</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredSchedules.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted-sm">
                    {loading ? 'Loading schedules...' : 'No schedules found.'}
                  </td>
                </tr>
              ) : (
                filteredSchedules.slice(0, 100).map((s) => (
                  <tr key={String(s.id)}>
                    <td className="mono"><strong>{String(s.flightNumber ?? '')}</strong></td>
                    <td className="mono muted-sm">{String(s.returnFlightNumber || '—')}</td>
                    <td className="mono">{String(s.periodHours ?? 24)}h</td>
                    <td>{String(s.defaultCurrency ?? 'INR')}</td>
                    <td>
                      <span className={`pill ${s.active ? 'pill--ok' : 'pill--warn'}`}>
                        {s.active ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--xs btn--danger"
                        disabled={busy || !isAdmin}
                        title={!isAdmin ? 'Enable Admin Mode to delete schedules' : 'Delete schedule'}
                        onClick={async () => {
                          if (!isAdmin) return;
                          await datagenApi.deleteSchedule(String(s.id));
                          await load();
                        }}
                      >
                        Delete
                      </button>
                    </td>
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
