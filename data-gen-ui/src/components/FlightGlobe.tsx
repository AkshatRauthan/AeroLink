'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  geoCircle,
  geoDistance,
  geoGraticule10,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  type GeoPermissibleObjects,
} from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-50m.json';
import indiaOfficial from '@/data/india-official.json';
import type { AirportMarker, GlobeFlight } from '@/lib/datagen-api';

export interface LiveFlightTelemetry {
  id: string;
  prg: number;
  lat: number;
  lon: number;
  alt: number;
  phase: 'CLIMB' | 'CRUISE' | 'DESCENT' | 'GROUND';
}

export interface FlightGlobeHandle {
  zoomBy: (factor: number) => void;
  resetView: () => void;
}

interface FlightGlobeProps {
  flights: GlobeFlight[];
  airports?: AirportMarker[];
  selectedId?: string | null;
  onSelectFlight?: (flight: GlobeFlight | null) => void;
  onSelectAirport?: (airport: AirportMarker | null) => void;
  onSelectedTelemetry?: (telemetry: LiveFlightTelemetry) => void;
  autoRotate?: boolean;
  followSelected?: boolean;
  onBreakFollow?: () => void;
  showTerminator?: boolean;
  speedMultiplier?: number;
  focusCoords?: { lon: number; lat: number; zoom?: number; seq: number } | null;
  onZoomChange?: (zoom: number) => void;
}

const MIN_ZOOM = 0.85;
const MAX_ZOOM = 30.0;
const DEFAULT_ZOOM = 0.96;

const atlasTopology = worldAtlas as unknown as Parameters<typeof feature>[0];
const countriesObject = (
  worldAtlas as unknown as { objects: { countries: Parameters<typeof feature>[1] } }
).objects.countries;
const rawCountries = feature(atlasTopology, countriesObject) as unknown as {
  type: 'FeatureCollection';
  features: Array<{ id?: string | number; [key: string]: unknown }>;
};
const countriesWithoutIndia = {
  type: 'FeatureCollection' as const,
  features: rawCountries.features.filter((f) => String(f.id) !== '356'),
};
const indiaFeature = indiaOfficial as unknown as GeoPermissibleObjects;
const graticule = geoGraticule10();

const STARS = Array.from({ length: 110 }, (_, i) => {
  const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
  const s3 = Math.sin(i * 419.2 + 97.1) * 43758.5453;
  return {
    nx: s1 - Math.floor(s1),
    ny: s2 - Math.floor(s2),
    r: 0.45 + (s3 - Math.floor(s3)) * 1.1,
    a: 0.18 + (s3 - Math.floor(s3)) * 0.45,
  };
});

function getNightHemisphereCenter(date: Date): [number, number] {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = (date.getTime() - startOfYear) / 86400000;
  const declDeg = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const sunLon = (12 - utcHours) * 15;
  const antiLon = ((sunLon + 180 + 540) % 360) - 180;
  const antiLat = -declDeg;
  return [antiLon, antiLat];
}

function drawAirplaneSilhouette(
  ctx: CanvasRenderingContext2D,
  size: number,
  fill: string,
  isSelected: boolean,
) {
  ctx.save();
  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, size * 1.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.18)';
    ctx.fill();
  }

  const s = size;
  ctx.beginPath();
  ctx.moveTo(s * 1.18, 0);
  ctx.quadraticCurveTo(s * 0.92, s * 0.16, s * 0.32, s * 0.16);
  ctx.lineTo(-s * 0.16, s * 0.96);
  ctx.lineTo(-s * 0.38, s * 0.96);
  ctx.lineTo(-s * 0.16, s * 0.15);
  ctx.lineTo(-s * 0.72, s * 0.1);
  ctx.lineTo(-s * 0.98, s * 0.42);
  ctx.lineTo(-s * 1.1, s * 0.42);
  ctx.lineTo(-s * 0.94, s * 0.04);
  ctx.lineTo(-s * 1.12, 0);
  ctx.lineTo(-s * 0.94, -s * 0.04);
  ctx.lineTo(-s * 1.1, -s * 0.42);
  ctx.lineTo(-s * 0.98, -s * 0.42);
  ctx.lineTo(-s * 0.72, -s * 0.1);
  ctx.lineTo(-s * 0.16, -s * 0.15);
  ctx.lineTo(-s * 0.38, -s * 0.96);
  ctx.lineTo(-s * 0.16, -s * 0.96);
  ctx.lineTo(s * 0.32, -s * 0.16);
  ctx.quadraticCurveTo(s * 0.92, -s * 0.16, s * 1.18, 0);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = '#070b14';
  ctx.stroke();
  ctx.restore();
}

function hashUnit(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Return signed value in [-1, 1] excluding near-zero so every route has a natural curve
  const u = ((h >>> 0) % 1000) / 500 - 1;
  return u >= 0 ? Math.max(0.35, u) : Math.min(-0.35, u);
}

// Compute a realistic curved airway point between origin and destination
function curvedAirwayPoint(
  oLon: number,
  oLat: number,
  dLon: number,
  dLat: number,
  t: number,
  flightId: string,
  distanceKm: number,
): [number, number] {
  const interp = geoInterpolate([oLon, oLat], [dLon, dLat]);
  const base = interp(t);
  if (t <= 0.001 || t >= 0.999) return base;

  const seed = hashUnit(flightId);
  // Pronounced lateral airway arc proportional to route distance
  const routeDeg = Math.min(20, Math.max(1.8, distanceKm / 210));
  const amp = routeDeg * 0.25 * seed;

  // Tangent direction along great circle
  const ahead = interp(Math.min(1, t + 0.01));
  const dx = ahead[0] - base[0];
  const dy = ahead[1] - base[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  // Pronounced airway bow + S-curve departure/approach turn
  const offset = amp * (Math.sin(t * Math.PI) + 0.42 * Math.sin(t * 2 * Math.PI));
  return [base[0] + nx * offset, Math.max(-85, Math.min(85, base[1] + ny * offset))];
}

interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function tryPlaceLabel(boxes: LabelBox[], x: number, y: number, w: number, h: number): boolean {
  for (const b of boxes) {
    if (x < b.x + b.w && x + w > b.x && y - h < b.y && y > b.y - b.h) {
      return false;
    }
  }
  boxes.push({ x, y, w, h });
  return true;
}

export const FlightGlobe = forwardRef<FlightGlobeHandle, FlightGlobeProps>(function FlightGlobe(
  {
    flights,
    airports = [],
    selectedId,
    onSelectFlight,
    onSelectAirport,
    onSelectedTelemetry,
    autoRotate = false,
    followSelected = true,
    onBreakFollow,
    showTerminator = true,
    speedMultiplier = 30,
    focusCoords,
    onZoomChange,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<[number, number, number]>([-78, -22, 0]);
  const targetRotRef = useRef<[number, number, number] | null>(null);
  const zoomRef = useRef(DEFAULT_ZOOM);
  const targetZoomRef = useRef(DEFAULT_ZOOM);
  const lastReportedZoomRef = useRef(DEFAULT_ZOOM);

  const flightsRef = useRef<GlobeFlight[]>(flights);
  const airportsRef = useRef<AirportMarker[]>(airports);
  const selectedIdRef = useRef<string | null | undefined>(selectedId);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const followRef = useRef<boolean>(followSelected);
  const terminatorRef = useRef<boolean>(showTerminator);
  const speedRef = useRef<number>(speedMultiplier);
  const telemetryCbRef = useRef(onSelectedTelemetry);
  const lastTelemetryPushRef = useRef<number>(0);
  const visualPrgRef = useRef<Map<string, number>>(new Map());

  const dragRef = useRef<{ active: boolean; x: number; y: number; moved: boolean; vx: number; vy: number }>({
    active: false,
    x: 0,
    y: 0,
    moved: false,
    vx: 0,
    vy: 0,
  });
  const screenPlanesRef = useRef<Array<{ x: number; y: number; flight: GlobeFlight }>>([]);
  const screenAirportsRef = useRef<Array<{ x: number; y: number; airport: AirportMarker }>>([]);
  const [hoveredFlight, setHoveredFlight] = useState<GlobeFlight | null>(null);

  useEffect(() => {
    flightsRef.current = flights;
    const map = visualPrgRef.current;
    const seen = new Set<string>();
    for (const f of flights) {
      seen.add(f.id);
      if (!map.has(f.id)) {
        map.set(f.id, f.prg);
      } else if (speedRef.current <= 1) {
        map.set(f.id, Math.max(map.get(f.id)!, f.prg));
      }
    }
    for (const k of map.keys()) {
      if (!seen.has(k)) map.delete(k);
    }
  }, [flights]);

  useEffect(() => {
    airportsRef.current = airports;
  }, [airports]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    followRef.current = followSelected;
  }, [followSelected]);

  useEffect(() => {
    terminatorRef.current = showTerminator;
  }, [showTerminator]);

  useEffect(() => {
    speedRef.current = speedMultiplier;
  }, [speedMultiplier]);

  useEffect(() => {
    telemetryCbRef.current = onSelectedTelemetry;
  }, [onSelectedTelemetry]);

  useEffect(() => {
    if (focusCoords) {
      targetRotRef.current = [-focusCoords.lon, -focusCoords.lat, 0];
      if (focusCoords.zoom) {
        targetZoomRef.current = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, focusCoords.zoom));
      }
    }
  }, [focusCoords]);

  useImperativeHandle(ref, () => ({
    zoomBy: (factor: number) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoomRef.current * factor));
      targetZoomRef.current = next;
      if (onZoomChange) {
        onZoomChange(Math.round(next * 10) / 10);
      }
    },
    resetView: () => {
      targetRotRef.current = [-78, -22, 0];
      targetZoomRef.current = DEFAULT_ZOOM;
      if (onZoomChange) {
        onZoomChange(Math.round(DEFAULT_ZOOM * 10) / 10);
      }
    },
  }));

  // Non-passive wheel listener scoped strictly to the canvas so page scroll is prevented ONLY inside the globe
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      targetZoomRef.current = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoomRef.current * factor));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    function findClosestAirport(clientX: number, clientY: number): AirportMarker | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: AirportMarker | null = null;
    let bestDist = 14;
    for (const a of screenAirportsRef.current) {
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = a.airport;
      }
    }
    return best;
  }

  return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let prevNowMs = performance.now();

    function render(nowMs: number) {
      if (!canvas || !ctx) return;
      const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - prevNowMs) / 1000));
      prevNowMs = nowMs;

      const curSelectedId = selectedIdRef.current;
      const curAutoRotate = autoRotateRef.current;
      const curFollow = followRef.current;
      const curTerminator = terminatorRef.current;
      const curFlights = flightsRef.current;
      const curAirports = airportsRef.current;
      const curSpeed = speedRef.current;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(320, rect.width);
      const height = Math.max(420, rect.height);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      // Frame-rate independent exponential smoothing
      const zoomAlpha = 1 - Math.exp(-11 * dtSec);
      zoomRef.current += (targetZoomRef.current - zoomRef.current) * zoomAlpha;
      if (Math.abs(zoomRef.current - lastReportedZoomRef.current) >= 0.05 && onZoomChange) {
        lastReportedZoomRef.current = Math.round(zoomRef.current * 10) / 10;
        onZoomChange(lastReportedZoomRef.current);
      }

      const liveCoords = new Map<string, { prg: number; pos: [number, number] }>();
      for (const f of curFlights) {
        const ratePerSec = f.st === 'departed' && f.km > 0 && f.kmh > 0 ? f.kmh / 3600 / f.km : 0;
        let livePrg = visualPrgRef.current.get(f.id) ?? f.prg;
        if (f.st === 'departed' && ratePerSec > 0) {
          livePrg += ratePerSec * dtSec * curSpeed;
          if (livePrg >= 0.995) {
            livePrg = curSpeed > 1 ? 0.03 : 0.995;
          }
          visualPrgRef.current.set(f.id, livePrg);
        }
        const livePos = curvedAirwayPoint(f.oLon, f.oLat, f.dLon, f.dLat, livePrg, f.id, f.km);
        liveCoords.set(f.id, { prg: livePrg, pos: livePos });
      }

      const camAlpha = 1 - Math.exp(-8 * dtSec);

      if (curSelectedId && curFollow && !dragRef.current.active) {
        const tracked = liveCoords.get(curSelectedId);
        if (tracked) {
          const [clon, clat] = rotationRef.current;
          rotationRef.current = [
            clon + (-tracked.pos[0] - clon) * camAlpha,
            clat + (-tracked.pos[1] - clat) * camAlpha,
            0,
          ];
        }
      }

      if (curSelectedId && telemetryCbRef.current && nowMs - lastTelemetryPushRef.current >= 220) {
        const selFlight = curFlights.find((f) => f.id === curSelectedId);
        const tracked = liveCoords.get(curSelectedId);
        if (selFlight && tracked) {
          lastTelemetryPushRef.current = nowMs;
          const p = tracked.prg;
          const cruiseAlt = selFlight.alt > 20000 ? selFlight.alt : 36000 + (selFlight.fn.charCodeAt(0) % 4) * 1000;
          let alt = 0;
          let phase: LiveFlightTelemetry['phase'] = 'GROUND';
          if (selFlight.st === 'departed') {
            if (p < 0.12) {
              phase = 'CLIMB';
              alt = Math.max(1800, Math.round((p / 0.12) * cruiseAlt));
            } else if (p > 0.88) {
              phase = 'DESCENT';
              alt = Math.max(1500, Math.round(((1 - p) / 0.12) * cruiseAlt));
            } else {
              phase = 'CRUISE';
              alt = cruiseAlt;
            }
          }
          telemetryCbRef.current({
            id: selFlight.id,
            prg: p,
            lat: Math.round(tracked.pos[1] * 100) / 100,
            lon: Math.round(tracked.pos[0] * 100) / 100,
            alt,
            phase,
          });
        }
      }

      if (!(curSelectedId && curFollow) && targetRotRef.current && !dragRef.current.active) {
        const [tlon, tlat] = targetRotRef.current;
        const [clon, clat] = rotationRef.current;
        const dLon = tlon - clon;
        const dLat = tlat - clat;
        if (Math.abs(dLon) < 0.05 && Math.abs(dLat) < 0.05) {
          rotationRef.current = [tlon, tlat, 0];
          targetRotRef.current = null;
        } else {
          rotationRef.current = [clon + dLon * camAlpha, clat + dLat * camAlpha, 0];
        }
      } else if (!dragRef.current.active && (Math.abs(dragRef.current.vx) > 0.002 || Math.abs(dragRef.current.vy) > 0.002)) {
        const decay = Math.exp(-5.5 * dtSec);
        rotationRef.current = [
          rotationRef.current[0] + dragRef.current.vx * (dtSec * 60),
          Math.max(-85, Math.min(85, rotationRef.current[1] + dragRef.current.vy * (dtSec * 60))),
          0,
        ];
        dragRef.current.vx *= decay;
        dragRef.current.vy *= decay;
      } else if (curAutoRotate && !dragRef.current.active && !curSelectedId) {
        rotationRef.current = [rotationRef.current[0] + 3.0 * dtSec, rotationRef.current[1], 0];
      }

      const zoom = zoomRef.current;
      const radius = Math.min(width, height) * 0.43 * zoom;
      const cx = width / 2;
      const cy = height / 2;

      // View center in [lon, lat] for strict front-hemisphere visibility clipping
      const viewCenter: [number, number] = [-rotationRef.current[0], -rotationRef.current[1]];
      const isFrontSide = (lon: number, lat: number) =>
        geoDistance([lon, lat], viewCenter) <= Math.PI / 2 - 0.008;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep-space orbital radar backdrop
      const spaceGrad = ctx.createRadialGradient(cx, cy, radius * 0.4, cx, cy, Math.max(width, height) * 0.85);
      spaceGrad.addColorStop(0, '#0c182c');
      spaceGrad.addColorStop(0.55, '#070d19');
      spaceGrad.addColorStop(1, '#03060c');
      ctx.fillStyle = spaceGrad;
      ctx.fillRect(0, 0, width, height);

      for (const st of STARS) {
        ctx.fillStyle = `rgba(226, 232, 240, ${st.a})`;
        ctx.beginPath();
        ctx.arc(st.nx * width, st.ny * height, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      const projection = geoOrthographic()
        .scale(radius)
        .translate([cx, cy])
        .rotate(rotationRef.current)
        .clipAngle(90);

      const path = geoPath(projection, ctx);

      // Atmospheric cyan halo
      const halo = ctx.createRadialGradient(cx, cy, radius * 0.92, cx, cy, radius * 1.14);
      halo.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
      halo.addColorStop(0.45, 'rgba(14, 165, 233, 0.10)');
      halo.addColorStop(1, 'rgba(3, 6, 12, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.14, 0, Math.PI * 2);
      ctx.fill();

      // Earth ocean sphere
      const oceanGrad = ctx.createRadialGradient(
        cx - radius * 0.34,
        cy - radius * 0.32,
        radius * 0.05,
        cx,
        cy,
        radius,
      );
      oceanGrad.addColorStop(0, '#10284a');
      oceanGrad.addColorStop(0.55, '#091930');
      oceanGrad.addColorStop(1, '#040b18');
      ctx.fillStyle = oceanGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Lat/lon graticule
      ctx.beginPath();
      path(graticule);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.075)';
      ctx.lineWidth = 0.55;
      ctx.stroke();

      // World countries (excluding incomplete India polygon)
      ctx.beginPath();
      path(countriesWithoutIndia as unknown as GeoPermissibleObjects);
      ctx.fillStyle = '#17304d';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = zoom > 2.5 ? 1.05 : 0.75;
      ctx.stroke();

      // Official complete India map (matching uniform boundary color)
      ctx.beginPath();
      path(indiaFeature);
      ctx.fillStyle = '#17304d';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = zoom > 2.5 ? 1.05 : 0.75;
      ctx.stroke();

      // Day/Night Solar Terminator shadow
      if (curTerminator) {
        const nightCenter = getNightHemisphereCenter(new Date());
        const nightCircle = geoCircle().center(nightCenter).radius(90)();
        ctx.beginPath();
        path(nightCircle as unknown as GeoPermissibleObjects);
        ctx.fillStyle = 'rgba(2, 6, 18, 0.38)';
        ctx.fill();
      }

      // Limb rim highlight
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      const occupiedLabels: LabelBox[] = [];
      const nextAirports: Array<{ x: number; y: number; airport: AirportMarker }> = [];

      // Plot ALL front-hemisphere airports (hidden cleanly when behind globe)
      for (const ap of curAirports) {
        if (!isFrontSide(ap.longitude, ap.latitude)) continue;
        const pt = projection([ap.longitude, ap.latitude]);
        if (!pt) continue;
        nextAirports.push({ x: pt[0], y: pt[1], airport: ap });
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], zoom >= 2.2 ? 2.0 : 1.35, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
        ctx.fill();

        if (zoom >= 1.55) {
          const lx = pt[0] + 4;
          const ly = pt[1] + 3;
          if (tryPlaceLabel(occupiedLabels, lx, ly, 26, 11)) {
            ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
            ctx.fillStyle = 'rgba(203, 213, 225, 0.75)';
            ctx.fillText(ap.iataCode, lx, ly);
          }
        }
      }

      const nextPlanes: Array<{ x: number; y: number; flight: GlobeFlight }> = [];
      const iconScale = Math.max(4.4, Math.min(8.5, 4.1 + Math.log2(zoom + 0.5) * 1.15));

      const orderedFlights = [...curFlights].sort((a, b) =>
        a.id === curSelectedId ? 1 : b.id === curSelectedId ? -1 : 0,
      );

      for (const f of orderedFlights) {
        const isSelected = f.id === curSelectedId;
        const live = liveCoords.get(f.id) ?? { prg: f.prg, pos: [f.cLon, f.cLat] as [number, number] };
        const livePrg = live.prg;
        const livePos = live.pos;

        // Covered curved airway path ONLY (origin -> livePos)
        if (livePrg > 0.015) {
          const segments = isSelected ? 16 : 8;
          for (let s = 0; s < segments; s++) {
            const t0 = (livePrg * s) / segments;
            const t1 = (livePrg * (s + 1)) / segments;
            const c0 = curvedAirwayPoint(f.oLon, f.oLat, f.dLon, f.dLat, t0, f.id, f.km);
            const c1 = curvedAirwayPoint(f.oLon, f.oLat, f.dLon, f.dLat, t1, f.id, f.km);
            const alpha = (0.14 + (s / segments) * 0.72) * (isSelected ? 1 : 0.72);
            ctx.beginPath();
            path({ type: 'LineString', coordinates: [c0, c1] });
            ctx.strokeStyle = isSelected
              ? `rgba(34, 211, 238, ${alpha})`
              : `rgba(56, 189, 248, ${alpha * 0.75})`;
            ctx.lineWidth = isSelected ? 2.4 : 1.15;
            ctx.stroke();
          }
        }

        // Strict front-hemisphere check so flights behind the globe are NEVER drawn
        if (!isFrontSide(livePos[0], livePos[1])) {
          continue;
        }

        const ahead = curvedAirwayPoint(
          f.oLon,
          f.oLat,
          f.dLon,
          f.dLat,
          Math.min(1, livePrg + 0.02),
          f.id,
          f.km,
        );
        const p1 = projection(livePos);
        const p2 = projection(ahead);

        if (p1) {
          nextPlanes.push({ x: p1[0], y: p1[1], flight: f });
          const angle = p2
            ? Math.atan2(p2[1] - p1[1], p2[0] - p1[0])
            : ((f.hdg - 90) * Math.PI) / 180;

          ctx.save();
          ctx.translate(p1[0], p1[1]);

          if (isSelected) {
            ctx.beginPath();
            ctx.arc(0, 0, iconScale * 1.7, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }

          ctx.save();
          ctx.rotate(angle);
          const planeFill = isSelected
            ? '#ffffff'
            : f.st === 'delayed'
              ? '#fb7185'
              : f.st === 'departed'
                ? '#fbbf24'
                : '#38bdf8';
          drawAirplaneSilhouette(
            ctx,
            isSelected ? iconScale * 1.3 : iconScale,
            planeFill,
            isSelected,
          );
          ctx.restore();

          if (isSelected || zoom >= 2.6) {
            const label = isSelected ? `${f.fn} · ${f.orig}→${f.dest}` : f.fn;
            const lx = p1[0] + iconScale + 5;
            const ly = p1[1] + 3;
            const lw = label.length * 6.2;
            if (isSelected || tryPlaceLabel(occupiedLabels, lx, ly, lw, 12)) {
              ctx.font = isSelected
                ? '700 11px ui-monospace, SFMono-Regular, monospace'
                : '600 9px ui-monospace, SFMono-Regular, monospace';
              ctx.fillStyle = isSelected ? '#ffffff' : 'rgba(248, 250, 252, 0.9)';
              ctx.fillText(label, iconScale + 5, 3);
            }
          }
          ctx.restore();
        }
      }

      screenPlanesRef.current = nextPlanes;
      screenAirportsRef.current = nextAirports;
      ctx.restore();
      rafId = requestAnimationFrame(render);
    }

    rafId = requestAnimationFrame(render);
    function findClosestAirport(clientX: number, clientY: number): AirportMarker | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: AirportMarker | null = null;
    let bestDist = 14;
    for (const a of screenAirportsRef.current) {
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = a.airport;
      }
    }
    return best;
  }

  return () => cancelAnimationFrame(rafId);
  }, [onZoomChange]);

  function findClosestPlane(clientX: number, clientY: number): GlobeFlight | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: GlobeFlight | null = null;
    let bestDist = 14;
    for (const p of screenPlanesRef.current) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = p.flight;
      }
    }
    return best;
  }

  function findClosestAirport(clientX: number, clientY: number): AirportMarker | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: AirportMarker | null = null;
    let bestDist = 14;
    for (const a of screenAirportsRef.current) {
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = a.airport;
      }
    }
    return best;
  }

  return (
    <div className="globe-canvas-wrap">
      <canvas
        ref={canvasRef}
        className="globe-canvas"
        onPointerDown={(e) => {
          targetRotRef.current = null;
          dragRef.current = { active: true, x: e.clientX, y: e.clientY, moved: false, vx: 0, vy: 0 };
          (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (dragRef.current.active) {
            const dx = e.clientX - dragRef.current.x;
            const dy = e.clientY - dragRef.current.y;
            if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
              dragRef.current.moved = true;
              if (followRef.current && onBreakFollow) onBreakFollow();
            }
            dragRef.current.x = e.clientX;
            dragRef.current.y = e.clientY;
            const sensitivity = 0.35 / Math.max(0.8, zoomRef.current);
            dragRef.current.vx = dx * sensitivity;
            dragRef.current.vy = dy * sensitivity;
            const [lon, lat] = rotationRef.current;
            rotationRef.current = [
              lon + dragRef.current.vx,
              Math.max(-82, Math.min(82, lat - dragRef.current.vy)),
              0,
            ];
            return;
          }
          setHoveredFlight(findClosestPlane(e.clientX, e.clientY));
        }}
        onPointerUp={(e) => {
          const wasMoved = dragRef.current.moved;
          dragRef.current.active = false;
          if (!wasMoved) {
            const hitPlane = findClosestPlane(e.clientX, e.clientY);
            if (hitPlane) {
              if (onSelectFlight) onSelectFlight(hitPlane);
              return;
            }
            const hitAirport = findClosestAirport(e.clientX, e.clientY);
            if (hitAirport && onSelectAirport) {
              onSelectAirport(hitAirport);
            } else if (onSelectFlight) {
              onSelectFlight(null);
            }
          }
        }}
        onDoubleClick={() => {
          targetZoomRef.current = Math.min(MAX_ZOOM, targetZoomRef.current * 1.65);
        }}
      />
      {hoveredFlight && (
        <div className="globe-hover-pill">
          <strong>{hoveredFlight.fn}</strong>
          <span>
            {hoveredFlight.orig} → {hoveredFlight.dest}
          </span>
          {hoveredFlight.st === 'departed' && (
            <span className="mono">
              {hoveredFlight.spd}kts · {Math.round(hoveredFlight.hdg)}° {hoveredFlight.cmp} ·{' '}
              {Math.round(hoveredFlight.prg * 100)}%
            </span>
          )}
          <span className={`pill pill--${hoveredFlight.st}`}>{hoveredFlight.st}</span>
        </div>
      )}
    </div>
  );
});
