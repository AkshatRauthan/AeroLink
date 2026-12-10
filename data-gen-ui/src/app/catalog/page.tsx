'use client';

import { useEffect, useState } from 'react';
import { datagenApi } from '@/lib/datagen-api';

type TabKey = 'cities' | 'airports' | 'airlines' | 'models' | 'airplanes';

export default function CatalogPage() {
  const [tab, setTab] = useState<TabKey>('airports');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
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

  const columns = rows.length > 0 ? Object.keys(rows[0]).slice(0, 6) : ['id', 'name'];

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Reference catalog</h1>
          <p className="page-sub">Inspect seeded cities, airports, airlines, and fleet.</p>
        </div>
      </div>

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
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="notice notice--error">{error}</p>}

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
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length}>{loading ? 'Loading...' : 'No records found.'}</td>
              </tr>
            ) : (
              rows.slice(0, 50).map((row, idx) => (
                <tr key={String(row.id ?? idx)}>
                  {columns.map((col) => (
                    <td key={col}>{String(row[col] ?? '--').slice(0, 40)}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
