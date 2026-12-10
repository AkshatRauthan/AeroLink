'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import type { CabinClass, FlightRecord, FlightSearchResponse } from '@/lib/types';

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getLowestFare(flight: FlightRecord, cabin: CabinClass | 'ALL'): string {
  const fares = flight.fare?.cabinFares;
  const currency = flight.fare?.currency || 'INR';
  if (!fares) return 'Check map';
  if (cabin !== 'ALL') {
    const val = fares[cabin];
    return val != null ? `${currency} ${val.toLocaleString()}` : 'N/A';
  }
  const vals = Object.values(fares).filter((v): v is number => typeof v === 'number');
  if (vals.length === 0) return 'Check map';
  return `${currency} ${Math.min(...vals).toLocaleString()}`;
}

function FlightResultsInner() {
  const params = useSearchParams();
  const from = (params.get('from') || 'DXB').toUpperCase();
  const to = (params.get('to') || 'BLR').toUpperCase();
  const date = params.get('date') || '2026-12-23';
  const connections = params.get('connections') !== 'false';

  const [data, setData] = useState<FlightSearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cabinFilter, setCabinFilter] = useState<CabinClass | 'ALL'>('ALL');
  const [directOnly, setDirectOnly] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.flights
      .search({ from, to, date, connections })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load flights');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [from, to, date, connections]);

  const directFlights = useMemo(() => {
    const list = data?.direct ?? [];
    if (cabinFilter === 'ALL') return list;
    return list.filter((f) => f.fare?.cabinFares?.[cabinFilter] != null);
  }, [data, cabinFilter]);

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">
            {from} to {to}
          </h1>
          <p className="page-sub">Departure board for {date}</p>
        </div>
        <Link href="/" className="btn btn--sm">
          Change route
        </Link>
      </div>

      <div className="filter-bar">
        {(['ALL', 'ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST'] as const).map((c) => (
          <button
            key={c}
            type="button"
            className={cabinFilter === c ? 'chip is-selected' : 'chip'}
            onClick={() => setCabinFilter(c)}
          >
            {c === 'ALL' ? 'All cabins' : c.replace('_', ' ')}
          </button>
        ))}
        <button
          type="button"
          className={directOnly ? 'chip is-selected' : 'chip'}
          onClick={() => setDirectOnly((v) => !v)}
        >
          Direct only
        </button>
      </div>

      {loading && (
        <div className="stack-sm">
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      )}

      {error && <div className="notice notice--error">{error}</div>}

      {!loading && !error && directFlights.length === 0 && (data?.connecting?.length ?? 0) === 0 && (
        <div className="panel stack-sm">
          <p>No flights found for {from} to {to} on {date}.</p>
          <Link href="/" className="btn btn--primary btn--sm">
            Search another date
          </Link>
        </div>
      )}

      {!loading && directFlights.length > 0 && (
        <div className="board-wrap">
          <table className="board-table">
            <thead>
              <tr>
                <th>Flight</th>
                <th>Departure</th>
                <th>Arrival</th>
                <th>Duration</th>
                <th>Status</th>
                <th>From fare</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {directFlights.map((flight) => (
                <tr key={flight.id}>
                  <td>
                    <strong>{flight.flightNumber}</strong>
                  </td>
                  <td className="board-figure">{formatTime(flight.scheduledDepartureUtc)}</td>
                  <td className="board-figure">{formatTime(flight.scheduledArrivalUtc)}</td>
                  <td>{flight.durationMinutes} min</td>
                  <td>{flight.status}</td>
                  <td className="board-figure">{getLowestFare(flight, cabinFilter)}</td>
                  <td>
                    <Link href={`/flights/${flight.id}/seats`} className="btn btn--primary btn--sm">
                      Select seat
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !directOnly && (data?.connecting?.length ?? 0) > 0 && (
        <section className="stack-sm">
          <h2>Connecting itineraries</h2>
          <div className="board-wrap">
            <table className="board-table">
              <thead>
                <tr>
                  <th>Legs</th>
                  <th>Total time</th>
                  <th>Layover</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data!.connecting.map((conn, i) => (
                  <tr key={i}>
                    <td>{conn.legs.map((l) => l.flightNumber).join(' -> ')}</td>
                    <td className="board-figure">{conn.totalDurationMinutes} min</td>
                    <td>{conn.layoverMinutes} min</td>
                    <td>
                      <Link
                        href={`/flights/${conn.legs[0].id}/seats`}
                        className="btn btn--primary btn--sm"
                      >
                        Select leg 1 seat
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export default function FlightsPage() {
  return (
    <Suspense fallback={<div className="skeleton" />}>
      <FlightResultsInner />
    </Suspense>
  );
}
