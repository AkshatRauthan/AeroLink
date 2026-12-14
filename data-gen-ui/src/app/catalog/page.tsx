'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { datagenApi } from '@/lib/datagen-api';

type TabKey = 'airports' | 'cities' | 'airlines' | 'models' | 'airplanes';

export default function CatalogPage() {
  const [tab, setTab] = useState<TabKey>('airports');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const fetcher =
      tab === 'cities'
        ? datagenApi.listCities
        : tab === 'airports'
          ? datagenApi.listAirports
          : tab === 'airlines'
            ? datagenApi.listAirlines
            : tab === 'models'
              ? datagenApi.listModels
              : datagenApi.listAirplanes;

    fetcher()
      .then((res) => {
        if (active) setRows(Array.isArray(res) ? res : []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load catalog');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      Object.values(row).some((val) => String(val ?? '').toLowerCase().includes(q)),
    );
  }, [rows, query]);

  const columns =
    filteredRows.length > 0
      ? Object.keys(filteredRows[0]).filter((k) => k !== 'id').slice(0, 6)
      : ['name'];

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Reference catalog</h1>
          <p className="page-sub">
            Inspect &amp; search seeded cities, airports, airlines, aircraft models, and fleet ({filteredRows.length} of {rows.length} shown).
          </p>
        </div>
      </div>

      <div className="row-between">
        <div className="row-wrap">
          {(
            [
              ['airports', 'Airports'],
              ['cities', 'Cities'],
              ['airlines', 'Airlines'],
              ['models', 'Airplane models'],
              ['airplanes', 'Airplanes'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={tab === key ? 'btn btn--primary' : 'btn'}
              onClick={() => {
                setTab(key);
                setQuery('');
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="input-with-icon" style={{ minWidth: 260 }}>
          <Search size={14} />
          <input
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${tab}...`}
          />
        </div>
      </div>

      {error && <p className="notice notice--error">{error}</p>}

      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="muted-sm">
                    {loading ? 'Loading...' : 'No matching records found.'}
                  </td>
                </tr>
              ) : (
                filteredRows.slice(0, 150).map((row, idx) => (
                  <tr key={String(row.id ?? idx)}>
                    {columns.map((col) => (
                      <td key={col} className={col.toLowerCase().includes('code') || col.toLowerCase().includes('tail') ? 'mono' : ''}>
                        {String(row[col] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
