'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Armchair,
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  MapPin,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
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
  const [passengers, setPassengers] = useState(1);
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
      passengers: String(passengers),
      connections: String(connections),
    });
    if (cabin !== 'ALL') qs.set('cabin', cabin);
    router.push(`/flights?${qs.toString()}`);
  }

  return (
    <div className="stack-md">
      <motion.section
        className="hero-band"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="hero-top">
          <div>
            <span className="hero-kicker">
              <Sparkles size={13} aria-hidden="true" />
              <span>Real-time cabin &amp; seat control</span>
            </span>
            <h1 className="hero-headline">Book your exact seat before takeoff.</h1>
            <p className="hero-lede">
              Compare live flight schedules, filter aircraft cabins by extra legroom or exit row,
              and lock your seat on an interactive fuselage map.
            </p>
          </div>

          <div className="hero-arc-card" aria-hidden="true">
            <div className="hero-arc-endpoints">
              <span className="hero-iata">{from || 'DXB'}</span>
              <span style={{ fontSize: '0.78rem', color: 'rgba(248,250,252,0.75)' }}>
                {cabin === 'ALL' ? 'ALL CABINS' : cabin.replace('_', ' ')}
              </span>
              <span className="hero-iata">{to || 'BLR'}</span>
            </div>

            <svg viewBox="0 0 280 68" width="100%" height="68" fill="none">
              <path
                d="M 16 56 Q 140 6 264 56"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
              <motion.path
                d="M 16 56 Q 140 6 264 56"
                stroke="#00B7FF"
                strokeWidth="2.5"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 1.1, ease: 'easeOut' }}
              />
              <circle cx="16" cy="56" r="5" fill="#FFE600" />
              <circle cx="140" cy="31" r="4.5" fill="#00B7FF" />
              <circle cx="264" cy="56" r="5" fill="#FFE600" />
            </svg>

            <div className="hero-tag-row">
              <span className="hero-pill">
                <Armchair size={13} /> Extra legroom
              </span>
              <span className="hero-pill">
                <ShieldCheck size={13} /> 10-min seat hold
              </span>
              <span className="hero-pill">
                <MapPin size={13} /> True aisle map
              </span>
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
              <ArrowLeftRight size={17} />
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
            <button type="submit" className="btn btn--primary">
              <Search size={16} aria-hidden="true" />
              <span>Search flights</span>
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
              <Calendar size={14} aria-hidden="true" />
              <span>Manage trips</span>
            </Link>
          </div>

          {error && <p className="notice notice--error">{error}</p>}
        </form>
      </motion.section>

      <section className="section-band">
        <div className="section-head">
          <h2 className="section-title">Popular routes</h2>
          <span className="route-meta">Select a route to inspect live departures</span>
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
                <span>{route.from}</span>
                <ArrowRight size={16} aria-hidden="true" />
                <span>{route.to}</span>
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
            <h3>Filter &amp; pick your seat</h3>
            <p>
              Inspect the real aircraft aisle layout and filter by extra legroom, exit row, or
              window seat.
            </p>
          </div>
          <div className="step-plate">
            <span className="step-num">03</span>
            <h3>10-minute hold &amp; e-ticket</h3>
            <p>
              Your seat locks atomically while you pay, and confirmation arrives straight in your
              inbox.
            </p>
          </div>
        </div>
      </section>

      <section className="section-band panel stack-sm">
        <h2 className="section-title">Cabin &amp; seat tags available on every aircraft</h2>
        <div className="filter-bar" style={{ marginBottom: 0 }}>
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
        <span>AeroLink · Live flight search, interactive seat maps &amp; bookings</span>
        <span>Hybrid SSR · Real-time seat sync</span>
      </footer>
    </div>
  );
}
