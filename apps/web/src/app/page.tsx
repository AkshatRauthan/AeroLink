'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import type { Airport } from '@/lib/types';

function AirportInput({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (iata: string) => void;
  placeholder: string;
}) {
  const [query, setQuery] = useState(value);
  const [results, setResults] = useState<Airport[]>([]);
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
        if (active) setResults([]);
      }
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, open]);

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
          {results.map((ap) => (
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

export default function HomePage() {
  const router = useRouter();
  const [from, setFrom] = useState('DXB');
  const [to, setTo] = useState('BLR');
  const [date, setDate] = useState('2026-12-23');
  const [connections, setConnections] = useState(true);
  const [error, setError] = useState('');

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
    router.push(`/flights?from=${f}&to=${t}&date=${date}&connections=${connections}`);
  }

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Search flights</h1>
          <p className="page-sub">
            Live schedules, interactive cabin seat maps, and instant seat holds.
          </p>
        </div>
      </div>

      <form className="panel stack-md" onSubmit={handleSubmit}>
        <div className="form-grid">
          <AirportInput
            id="from-input"
            label="Origin (IATA)"
            value={from}
            onChange={setFrom}
            placeholder="DXB"
          />
          <AirportInput
            id="to-input"
            label="Destination (IATA)"
            value={to}
            onChange={setTo}
            placeholder="BLR"
          />
          <div className="field">
            <label className="field-label" htmlFor="date-input">
              Departure date
            </label>
            <input
              id="date-input"
              type="date"
              className="input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="conn-select">
              Routing
            </label>
            <select
              id="conn-select"
              className="select"
              value={connections ? 'true' : 'false'}
              onChange={(e) => setConnections(e.target.value === 'true')}
            >
              <option value="true">Direct and 1-stop</option>
              <option value="false">Direct only</option>
            </select>
          </div>
          <button type="submit" className="btn btn--primary">
            Find flights
          </button>
        </div>
        {error && <p className="notice notice--error">{error}</p>}
      </form>

      <section className="plate stack-sm">
        <div className="row-between">
          <h2>Active route board</h2>
          <span className="figure">24/7 live inventory</span>
        </div>
        <div className="filter-bar">
          {[
            { from: 'DXB', to: 'BLR', date: '2026-12-23' },
            { from: 'DEL', to: 'BOM', date: '2026-12-23' },
            { from: 'SIN', to: 'DEL', date: '2026-12-23' },
          ].map((preset) => (
            <button
              key={`${preset.from}-${preset.to}`}
              type="button"
              className="btn btn--sm"
              onClick={() => {
                setFrom(preset.from);
                setTo(preset.to);
                setDate(preset.date);
              }}
            >
              {preset.from} to {preset.to} ({preset.date})
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
