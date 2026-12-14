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
  X,
} from 'lucide-react';
import { FlightGlobe, type FlightGlobeHandle, type LiveFlightTelemetry } from '@/components/FlightGlobe';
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
  const [citiesById, setCitiesById] = useState<Record<string, { name: string; cityCode: string; countryCode: string; timezone: string }>>({});
  const [selected, setSelected] = useState<GlobeFlight | null>(null);
  const [selectedAirport, setSelectedAirport] = useState<AirportMarker | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<LiveFlightTelemetry | null>(null);
  const [detail, setDetail] = useState<FlightDetailRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Radar filters
  const [statusMode, setStatusMode] = useState<'departed' | 'all' | 'boarding' | 'delayed' | 'scheduled'>('departed');
  const [airlineFilter, setAirlineFilter] = useState('');
  const [originFilter, setOriginFilter] = useState('');
  const [destFilter, setDestFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [autoRotate, setAutoRotate] = useState(false);
  const [followSelected, setFollowSelected] = useState(true);
  const [showTerminator, setShowTerminator] = useState(true);
  const [speedMultiplier, setSpeedMultiplier] = useState(5);
  const [streamMode, setStreamMode] = useState<'SSE' | 'POLL'>('SSE');

  const [zoomDisplay, setZoomDisplay] = useState(0.96);
  const globeRef = useRef<FlightGlobeHandle | null>(null);
  const [focusCoords, setFocusCoords] = useState<{
    lon: number;
    lat: number;
    zoom?: number;
    seq: number;
  } | null>(null);

  const [payloadBytes, setPayloadBytes] = useState(0);
  const [wasCached304, setWasCached304] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const etagRef = useRef<string | null>(null);

  useEffect(() => {
    Promise.all([datagenApi.listAirports(), datagenApi.listCities()])
      .then(([apRows, cityRows]) => {
        const mapped: AirportMarker[] = apRows
          .map((r) => ({
            id: String(r.id ?? ''),
            cityId: String(r.cityId ?? ''),
            iataCode: String(r.iataCode ?? ''),
            name: String(r.name ?? ''),
            latitude: Number(r.latitude ?? 0),
            longitude: Number(r.longitude ?? 0),
          }))
          .filter((a) => a.iataCode && Number.isFinite(a.latitude) && Number.isFinite(a.longitude));
        setAirports(mapped);

        const cmap: Record<string, { name: string; cityCode: string; countryCode: string; timezone: string }> = {};
        for (const c of cityRows) {
          const cid = String(c.id ?? '');
          if (cid) {
            cmap[cid] = {
              name: String(c.name ?? ''),
              cityCode: String(c.cityCode ?? ''),
              countryCode: String(c.countryCode ?? ''),
              timezone: String(c.timezone ?? ''),
            };
          }
        }
        setCitiesById(cmap);
      })
      .catch(() => {});
  }, []);

  const loadRadarPoll = useCallback(async () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    try {
      const inAirOnly = statusMode === 'departed';
      const res = await datagenApi.globeFlights(
        {
          inAirOnly,
          status: statusMode === 'all' ? undefined : statusMode,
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
  }, [statusMode, airlineFilter, selected?.id]);

  useEffect(() => {
    etagRef.current = null;
    const qs = new URLSearchParams({
      inAirOnly: String(statusMode === 'departed'),
      limit: '250',
    });
    if (statusMode !== 'all') qs.set('status', statusMode);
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
          // ignore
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
  }, [statusMode, airlineFilter, loadRadarPoll]);

  const handleSelectFlight = useCallback(
    async (f: GlobeFlight | null) => {
      setSelected(f);
      setLiveTelemetry(null);
      if (f) setSelectedAirport(null);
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
    const o = originFilter.trim().toUpperCase();
    const d = destFilter.trim().toUpperCase();
    return flights.filter((f) => {
      if (o && f.orig !== o) return false;
      if (d && f.dest !== d) return false;
      if (
        q &&
        !f.fn.toLowerCase().includes(q) &&
        !f.al.toLowerCase().includes(q) &&
        !f.orig.toLowerCase().includes(q) &&
        !f.dest.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [flights, searchQuery, originFilter, destFilter]);

  const inAirCount = visibleFlights.filter((f) => f.st === 'departed').length;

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
          <select
            className="input input--sm"
            value={statusMode}
            onChange={(e) => setStatusMode(e.target.value as typeof statusMode)}
            aria-label="Filter radar by flight status"
          >
            <option value="departed">In-Air Only (departed)</option>
            <option value="all">All Active Flights</option>
            <option value="boarding">Boarding</option>
            <option value="delayed">Delayed</option>
            <option value="scheduled">Scheduled (next 12h)</option>
          </select>
          <input
            className="input input--sm"
            style={{ width: 96 }}
            maxLength={3}
            value={airlineFilter}
            onChange={(e) => setAirlineFilter(e.target.value.toUpperCase())}
            placeholder="Airline"
            aria-label="Filter by airline IATA"
          />
          <input
            className="input input--sm"
            style={{ width: 84 }}
            maxLength={3}
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value.toUpperCase())}
            placeholder="From"
            aria-label="Filter by origin IATA"
          />
          <input
            className="input input--sm"
            style={{ width: 84 }}
            maxLength={3}
            value={destFilter}
            onChange={(e) => setDestFilter(e.target.value.toUpperCase())}
            placeholder="To"
            aria-label="Filter by destination IATA"
          />
          {(airlineFilter || originFilter || destFilter || searchQuery || statusMode !== 'departed') && (
            <button
              type="button"
              className="btn btn--xs"
              onClick={() => {
                setStatusMode('departed');
                setAirlineFilter('');
                setOriginFilter('');
                setDestFilter('');
                setSearchQuery('');
              }}
            >
              Reset filters
            </button>
          )}
          <button type="button" className="btn btn--sm" onClick={loadRadarPoll} disabled={loading}>
            <RefreshCw size={14} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {error && <p className="notice notice--error">{error}</p>}

      <div className="radar-layout">
        <div className="card radar-stage">
          <FlightGlobe
            ref={globeRef}
            flights={visibleFlights}
            airports={airports}
            selectedId={selected?.id}
            onSelectFlight={handleSelectFlight}
            onSelectAirport={(ap) => {
              setSelected(null);
              setDetail(null);
              setSelectedAirport(ap);
            }}
            onSelectedTelemetry={setLiveTelemetry}
            autoRotate={autoRotate}
            followSelected={followSelected}
            onBreakFollow={() => setFollowSelected(false)}
            showTerminator={showTerminator}
            speedMultiplier={speedMultiplier}
            focusCoords={focusCoords}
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
            <span className="hud-chip mono">Zoom: {zoomDisplay.toFixed(1)}x</span>
          </div>

          {/* Floating Flight Telemetry & Tracking Window inside Globe */}
          {selected && (() => {
            const liveLat = liveTelemetry?.id === selected.id ? liveTelemetry.lat : selected.cLat;
            const liveLon = liveTelemetry?.id === selected.id ? liveTelemetry.lon : selected.cLon;
            const livePrg = liveTelemetry?.id === selected.id ? liveTelemetry.prg : selected.prg;
            const liveAlt = liveTelemetry?.id === selected.id ? liveTelemetry.alt : (selected.st === 'departed' ? Math.max(1800, selected.alt) : 0);
            const livePhase = liveTelemetry?.id === selected.id ? liveTelemetry.phase : (selected.st === 'departed' ? (livePrg < 0.12 ? 'CLIMB' : livePrg > 0.88 ? 'DESCENT' : 'CRUISE') : 'GROUND');
            return (
            <div className="radar-float-card">
              <div className="row-between">
                <div style={{ minWidth: 0 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <strong className="mono" style={{ fontSize: '1.05rem', color: '#f8fafc' }}>
                      {selected.fn}
                    </strong>
                    <span className={`pill pill--${selected.st}`}>{selected.st}</span>
                    {followSelected && (
                      <span className="hud-track-badge">
                        <Crosshair size={11} />
                        Tracking
                      </span>
                    )}
                  </div>
                  <div className="muted-sm" style={{ color: '#94a3b8', marginTop: 2 }}>
                    {detail?.airlineName || selected.al}
                    {detail?.tailNumber ? ` · ${detail.tailNumber}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="hud-icon-btn"
                  title="Close flight details"
                  aria-label="Close flight details"
                  onClick={() => {
                    setSelected(null);
                    setLiveTelemetry(null);
                    setDetail(null);
                  }}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="radar-float-route">
                <div>
                  <strong className="mono">{selected.orig}</strong>
                  <span>{detail?.originName || 'Origin'}</span>
                </div>
                <Plane size={15} style={{ color: '#38bdf8' }} />
                <div style={{ textAlign: 'right' }}>
                  <strong className="mono">{selected.dest}</strong>
                  <span>{detail?.destinationName || 'Destination'}</span>
                </div>
              </div>

              <div className="radar-float-grid">
                <div>
                  <span>Coordinates</span>
                  <strong className="mono">
                    {Math.abs(liveLat).toFixed(2)}°{liveLat >= 0 ? 'N' : 'S'},{' '}
                    {Math.abs(liveLon).toFixed(2)}°{liveLon >= 0 ? 'E' : 'W'}
                  </strong>
                </div>
                <div>
                  <span>Heading</span>
                  <strong className="mono">
                    {selected.hdg.toFixed(1)}° {selected.cmp}
                  </strong>
                </div>
                <div>
                  <span>Speed</span>
                  <strong className="mono">
                    {selected.st === 'departed' ? `${selected.spd} kts (${selected.kmh} km/h)` : '0 kts'}
                  </strong>
                </div>
                <div>
                  <span>Altitude · Phase</span>
                  <strong className="mono">
                    {selected.st === 'departed' ? `${liveAlt.toLocaleString()} ft · ${livePhase}` : '0 ft · GROUND'}
                  </strong>
                </div>
                <div>
                  <span>Distance / ETA</span>
                  <strong className="mono">
                    {selected.km.toLocaleString()} km{selected.st === 'departed' ? ` · ${selected.eta}m` : ''}
                  </strong>
                </div>
                <div>
                  <span>Economy Fare</span>
                  <strong className="mono">
                    {detail ? `${detail.currency} ${detail.cabinFares?.ECONOMY ?? '—'}` : detailLoading ? '...' : '—'}
                  </strong>
                </div>
              </div>

              <div>
                <div className="row-between" style={{ fontSize: '0.7rem', color: '#94a3b8', marginBottom: 4 }}>
                  <span>Covered: {Math.round(livePrg * 100)}%</span>
                  <span>
                    Seats: {selected.bk}/{selected.tot}
                  </span>
                </div>
                <div className="progress-track" style={{ background: 'rgba(148,163,184,0.2)' }}>
                  <div
                    className={`progress-fill progress-fill--${selected.st}`}
                    style={{ width: `${Math.max(2, Math.round(livePrg * 100))}%` }}
                  />
                </div>
              </div>

              <div className="row-between">
                <button
                  type="button"
                  className={followSelected ? 'hud-btn is-active' : 'hud-btn'}
                  style={
                    followSelected
                      ? { background: 'rgba(56, 189, 248, 0.22)', color: '#38bdf8' }
                      : { border: '1px solid rgba(148,163,184,0.25)' }
                  }
                  onClick={() => setFollowSelected((v) => !v)}
                >
                  <Crosshair size={12} style={{ display: 'inline', marginRight: 4, verticalAlign: '-2px' }} />
                  {followSelected ? 'Camera Locked' : 'Lock Camera'}
                </button>
                {detail && (
                  <span className="mono" style={{ fontSize: '0.68rem', color: '#94a3b8' }}>
                    Tier {detail.flexiTier ?? 0} ({detail.flexiTimeMultiplier ?? 1}x) · Load {detail.loadFactorMultiplier ?? 1}x
                  </span>
                )}
              </div>
            </div>
            );
          })()}

          {/* Floating City & Airports Inspector Window */}
          {selectedAirport && !selected && (() => {
            const city = selectedAirport.cityId ? citiesById[selectedAirport.cityId] : undefined;
            const cityAirports = selectedAirport.cityId
              ? airports.filter((a) => a.cityId === selectedAirport.cityId)
              : [selectedAirport];
            const iataSet = new Set(cityAirports.map((a) => a.iataCode));
            const departures = flights.filter((f) => iataSet.has(f.orig)).length;
            const arrivals = flights.filter((f) => iataSet.has(f.dest)).length;
            return (
              <div className="radar-float-card">
                <div className="row-between">
                  <div style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <strong className="mono" style={{ fontSize: '1.05rem', color: '#f8fafc' }}>
                        {city?.name || selectedAirport.iataCode}
                      </strong>
                      {city?.cityCode && (
                        <span className="hud-track-badge">{city.cityCode} · {city.countryCode}</span>
                      )}
                    </div>
                    <div className="muted-sm" style={{ color: '#94a3b8', marginTop: 2 }}>
                      {city?.timezone || 'UTC'} · {cityAirports.length} airport{cityAirports.length > 1 ? 's' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="hud-icon-btn"
                    title="Close city details"
                    aria-label="Close city details"
                    onClick={() => setSelectedAirport(null)}
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="radar-float-grid">
                  <div>
                    <span>Live Departures</span>
                    <strong className="mono">{departures} airborne</strong>
                  </div>
                  <div>
                    <span>Live Arrivals</span>
                    <strong className="mono">{arrivals} inbound</strong>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 190, overflowY: 'auto' }}>
                  {cityAirports.map((ap) => (
                    <div
                      key={ap.id}
                      style={{
                        padding: '6px 8px',
                        borderRadius: 6,
                        background: 'rgba(15, 23, 42, 0.68)',
                        border: ap.id === selectedAirport.id ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 163, 184, 0.14)',
                      }}
                    >
                      <div className="row-between">
                        <strong className="mono" style={{ color: '#38bdf8', fontSize: '0.84rem' }}>{ap.iataCode}</strong>
                        <span className="mono" style={{ fontSize: '0.68rem', color: '#94a3b8' }}>
                          {ap.latitude.toFixed(2)}°, {ap.longitude.toFixed(2)}°
                        </span>
                      </div>
                      <div style={{ fontSize: '0.73rem', color: '#cbd5e1', marginTop: 2 }}>{ap.name}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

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
              onClick={() => globeRef.current?.zoomBy(1.45)}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              className="hud-icon-btn"
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => globeRef.current?.zoomBy(0.68)}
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
                globeRef.current?.resetView();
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

        {/* Right Radar Traffic List */}
        <div className="card stack-sm" style={{ maxHeight: 620 }}>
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
              placeholder="Search callsign / IATA..."
            />
          </div>

          <div className="flight-feed-list" style={{ maxHeight: 500 }}>
            {visibleFlights.length === 0 ? (
              <p className="muted-sm">No flights match the current radar filters.</p>
            ) : (
              visibleFlights.slice(0, 80).map((f) => (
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
  );
}
