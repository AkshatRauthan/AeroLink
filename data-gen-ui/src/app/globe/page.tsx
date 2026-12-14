'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  LocateFixed,
  Minus,
  MoonStar,
  Plane,
  Plus,
  Radio,
  RefreshCw,
  RotateCw,
  Search,
} from 'lucide-react';
import { FlightGlobe } from '@/components/FlightGlobe';
import {
  datagenApi,
  type AirportMarker,
  type FlightDetailRecord,
  type GlobeFlight,
} from '@/lib/datagen-api';

const REGIONS: Array<{ label: string; lon: number; lat: number; zoom: number }> = [
  { label: 'India Hub', lon: 78, lat: 21, zoom: 2.3 },
  { label: 'Middle East', lon: 54, lat: 24, zoom: 2.4 },
  { label: 'Europe', lon: 10, lat: 49, zoom: 2.5 },
  { label: 'Asia-Pacific', lon: 112, lat: 16, zoom: 1.9 },
  { label: 'Americas', lon: -82, lat: 37, zoom: 1.8 },
];

export default function LiveGlobePage() {
  const [flights, setFlights] = useState<GlobeFlight[]>([]);
  const [airports, setAirports] = useState<AirportMarker[]>([]);
  const [selected, setSelected] = useState<GlobeFlight | null>(null);
  const [detail, setDetail] = useState<FlightDetailRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [inAirOnly, setInAirOnly] = useState(true);
  const [airlineFilter, setAirlineFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRotate, setAutoRotate] = useState(false);
  const [followSelected, setFollowSelected] = useState(true);
  const [showTerminator, setShowTerminator] = useState(true);
  const [speedMultiplier, setSpeedMultiplier] = useState(30);
  const [streamMode, setStreamMode] = useState<'SSE' | 'POLL'>('SSE');

  const [zoomDisplay, setZoomDisplay] = useState(1.0);
  const [focusCoords, setFocusCoords] = useState<{
    lon: number;
    lat: number;
    zoom?: number;
    seq: number;
  } | null>(null);
  const [zoomCommand, setZoomCommand] = useState<{ delta: number; seq: number } | null>(null);
  const [resetCommand, setResetCommand] = useState(0);

  const [payloadBytes, setPayloadBytes] = useState(0);
  const [wasCached304, setWasCached304] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const etagRef = useRef<string | null>(null);

  // Load all 206 airports once for global airport plotting
  useEffect(() => {
    datagenApi
      .listAirports()
      .then((rows) => {
        const mapped: AirportMarker[] = rows
          .map((r) => ({
            id: String(r.id ?? ''),
            iataCode: String(r.iataCode ?? ''),
            name: String(r.name ?? ''),
            latitude: Number(r.latitude ?? 0),
            longitude: Number(r.longitude ?? 0),
          }))
          .filter((a) => a.iataCode && Number.isFinite(a.latitude) && Number.isFinite(a.longitude));
        setAirports(mapped);
      })
      .catch(() => {
        // Non-blocking fallback
      });
  }, []);

  const loadRadarPoll = useCallback(async () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    try {
      const res = await datagenApi.globeFlights(
        {
          inAirOnly,
          status: inAirOnly ? 'departed' : undefined,
          airline: airlineFilter || undefined,
          limit: 250,
        },
        etagRef.current ?? undefined,
      );
      if (res.etag) etagRef.current = res.etag;
      setWasCached304(res.notModified);
      if (!res.notModified) {
        setFlights(res.items);
        setPayloadBytes(res.byteSize);
        if (selected) {
          const updated = res.items.find((f) => f.id === selected.id);
          if (updated) setSelected(updated);
        }
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load live radar feed');
    } finally {
      setLoading(false);
    }
  }, [inAirOnly, airlineFilter, selected?.id]);

  // Connect to zero-poll SSE stream (falls back to ETag polling if disconnected)
  useEffect(() => {
    const qs = new URLSearchParams({
      inAirOnly: String(inAirOnly),
      limit: '250',
    });
    if (inAirOnly) qs.set('status', 'departed');
    if (airlineFilter) qs.set('airline', airlineFilter);

    let es: EventSource | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;

    if (typeof EventSource !== 'undefined') {
      setStreamMode('SSE');
      es = new EventSource(`/api/datagen/admin/globe/stream?${qs.toString()}`);
      es.addEventListener('radar', (ev: MessageEvent) => {
        try {
          const items = JSON.parse(ev.data) as GlobeFlight[];
          setFlights(items);
          setPayloadBytes(new Blob([ev.data]).size);
          setWasCached304(false);
          setLoading(false);
          setError('');
        } catch {
          // ignore malformed chunk
        }
      });
      es.onerror = () => {
        setStreamMode('POLL');
        es?.close();
        es = null;
        loadRadarPoll();
        if (!fallbackTimer) {
          fallbackTimer = setInterval(loadRadarPoll, 5000);
        }
      };
    } else {
      setStreamMode('POLL');
      loadRadarPoll();
      fallbackTimer = setInterval(loadRadarPoll, 5000);
    }

    return () => {
      es?.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
    };
  }, [inAirOnly, airlineFilter, loadRadarPoll]);

  const handleSelectFlight = useCallback(
    async (f: GlobeFlight | null) => {
      setSelected(f);
      if (!f) {
        setDetail(null);
        return;
      }
      setAutoRotate(false);
      setFollowSelected(true);
      setFocusCoords((prev) => ({
        lon: f.cLon,
        lat: f.cLat,
        zoom: Math.max(zoomDisplay, 2.4),
        seq: (prev?.seq ?? 0) + 1,
      }));
      setDetailLoading(true);
      try {
        const d = await datagenApi.getFlight(f.id);
        setDetail(d);
      } catch {
        setDetail(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [zoomDisplay],
  );

  const visibleFlights = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return flights;
    return flights.filter(
      (f) =>
        f.fn.toLowerCase().includes(q) ||
        f.al.toLowerCase().includes(q) ||
        f.orig.toLowerCase().includes(q) ||
        f.dest.toLowerCase().includes(q),
    );
  }, [flights, searchQuery]);

  const inAirCount = flights.filter((f) => f.st === 'departed').length;

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <div className="live-eyebrow">
            <Radio size={13} className="pulse-dot-icon" />
            <span>LIVE RADAR TELEMETRY · {streamMode} STREAM · {airports.length} AIRPORTS</span>
          </div>
          <h1 className="page-title">Global live air traffic radar</h1>
          <p className="page-sub">
            Real-time airborne traffic, covered great-circle trails, solar terminator, and lazy-loaded Flexi Pricing.
          </p>
        </div>

        <div className="row-wrap">
          <button
            type="button"
            className={inAirOnly ? 'btn btn--primary' : 'btn'}
            onClick={() => setInAirOnly((v) => !v)}
          >
            <Plane size={14} />
            <span>{inAirOnly ? 'In-Air Only' : 'All Active'}</span>
          </button>
          <input
            className="input input--sm"
            style={{ width: 120 }}
            value={airlineFilter}
            onChange={(e) => setAirlineFilter(e.target.value.toUpperCase())}
            placeholder="Airline (6E, AI)"
            aria-label="Filter radar by airline"
          />
          <button type="button" className="btn" onClick={loadRadarPoll} disabled={loading}>
            <RefreshCw size={14} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {error && <p className="notice notice--error">{error}</p>}

      <div className="radar-layout">
        <div className="card radar-stage">
          <FlightGlobe
            flights={visibleFlights}
            airports={airports}
            selectedId={selected?.id}
            onSelectFlight={handleSelectFlight}
            autoRotate={autoRotate}
            followSelected={followSelected}
            onBreakFollow={() => setFollowSelected(false)}
            showTerminator={showTerminator}
            speedMultiplier={speedMultiplier}
            focusCoords={focusCoords}
            zoomCommand={zoomCommand}
            resetCommand={resetCommand}
            onZoomChange={setZoomDisplay}
          />

          {/* Top-Left HUD Stats */}
          <div className="radar-hud radar-hud--top-left">
            <span className="hud-chip">
              <i className="hud-dot hud-dot--live" />
              <strong>{inAirCount}</strong> in air
            </span>
            <span className="hud-chip mono">{airports.length} airports</span>
            <span className="hud-chip mono">
              {wasCached304 ? '304 · 0 KB' : `${(payloadBytes / 1024).toFixed(1)} KB`}
            </span>
            <span className="hud-chip mono">{zoomDisplay.toFixed(1)}x</span>
            <div className="hud-chip" style={{ padding: '2px 4px', gap: 2 }}>
              {[1, 30, 90].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  className={speedMultiplier === spd ? 'hud-btn is-active' : 'hud-btn'}
                  style={
                    speedMultiplier === spd
                      ? { background: 'rgba(56, 189, 248, 0.22)', color: '#38bdf8' }
                      : undefined
                  }
                  onClick={() => setSpeedMultiplier(spd)}
                  title={`Playback speed ${spd}x`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Bottom-Left Camera Presets */}
          <div className="radar-hud radar-hud--bottom-left">
            <Compass size={13} className="muted-sm" />
            {REGIONS.map((r) => (
              <button
                key={r.label}
                type="button"
                className="hud-btn"
                onClick={() => {
                  setAutoRotate(false);
                  setFollowSelected(false);
                  setFocusCoords((prev) => ({
                    lon: r.lon,
                    lat: r.lat,
                    zoom: r.zoom,
                    seq: (prev?.seq ?? 0) + 1,
                  }));
                }}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* Bottom-Right Google-Maps-Style Controls */}
          <div className="radar-hud radar-hud--bottom-right">
            <button
              type="button"
              className="hud-icon-btn"
              title="Zoom in"
              aria-label="Zoom in"
              onClick={() => setZoomCommand((p) => ({ delta: 1.45, seq: (p?.seq ?? 0) + 1 }))}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              className="hud-icon-btn"
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => setZoomCommand((p) => ({ delta: 0.7, seq: (p?.seq ?? 0) + 1 }))}
            >
              <Minus size={16} />
            </button>
            <button
              type="button"
              className={followSelected && selected ? 'hud-icon-btn is-active' : 'hud-icon-btn'}
              title="Follow selected aircraft"
              aria-label="Follow selected aircraft"
              onClick={() => setFollowSelected((v) => !v)}
            >
              <Crosshair size={15} />
            </button>
            <button
              type="button"
              className={showTerminator ? 'hud-icon-btn is-active' : 'hud-icon-btn'}
              title="Toggle Day/Night solar terminator"
              aria-label="Toggle Day/Night solar terminator"
              onClick={() => setShowTerminator((v) => !v)}
            >
              <MoonStar size={15} />
            </button>
            <button
              type="button"
              className="hud-icon-btn"
              title="Reset globe view"
              aria-label="Reset globe view"
              onClick={() => {
                setSelected(null);
                setDetail(null);
                setResetCommand((c) => c + 1);
              }}
            >
              <LocateFixed size={15} />
            </button>
            <button
              type="button"
              className={autoRotate ? 'hud-icon-btn is-active' : 'hud-icon-btn'}
              title="Toggle auto-spin"
              aria-label="Toggle auto-spin"
              onClick={() => setAutoRotate((v) => !v)}
            >
              <RotateCw size={15} />
            </button>
          </div>
        </div>

        {/* Right Radar Sidebar */}
        <div className="stack-md">
          {selected ? (
            <div className="card stack-sm">
              <div className="row-between">
                <div>
                  <div className="mono-badge">
                    {selected.al} · {detail?.airlineName || (detailLoading ? 'Loading...' : selected.al)}
                  </div>
                  <h2 style={{ marginTop: 6, fontSize: '1.3rem' }}>
                    {selected.fn}{' '}
                    {detail?.tailNumber && (
                      <span className="muted-sm mono">({detail.tailNumber})</span>
                    )}
                  </h2>
                </div>
                <span className={`pill pill--${selected.st}`}>{selected.st}</span>
              </div>

              <div className="route-hero">
                <div>
                  <strong>{selected.orig}</strong>
                  <span className="muted-sm">{detail?.originName || 'Origin'}</span>
                </div>
                <Plane size={18} className="route-arrow" />
                <div style={{ textAlign: 'right' }}>
                  <strong>{selected.dest}</strong>
                  <span className="muted-sm">{detail?.destinationName || 'Destination'}</span>
                </div>
              </div>

              <div className="telemetry-kv-grid">
                <div>
                  <span className="meta-label">Live Coordinates</span>
                  <strong className="mono">
                    {Math.abs(selected.cLat).toFixed(2)}°{selected.cLat >= 0 ? 'N' : 'S'},{' '}
                    {Math.abs(selected.cLon).toFixed(2)}°{selected.cLon >= 0 ? 'E' : 'W'}
                  </strong>
                </div>
                <div>
                  <span className="meta-label">Heading</span>
                  <strong className="mono">
                    {selected.hdg.toFixed(1)}° {selected.cmp}
                  </strong>
                </div>
                <div>
                  <span className="meta-label">Ground Speed</span>
                  <strong className="mono">
                    {selected.st === 'departed'
                      ? `${selected.spd} kts (${selected.kmh} km/h)`
                      : '0 kts'}
                  </strong>
                </div>
                <div>
                  <span className="meta-label">Altitude</span>
                  <strong className="mono">
                    {selected.st === 'departed' ? `${selected.alt.toLocaleString()} ft` : '0 ft'}
                  </strong>
                </div>
                <div>
                  <span className="meta-label">Distance &amp; ETA</span>
                  <strong className="mono">
                    {selected.km.toLocaleString()} km
                    {selected.st === 'departed' ? ` · ${selected.eta}m left` : ''}
                  </strong>
                </div>
                <div>
                  <span className="meta-label">Occupancy</span>
                  <strong className="mono">
                    {selected.bk}/{selected.tot} (
                    {selected.tot > 0 ? Math.round((selected.bk / selected.tot) * 100) : 0}%)
                  </strong>
                </div>
              </div>

              {/* Flexi Pricing Breakdown */}
              {detail && (
                <div className="telemetry-kv-grid">
                  <div>
                    <span className="meta-label">Base → Live Economy</span>
                    <strong className="mono">
                      {detail.currency} {detail.baseCabinFares?.ECONOMY ?? '—'} → {detail.cabinFares?.ECONOMY ?? '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="meta-label">Flexi Multipliers</span>
                    <strong className="mono">
                      T{detail.flexiTier ?? 0} ({detail.flexiTimeMultiplier ?? 1}x) · Load {detail.loadFactorMultiplier ?? 1}x
                    </strong>
                  </div>
                </div>
              )}

              <div>
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <span className="meta-label">Distance covered</span>
                  <span className="mono muted-sm">{Math.round(selected.prg * 100)}%</span>
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill progress-fill--${selected.st}`}
                    style={{ width: `${Math.max(2, Math.round(selected.prg * 100))}%` }}
                  />
                </div>
              </div>

              <button
                type="button"
                className="btn btn--xs"
                onClick={() => {
                  setSelected(null);
                  setDetail(null);
                }}
              >
                Clear selection
              </button>
            </div>
          ) : (
            <div className="card">
              <h2>Radar target inspector</h2>
              <p className="muted-sm" style={{ marginTop: 6 }}>
                Click any aircraft icon on the globe or pick a flight below to lock the camera, trace its covered path, and inspect Flexi Pricing.
              </p>
            </div>
          )}

          <div className="card stack-sm">
            <div className="row-between">
              <h2>Tracked traffic</h2>
              <span className="muted-sm">{visibleFlights.length} flights</span>
            </div>

            <div className="input-with-icon">
              <Search size={14} />
              <input
                className="input input--sm"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter radar (AI, 6E-101, DEL)..."
              />
            </div>

            <div className="flight-feed-list">
              {visibleFlights.length === 0 ? (
                <p className="muted-sm">No airborne flights match the filter right now.</p>
              ) : (
                visibleFlights.slice(0, 60).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={selected?.id === f.id ? 'flight-feed-item is-selected' : 'flight-feed-item'}
                    onClick={() => handleSelectFlight(f)}
                  >
                    <div>
                      <strong className="mono">{f.fn}</strong>
                      <span className="muted-sm">
                        {f.orig} → {f.dest} · {f.spd}kts {f.cmp} ({Math.round(f.prg * 100)}%)
                      </span>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span className={`pill pill--${f.st}`}>{f.st}</span>
                      <span className="muted-sm mono" style={{ display: 'block', marginTop: 3 }}>
                        {f.alt > 0 ? `${Math.round(f.alt / 1000)}k ft` : `${f.bk}/${f.tot}`}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
