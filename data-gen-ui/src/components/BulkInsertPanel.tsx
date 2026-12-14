'use client';

import { useMemo, useState } from 'react';
import { datagenApi, type BulkEntity } from '@/lib/datagen-api';
import { useAdminMode } from '@/lib/admin-mode';

const SAMPLES: Record<BulkEntity, unknown[]> = {
  cities: [
    {
      name: 'Hyderabad',
      timezone: 'Asia/Kolkata',
      cityCode: 'HYD',
      countryCode: 'IN',
    },
  ],
  airports: [
    {
      cityId: '<CITY_UUID>',
      name: 'Rajiv Gandhi International Airport',
      timezone: 'Asia/Kolkata',
      iataCode: 'HYD',
      latitude: 17.2403,
      longitude: 78.4294,
    },
  ],
  airlines: [
    {
      name: 'AeroLink Express',
      iataCode: 'AX',
      icaoCode: 'ALX',
      countryCode: 'IN',
      status: 'ACTIVE',
    },
  ],
  'airplane-models': [
    {
      modelName: 'A321neo',
      manufacturer: 'Airbus',
      maxDecks: 1,
      maxCapacity: 220,
    },
  ],
  airplanes: [
    {
      tailNumber: 'VT-AX1',
      airlineId: '<AIRLINE_UUID>',
      airplaneModelId: '<MODEL_UUID>',
      cabinLayoutId: '<LAYOUT_UUID>',
      status: 'ACTIVE',
    },
  ],
  schedules: [
    {
      flightNumber: 'AX 401',
      airlineId: '<AIRLINE_UUID>',
      airplaneId: '<AIRPLANE_UUID>',
      departureTimeUtc: '09:30',
      returnTrip: true,
      returnAfterHours: 4,
      defaultCurrency: 'INR',
      defaultCabinFares: {
        ECONOMY: 5400,
        BUSINESS: 14500,
      },
      legs: [
        {
          originAirportId: '<ORIGIN_AIRPORT_UUID>',
          destinationAirportId: '<DEST_AIRPORT_UUID>',
          offsetHours: 0,
          durationMinutes: 135,
        },
      ],
    },
  ],
};

const ENTITY_LABELS: Record<BulkEntity, string> = {
  cities: 'Cities (/admin/cities/bulk)',
  airports: 'Airports (/admin/airports/bulk)',
  airlines: 'Airlines (/admin/airlines/bulk)',
  'airplane-models': 'Airplane Models (/admin/airplane-models/bulk)',
  airplanes: 'Airplanes (/admin/airplanes/bulk)',
  schedules: 'Flight Schedules (/admin/schedules/bulk)',
};

export function BulkInsertPanel({ defaultEntity = 'cities' }: { defaultEntity?: BulkEntity }) {
  const { isAdmin } = useAdminMode();
  const [entity, setEntity] = useState<BulkEntity>(defaultEntity);
  const [rawJson, setRawJson] = useState<string>(() =>
    JSON.stringify(SAMPLES[defaultEntity], null, 2),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  const parsed = useMemo(() => {
    try {
      const val = JSON.parse(rawJson);
      if (!Array.isArray(val)) {
        return { ok: false as const, error: 'Payload must be a JSON array [...]' };
      }
      return { ok: true as const, items: val };
    } catch (e) {
      return {
        ok: false as const,
        error: e instanceof Error ? e.message : 'Invalid JSON syntax',
      };
    }
  }, [rawJson]);

  function handleEntityChange(next: BulkEntity) {
    setEntity(next);
    setRawJson(JSON.stringify(SAMPLES[next], null, 2));
    setError('');
    setResult('');
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawJson(reader.result);
        setError('');
        setResult('');
      }
    };
    reader.readAsText(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (parsed.items.length === 0) {
      setError('JSON array is empty.');
      return;
    }
    setBusy(true);
    setError('');
    setResult('');
    try {
      const res = await datagenApi.bulkUpsert(entity, parsed.items);
      setResult(
        `Bulk upsert succeeded for ${parsed.items.length} ${entity} record(s): ${JSON.stringify(res)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk upsert failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel stack-md" onSubmit={handleSubmit}>
      <div className="form-grid">
        <div className="field">
          <label className="field-label" htmlFor="bulk-entity">
            Target entity
          </label>
          <select
            id="bulk-entity"
            className="select"
            value={entity}
            onChange={(e) => handleEntityChange(e.target.value as BulkEntity)}
          >
            {(Object.keys(ENTITY_LABELS) as BulkEntity[]).map((k) => (
              <option key={k} value={k}>
                {ENTITY_LABELS[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="bulk-file">
            Import .json file
          </label>
          <input
            id="bulk-file"
            type="file"
            accept=".json,application/json"
            className="input"
            onChange={handleFileUpload}
          />
        </div>

        <div className="row-wrap">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setRawJson(JSON.stringify(SAMPLES[entity], null, 2));
              setError('');
              setResult('');
            }}
          >
            Load sample JSON
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={busy || !isAdmin || !parsed.ok || parsed.items.length === 0}
            title={!isAdmin ? 'Enable Admin Mode in the top bar to bulk upsert' : undefined}
          >
            {busy
              ? 'Uploading...'
              : `Bulk upsert (${parsed.ok ? parsed.items.length : 0})`}
          </button>
        </div>
      </div>

      <div className="field">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <label className="field-label" htmlFor="bulk-json">
            JSON Array Payload
          </label>
          <span className="metric-label">
            {parsed.ok ? `Valid JSON · ${parsed.items.length} item(s)` : parsed.error}
          </span>
        </div>
        <textarea
          id="bulk-json"
          className="textarea"
          spellCheck={false}
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
        />
      </div>

      {error && <p className="notice notice--error">{error}</p>}
      {result && <p className="notice notice--success">{result}</p>}
    </form>
  );
}
