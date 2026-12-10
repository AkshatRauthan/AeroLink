'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import type { Airport, CabinClass } from '@/lib/types';

function AirportInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  initialAirports,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (iata: string) => void;
  placeholder: string;
  initialAirports: Airport[];
}) {
  const [query, setQuery] = useState(value);
  const [results, setResults] = useState<Airport[]>(initialAirports);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const list = await api.flights.airports(query.trim() || undefined, 8);
        if (active) setResults(list);
      } catch {
        if (active) setResults(initialAirports);
      }
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, open, initialAirports]);

  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        value={query}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
        onChange={(e) => {
          const next = e.target.value.toUpperCase();
          setQuery(next);
          if (next.length === 3) onChange(next);
          setOpen(true);
        }}
      />
      {open && results.length > 0 && (
        <div className="autocomplete-list" role="listbox">
          {results.slice(0, 8).map((ap) => (
            <button
              key={ap.id}
              type="button"
              className="autocomplete-item"
              onMouseDown={() => {
                setQuery(ap.iataCode);
                onChange(ap.iataCode);
                setOpen(false);
              }}
            >
              <strong>{ap.iataCode}</strong> — {ap.cityName} ({ap.name})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const POPULAR_ROUTES = [
  { from: 'DXB', to: 'BLR', label: 'Dubai to Bengaluru', date: '2026-12-23', tag: 'Direct daily' },
  { from: 'DEL', to: 'BOM', label: 'Delhi to Mumbai', date: '2026-12-23', tag: 'High frequency' },
  { from: 'SIN', to: 'DEL', label: 'Singapore to Delhi', date: '2026-12-23', tag: 'Widebody cabins' },
  { from: 'LHR', to: 'DXB', label: 'London to Dubai', date: '2026-12-23', tag: 'Long haul' },
];

export function LandingSearchClient({ initialAirports }: { initialAirports: Airport[] }) {
  const router = useRouter();
  const [from, setFrom] = useState('DXB');
  const [to, setTo] = useState('BLR');
  const [date, setDate] = useState('2026-12-23');
  const [cabin, setCabin] = useState<'ALL' | CabinClass>('ALL');
  const [connections, setConnections] = useState(true);
  const [error, setError] = useState('');

  function handleSwap() {
    setFrom(to);
    setTo(from);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const f = from.trim().toUpperCase();
    const t = to.trim().toUpperCase();
    if (f.length !== 3 || t.length !== 3) {
      setError('Enter 3-letter IATA codes for origin and destination.');
      return;
    }
    if (!date) {
      setError('Select a departure date.');
      return;
    }
    setError('');
    const qs = new URLSearchParams({
      from: f,
      to: t,
      date,
      connections: String(connections),
    });
    if (cabin !== 'ALL') qs.set('cabin', cabin);
    router.push(`/flights?${qs.toString()}`);
  }

  return (
    <div className="stack-md">
      <section className="hero-band">
        <div className="hero-top">
          <div>
            <h1 className="hero-headline">Book your exact seat before takeoff.</h1>
            <p className="hero-lede">
              Compare live flight schedules, filter aircraft cabins by extra legroom or exit row,
              and lock your seat on a real-time fuselage map.
            </p>
          </div>

          <div className="hero-preview-card" aria-hidden="true">
            <div className="hero-preview-route">
              <span>{from || 'DXB'}</span>
              <span className="hero-preview-track" />
              <span>{to || 'BLR'}</span>
            </div>
            <div style={{ fontSize: '0.84rem', color: 'rgba(248,250,252,0.85)' }}>
              Live cabin seat maps · 10-minute atomic seat holds
            </div>
            <div className="hero-preview-pills">
              <span className="hero-pill">Extra legroom</span>
              <span className="hero-pill">Exit row</span>
              <span className="hero-pill">Window &amp; aisle</span>
            </div>
          </div>
        </div>

        <form className="search-dock stack-md" onSubmit={handleSubmit}>
          <div className="search-dock-grid">
            <AirportInput
              id="hero-from"
              label="From (IATA or city)"
              value={from}
              onChange={setFrom}
              placeholder="DXB"
              initialAirports={initialAirports}
            />
            <button
              type="button"
              className="swap-btn"
              aria-label="Swap origin and destination"
              onClick={handleSwap}
            >
              ⇄
            </button>
            <AirportInput
              id="hero-to"
              label="To (IATA or city)"
              value={to}
              onChange={setTo}
              placeholder="BLR"
              initialAirports={initialAirports}
            />
            <div className="field">
              <label className="field-label" htmlFor="hero-date">
                Departure date
              </label>
              <input
                id="hero-date"
                type="date"
                className="input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="hero-cabin">
                Cabin class
              </label>
              <select
                id="hero-cabin"
                className="select"
                value={cabin}
                onChange={(e) => setCabin(e.target.value as 'ALL' | CabinClass)}
              >
                <option value="ALL">All cabins</option>
                <option value="ECONOMY">Economy</option>
                <option value="PREMIUM_ECONOMY">Premium Economy</option>
                <option value="BUSINESS">Business</option>
                <option value="FIRST">First</option>
              </select>
            </div>
            <button type="submit" className="btn btn--primary">
              Search flights
            </button>
          </div>

          <div className="row-between">
            <label className="legend-item" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={connections}
                onChange={(e) => setConnections(e.target.checked)}
              />
              <span>Include 1-stop connecting itineraries</span>
            </label>
            <Link href="/bookings" className="btn btn--sm">
              Manage existing trip
            </Link>
          </div>

          {error && <p className="notice notice--error">{error}</p>}
        </form>
      </section>

      <section className="section-band">
        <div className="section-head">
          <h2 className="section-title">Popular routes</h2>
          <span className="route-meta">Click any route to view live departures</span>
        </div>
        <div className="route-grid">
          {POPULAR_ROUTES.map((route) => (
            <button
              key={`${route.from}-${route.to}`}
              type="button"
              className="route-card"
              onClick={() =>
                router.push(
                  `/flights?from=${route.from}&to=${route.to}&date=${route.date}&connections=true`,
                )
              }
            >
              <span className="route-code">
                {route.from} to {route.to}
              </span>
              <span>{route.label}</span>
              <span className="route-meta">
                {route.date} · {route.tag}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="section-band">
        <div className="section-head">
          <h2 className="section-title">How booking works</h2>
        </div>
        <div className="steps-grid">
          <div className="step-plate">
            <span className="step-num">01</span>
            <h3>Search live routes</h3>
            <p>Filter direct and 1-stop flights by departure window, cabin class, and fare.</p>
          </div>
          <div className="step-plate">
            <span className="step-num">02</span>
            <h3>Filter & pick your seat</h3>
            <p>
              Inspect the real aircraft aisle layout and filter by extra legroom, exit row, or
              window seat.
            </p>
          </div>
          <div className="step-plate">
            <span className="step-num">03</span>
            <h3>10-minute hold & e-ticket</h3>
            <p>
              Your seat locks atomically while you pay, and confirmation arrives straight in your
              inbox.
            </p>
          </div>
        </div>
      </section>

      <section className="section-band panel stack-sm">
        <h2 className="section-title">Cabin & seat tags available on every aircraft</h2>
        <div className="filter-bar">
          <span className="chip">First Class</span>
          <span className="chip">Business Class</span>
          <span className="chip">Premium Economy</span>
          <span className="chip">Economy</span>
          <span className="chip is-selected">Extra legroom</span>
          <span className="chip is-selected">Exit row</span>
          <span className="chip">Window / Middle / Aisle</span>
        </div>
      </section>

      <footer className="site-footer row-between">
        <span>AeroLink · Live flight search, interactive seat maps & bookings</span>
        <span>Gateway API · Hybrid SSR / Wayfind</span>
      </footer>
    </div>
  );
}
