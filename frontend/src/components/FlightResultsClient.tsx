'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowRight, Clock, Minus, Plane, Plus, SlidersHorizontal } from 'lucide-react';
import { api } from '@/lib/api';
import { BookingJourneyBar } from '@/components/BookingJourneyBar';
import type { CabinClass, FlightRecord, FlightSearchResponse } from '@/lib/types';

type TimeSlot = 'ALL' | 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';
type SortBy = 'CHEAPEST' | 'FASTEST' | 'EARLIEST';

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getNumericFare(flight: FlightRecord, cabin: CabinClass | 'ALL'): number {
  const fares = flight.fare?.cabinFares;
  if (!fares) return Number.MAX_SAFE_INTEGER;
  if (cabin !== 'ALL') {
    const val = Number(fares[cabin]);
    return Number.isFinite(val) && val > 0 ? val : Number.MAX_SAFE_INTEGER;
  }
  const vals = Object.values(fares)
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0);
  return vals.length > 0 ? Math.min(...vals) : Number.MAX_SAFE_INTEGER;
}

function formatFare(flight: FlightRecord, cabin: CabinClass | 'ALL', passengers = 1): string {
  const num = getNumericFare(flight, cabin);
  const currency = flight.fare?.currency || 'INR';
  if (num >= Number.MAX_SAFE_INTEGER) return 'Check map';
  return `${currency} ${(num * passengers).toLocaleString()}`;
}

function matchesTimeSlot(iso: string, slot: TimeSlot): boolean {
  if (slot === 'ALL') return true;
  const h = new Date(iso).getHours();
  if (slot === 'NIGHT') return h < 6;
  if (slot === 'MORNING') return h >= 6 && h < 12;
  if (slot === 'AFTERNOON') return h >= 12 && h < 18;
  return h >= 18;
}

export function FlightResultsClient({
  initialFrom,
  initialTo,
  initialDate,
  initialCabin,
  initialPassengers = 1,
  connections,
  initialData,
  initialError,
}: {
  initialFrom: string;
  initialTo: string;
  initialDate: string;
  initialCabin: CabinClass | 'ALL';
  initialPassengers?: number;
  connections: boolean;
  initialData: FlightSearchResponse | null;
  initialError: string;
}) {
  const router = useRouter();
  const [fromInput, setFromInput] = useState(initialFrom);
  const [toInput, setToInput] = useState(initialTo);
  const [dateInput, setDateInput] = useState(initialDate);
  const [passengers, setPassengers] = useState(initialPassengers);

  const [data, setData] = useState<FlightSearchResponse | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);

  const [cabinFilter, setCabinFilter] = useState<CabinClass | 'ALL'>(initialCabin);
  const [directOnly, setDirectOnly] = useState(false);
  const [timeSlot, setTimeSlot] = useState<TimeSlot>('ALL');
  const [sortBy, setSortBy] = useState<SortBy>('EARLIEST');

  useEffect(() => {
    setFromInput(initialFrom);
    setToInput(initialTo);
    setDateInput(initialDate);
    setCabinFilter(initialCabin);
    setData(initialData);
    setError(initialError);
  }, [initialFrom, initialTo, initialDate, initialCabin, initialData, initialError]);

  const directFlights = useMemo(() => {
    const filtered = (data?.direct ?? []).filter((f) => {
      if (cabinFilter !== 'ALL' && f.fare?.cabinFares?.[cabinFilter] == null) return false;
      if (!matchesTimeSlot(f.scheduledDepartureUtc, timeSlot)) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'CHEAPEST') {
        return getNumericFare(a, cabinFilter) - getNumericFare(b, cabinFilter);
      }
      if (sortBy === 'FASTEST') {
        return a.durationMinutes - b.durationMinutes;
      }
      return (
        new Date(a.scheduledDepartureUtc).getTime() - new Date(b.scheduledDepartureUtc).getTime()
      );
    });
  }, [data, cabinFilter, timeSlot, sortBy]);

  async function handleModifySearch(e: React.FormEvent) {
    e.preventDefault();
    const f = fromInput.trim().toUpperCase();
    const t = toInput.trim().toUpperCase();
    if (f.length !== 3 || t.length !== 3 || !dateInput) return;

    setLoading(true);
    setError('');
    router.push(
      `/flights?from=${f}&to=${t}&date=${dateInput}&passengers=${passengers}&connections=${connections}`,
    );
    try {
      const res = await api.flights.search({ from: f, to: t, date: dateInput, connections });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load flights');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack-md">
      <BookingJourneyBar current="flights" backHref="/" />
      <form className="panel form-grid" onSubmit={handleModifySearch}>
        <div className="field">
          <label className="field-label" htmlFor="mod-from">
            From
          </label>
          <input
            id="mod-from"
            className="input"
            maxLength={3}
            value={fromInput}
            onChange={(e) => setFromInput(e.target.value.toUpperCase())}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="mod-to">
            To
          </label>
          <input
            id="mod-to"
            className="input"
            maxLength={3}
            value={toInput}
            onChange={(e) => setToInput(e.target.value.toUpperCase())}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="mod-date">
            Date
          </label>
          <input
            id="mod-date"
            type="date"
            className="input"
            value={dateInput}
            onChange={(e) => setDateInput(e.target.value)}
          />
        </div>
        <div className="field">
          <span className="field-label">Seats / Tickets</span>
          <div className="search-stepper" role="group" aria-label="Number of seats">
            <button
              type="button"
              className="search-stepper-btn"
              disabled={passengers <= 1}
              onClick={() => setPassengers((p) => Math.max(1, p - 1))}
              aria-label="Decrease seats"
            >
              <Minus size={14} />
            </button>
            <input
              type="number"
              min={1}
              max={6}
              inputMode="numeric"
              className="search-stepper-input mono"
              aria-label="Number of seats"
              value={passengers}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === '') {
                  setPassengers(1);
                  return;
                }
                const n = parseInt(raw, 10);
                if (!Number.isNaN(n)) {
                  setPassengers(Math.min(6, Math.max(1, n)));
                }
              }}
            />
            <button
              type="button"
              className="search-stepper-btn"
              disabled={passengers >= 6}
              onClick={() => setPassengers((p) => Math.min(6, p + 1))}
              aria-label="Increase seats"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>
        <button type="submit" className="btn btn--primary" disabled={loading}>
          {loading ? 'Updating...' : 'Update search'}
        </button>
      </form>

      <div className="results-layout">
        <aside className="panel stack-md">
          <div className="row-between">
            <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1.05rem' }}>
              <SlidersHorizontal size={16} aria-hidden="true" />
              <span>Filters</span>
            </h2>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                setCabinFilter('ALL');
                setDirectOnly(false);
                setTimeSlot('ALL');
              }}
            >
              Reset
            </button>
          </div>

          <div className="stack-sm">
            <span className="field-label">Stops</span>
            <button
              type="button"
              className={!directOnly ? 'chip is-selected' : 'chip'}
              onClick={() => setDirectOnly(false)}
            >
              All flights
            </button>
            <button
              type="button"
              className={directOnly ? 'chip is-selected' : 'chip'}
              onClick={() => setDirectOnly(true)}
            >
              Non-stop only
            </button>
          </div>

          <div className="stack-sm">
            <span className="field-label">Departure window</span>
            {(
              [
                ['ALL', 'Any time'],
                ['MORNING', '06:00 – 12:00'],
                ['AFTERNOON', '12:00 – 18:00'],
                ['EVENING', '18:00 – 24:00'],
                ['NIGHT', '00:00 – 06:00'],
              ] as const
            ).map(([slot, label]) => (
              <button
                key={slot}
                type="button"
                className={timeSlot === slot ? 'chip is-selected' : 'chip'}
                onClick={() => setTimeSlot(slot)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="stack-sm">
            <span className="field-label">Cabin class</span>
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
          </div>
        </aside>

        <div className="stack-md">
          <div className="row-between">
            <div>
              <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>{initialFrom}</span>
                <ArrowRight size={20} aria-hidden="true" />
                <span>{initialTo}</span>
              </h1>
              <p className="page-sub">
                {directFlights.length} direct · {data?.connecting?.length ?? 0} connecting on{' '}
                {initialDate}
              </p>
            </div>
            <div className="filter-bar" style={{ marginBottom: 0 }}>
              {(['EARLIEST', 'CHEAPEST', 'FASTEST'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={sortBy === s ? 'chip is-selected' : 'chip'}
                  onClick={() => setSortBy(s)}
                >
                  {s === 'EARLIEST' ? 'Earliest' : s === 'CHEAPEST' ? 'Cheapest' : 'Fastest'}
                </button>
              ))}
            </div>
          </div>

          {loading && (
            <div className="stack-sm">
              <div className="skeleton" />
              <div className="skeleton" />
            </div>
          )}

          {error && <div className="notice notice--error">{error}</div>}

          {!loading &&
            !error &&
            directFlights.length === 0 &&
            (directOnly || (data?.connecting?.length ?? 0) === 0) && (
              <div className="panel stack-sm">
                <p>No matching flights for your filters.</p>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={() => {
                    setCabinFilter('ALL');
                    setDirectOnly(false);
                    setTimeSlot('ALL');
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}

          {!loading &&
            directFlights.map((flight, i) => (
              <motion.article
                key={flight.id}
                className="flight-card"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(i * 0.03, 0.24) }}
              >
                <div className="stack-sm">
                  <div className="row-between">
                    <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Plane size={15} aria-hidden="true" />
                      <span>{flight.flightNumber}</span>
                    </strong>
                    <span className="route-meta">{flight.status}</span>
                  </div>
                  <div className="flight-card-times">
                    <div>
                      <div className="flight-time-big">
                        {formatTime(flight.scheduledDepartureUtc)}
                      </div>
                      <div className="route-meta">{initialFrom}</div>
                    </div>
                    <div className="flight-track">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={12} aria-hidden="true" /> {flight.durationMinutes} min
                      </span>
                      <span className="flight-track-line" />
                      <span>Non-stop</span>
                    </div>
                    <div>
                      <div className="flight-time-big">{formatTime(flight.scheduledArrivalUtc)}</div>
                      <div className="route-meta">{initialTo}</div>
                    </div>
                  </div>
                </div>

                <div className="flight-fare-col">
                  <span className="flight-time-big">
                    {formatFare(flight, cabinFilter, passengers)}
                  </span>
                  {passengers > 1 && (
                    <span className="route-meta">
                      {formatFare(flight, cabinFilter, 1)} / seat · {passengers} tickets
                    </span>
                  )}
                  <Link
                    href={`/flights/${flight.id}/seats?passengers=${passengers}`}
                    className="btn btn--primary btn--sm"
                  >
                    Select {passengers > 1 ? `${passengers} seats` : 'seat'}
                  </Link>
                </div>
              </motion.article>
            ))}

          {!loading && !directOnly && (data?.connecting?.length ?? 0) > 0 && (
            <section className="stack-sm">
              <h2>Connecting itineraries</h2>
              {data!.connecting.map((conn, i) => (
                <article key={i} className="flight-card">
                  <div className="stack-sm">
                    <strong>{conn.legs.map((l) => l.flightNumber).join(' -> ')}</strong>
                    <span className="route-meta">
                      Total {conn.totalDurationMinutes} min · Layover {conn.layoverMinutes} min
                    </span>
                  </div>
                  <div className="flight-fare-col">
                    <Link
                      href={`/flights/${conn.legs[0].id}/seats?passengers=${passengers}`}
                      className="btn btn--primary btn--sm"
                    >
                      Select leg 1 seats
                    </Link>
                  </div>
                </article>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
