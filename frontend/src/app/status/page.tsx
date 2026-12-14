'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, Plane, Radio, Search } from 'lucide-react';
import { api } from '@/lib/api';
import type { FlightRecord } from '@/lib/types';

function statusBadgeClass(status: string): string {
  const s = status.toUpperCase();
  if (s === 'DEPARTED' || s === 'ARRIVED') return 'tag tag--ok';
  if (s === 'DELAYED' || s === 'CANCELLED') return 'tag tag--danger';
  return 'tag tag--info';
}

export default function FlightStatusPage() {
  const [from, setFrom] = useState('DEL');
  const [to, setTo] = useState('BOM');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [flightIdInput, setFlightIdInput] = useState('');

  const [flights, setFlights] = useState<FlightRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');

  async function handleRouteSearch(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      const res = await api.flights.search({
        from: from.trim().toUpperCase(),
        to: to.trim().toUpperCase(),
        date,
      });
      setFlights(res.direct || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch flight status');
      setFlights([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleLookupById(e: React.FormEvent) {
    e.preventDefault();
    const id = flightIdInput.trim();
    if (!id) return;
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      const flight = await api.flights.details(id);
      setFlights([flight]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Flight ID not found');
      setFlights([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <Radio size={12} /> LIVE OPERATIONS · REAL-TIME STATUS
          </span>
          <h1 className="page-title">Flight status &amp; schedule tracker</h1>
          <p className="page-sub">
            Check live departure windows, delays, and gate readiness across any AeroLink route or Flight ID.
          </p>
        </div>
      </div>

      <div className="status-search-grid">
        <form className="panel stack-md" onSubmit={handleRouteSearch}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Check by route &amp; date</h2>
          <div className="row-wrap">
            <div className="field" style={{ flex: 1, minWidth: 100 }}>
              <label htmlFor="st-from">From (IATA)</label>
              <input
                id="st-from"
                value={from}
                maxLength={3}
                onChange={(e) => setFrom(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 100 }}>
              <label htmlFor="st-to">To (IATA)</label>
              <input
                id="st-to"
                value={to}
                maxLength={3}
                onChange={(e) => setTo(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div className="field" style={{ flex: 1.3, minWidth: 150 }}>
              <label htmlFor="st-date">Date</label>
              <input
                id="st-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
          </div>
          <button type="submit" className="btn btn--primary" disabled={loading}>
            <Search size={15} />
            <span>{loading ? 'Checking...' : 'Check route status'}</span>
          </button>
        </form>

        <form className="panel stack-md" onSubmit={handleLookupById}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Track specific Flight ID</h2>
          <div className="field">
            <label htmlFor="st-fid">Flight UUID</label>
            <input
              id="st-fid"
              placeholder="e.g. 8c2f3a1b-..."
              value={flightIdInput}
              onChange={(e) => setFlightIdInput(e.target.value)}
            />
          </div>
          <button type="submit" className="btn" disabled={loading || !flightIdInput.trim()}>
            <Plane size={15} />
            <span>Lookup Flight</span>
          </button>
        </form>
      </div>

      {error && <p className="notice notice--error">{error}</p>}
      {loading && <div className="skeleton" />}

      {!loading && searched && flights.length === 0 && !error && (
        <div className="panel">
          <p className="muted-sm" style={{ margin: 0 }}>
            No flights found for that query. Try another date or IATA pair (e.g., DEL → BOM, BLR → DEL).
          </p>
        </div>
      )}

      {!loading && flights.length > 0 && (
        <div className="stack-sm">
          {flights.map((f) => {
            const dep = new Date(f.scheduledDepartureUtc);
            const arr = new Date(f.scheduledArrivalUtc);
            return (
              <div key={f.id} className="panel row-between" style={{ flexWrap: 'wrap', gap: 16 }}>
                <div className="stack-xs">
                  <div className="row-wrap" style={{ gap: 10 }}>
                    <strong className="mono" style={{ fontSize: '1.05rem' }}>
                      {f.flightNumber}
                    </strong>
                    <span className={statusBadgeClass(f.status)}>{f.status}</span>
                  </div>
                  <div className="row-wrap muted-sm" style={{ gap: 8 }}>
                    <Clock size={14} />
                    <span>
                      Departs {dep.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <ArrowRight size={13} />
                    <span>
                      Arrives {arr.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span>· {f.durationMinutes} min</span>
                  </div>
                </div>

                <div className="row-wrap" style={{ gap: 10 }}>
                  {f.fare?.cabinFares?.ECONOMY != null && (
                    <span className="mono" style={{ fontWeight: 700 }}>
                      From {f.fare.currency} {Number(f.fare.cabinFares.ECONOMY).toLocaleString()}
                    </span>
                  )}
                  <Link href={`/flights/${f.id}/seats`} className="btn btn--primary btn--sm">
                    Select seat
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
