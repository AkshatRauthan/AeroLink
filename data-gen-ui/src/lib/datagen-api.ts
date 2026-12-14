async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`/api/datagen${path}`, {
    ...options,
    headers,
    cache: 'no-store',
  });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { message: text };
  }
  if (!res.ok) {
    const msg =
      (json as { error?: string; message?: string })?.error ||
      (json as { message?: string })?.message ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return json as T;
}

export type BulkEntity =
  | 'cities'
  | 'airports'
  | 'airlines'
  | 'airplane-models'
  | 'airplanes'
  | 'schedules';

export interface HealthResponse {
  success?: boolean;
  kafka?: boolean;
  postgres?: boolean;
  engine?: {
    mode?: string;
    eventsPerSecond?: number;
    paused?: boolean;
    seed?: number;
  };
  [key: string]: unknown;
}

export interface FlightRecord {
  id: string;
  flightNumber: string;
  airlineId: string;
  airlineIata: string;
  airlineName: string;
  tailNumber: string;
  originAirportId: string;
  originIata: string;
  originName: string;
  originLat: number;
  originLon: number;
  destinationAirportId: string;
  destinationIata: string;
  destinationName: string;
  destinationLat: number;
  destinationLon: number;
  scheduledDepartureUtc: string;
  scheduledArrivalUtc: string;
  status: string;
  currency: string;
  cabinFares?: Record<string, string>;
  bookedSeats: number;
  totalSeats: number;
  rivalTargetPct: number;
  lastFlexiTier: number;
}

export interface GlobeFlight {
  id: string;
  fn: string;   // flightNumber
  al: string;   // airlineIata
  orig: string; // originIata
  dest: string; // destinationIata
  oLat: number;
  oLon: number;
  dLat: number;
  dLon: number;
  cLat: number;
  cLon: number;
  hdg: number;
  cmp: string;
  prg: number;
  spd: number;
  kmh: number;
  alt: number;
  eta: number;
  km: number;
  st: string;
  bk: number;
  tot: number;
}

export interface AirportMarker {
  id: string;
  cityId?: string;
  iataCode: string;
  name: string;
  latitude: number;
  longitude: number;
}

export interface FlightDetailRecord extends FlightRecord {
  baseCabinFares?: Record<string, string>;
  seatAddons?: Record<string, string>;
  flexiTier?: number;
  flexiTimeMultiplier?: number;
  loadFactorMultiplier?: number;
  progress: number;
  currentLat: number;
  currentLon: number;
  headingDeg: number;
  compass: string;
  distanceKm: number;
  groundSpeedKts: number;
  groundSpeedKmh: number;
  altitudeFt: number;
  etaMinutes: number;
}

export interface TelemetryResponse {
  success: boolean;
  engine: {
    mode: string;
    eventsPerSecond: number;
    paused: boolean;
    seed: number;
  };
  counts: {
    cities: number;
    airports: number;
    airlines: number;
    airplaneModels: number;
    cabinLayouts: number;
    seatDefinitions: number;
    airplanes: number;
    schedules: number;
    flights: number;
    rivalBookings: number;
    aerolinkBookings: number;
    emittedEvents: number;
  };
  flightsByStatus: Record<string, number>;
  loadStats: {
    totalBookedSeats: number;
    totalSeatCapacity: number;
    avgOccupancyPct: number;
  };
  downstream?: {
    flightServiceUp: boolean;
    statusCode?: number;
    latencyMs?: number;
  };
  eventsByType15m: Record<string, number>;
  throughputSeries: Array<{ minute: string; count: number }>;
  recentEvents: Array<{
    eventId: string;
    eventType: string;
    topic: string;
    partitionKey: string;
    publishedAt: string;
  }>;
}

export interface FlightQueryParams {
  q?: string;
  status?: string;
  origin?: string;
  destination?: string;
  airline?: string;
  date?: string;
  limit?: number;
  offset?: number;
}

type ListEnvelope<T = Record<string, unknown>> = { data?: T[]; total?: number } | T[];

async function requestList<T = Record<string, unknown>>(path: string): Promise<T[]> {
  const res = await request<ListEnvelope<T>>(path);
  if (Array.isArray(res)) return res;
  return Array.isArray(res?.data) ? res.data : [];
}

export const datagenApi = {
  health: () => request<HealthResponse>('/health'),
  telemetry: () => request<TelemetryResponse>('/admin/telemetry'),
  syncSeed: () => request<{ success: boolean; summary: Record<string, number> }>('/admin/seed/sync', { method: 'POST', body: '{}' }),
  pause: () => request<unknown>('/admin/pause', { method: 'POST' }),
  resume: () => request<unknown>('/admin/resume', { method: 'POST' }),
  setScenario: (scenario: string) =>
    request<unknown>('/admin/scenarios', {
      method: 'POST',
      body: JSON.stringify({ scenario }),
    }),
  injectEvent: (payload: Record<string, unknown>) =>
    request<unknown>('/admin/inject', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  replay: (from: string, to: string) =>
    request<unknown>('/admin/replay', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    }),
  reset: () => request<unknown>('/admin/reset', { method: 'POST' }),

  listFlights: async (params: FlightQueryParams = {}): Promise<{ items: FlightRecord[]; total: number }> => {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset) qs.set('offset', String(params.offset));
    if (params.q) qs.set('q', params.q);
    if (params.status) qs.set('status', params.status);
    if (params.origin) qs.set('origin', params.origin);
    if (params.destination) qs.set('destination', params.destination);
    if (params.airline) qs.set('airline', params.airline);
    if (params.date) qs.set('date', params.date);
    const res = await request<{ data?: FlightRecord[]; total?: number }>(`/admin/flights?${qs.toString()}`);
    const items = Array.isArray(res?.data) ? res.data : [];
    return { items, total: typeof res?.total === 'number' ? res.total : items.length };
  },
  globeFlights: async (
    params: { status?: string; airline?: string; limit?: number; inAirOnly?: boolean } = {},
    prevEtag?: string,
  ): Promise<{
    items: GlobeFlight[];
    notModified: boolean;
    etag: string | null;
    byteSize: number;
  }> => {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.status) qs.set('status', params.status);
    if (params.airline) qs.set('airline', params.airline);
    if (params.inAirOnly !== undefined) qs.set('inAirOnly', String(params.inAirOnly));

    const headers: Record<string, string> = {};
    if (prevEtag) headers['If-None-Match'] = prevEtag;

    const res = await fetch(`/api/datagen/admin/globe/flights?${qs.toString()}`, {
      headers,
      cache: 'no-store',
    });
    const etag = res.headers.get('etag');
    if (res.status === 304) {
      return { items: [], notModified: true, etag, byteSize: 0 };
    }
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Globe radar request failed (${res.status})`);
    }
    const parsed = JSON.parse(text) as { data?: GlobeFlight[] };
    return {
      items: Array.isArray(parsed?.data) ? parsed.data : [],
      notModified: false,
      etag,
      byteSize: new Blob([text]).size,
    };
  },
  getFlight: async (id: string): Promise<FlightDetailRecord> => {
    const res = await request<{ data: FlightDetailRecord }>(`/admin/flights/${id}`);
    return res.data;
  },
  deleteFlight: (id: string) =>
    request<unknown>(`/admin/flights/${id}`, { method: 'DELETE' }),

  listSchedules: () => requestList('/admin/schedules'),
  materializeSchedules: () =>
    request<unknown>('/admin/schedules/materialize', { method: 'POST' }),
  deleteSchedule: (id: string) =>
    request<unknown>(`/admin/schedules/${id}`, { method: 'DELETE' }),

  listCities: () => requestList('/admin/cities'),
  listAirports: () => requestList('/admin/airports'),
  listAirlines: () => requestList('/admin/airlines'),
  listModels: () => requestList('/admin/airplane-models'),
  listAirplanes: () => requestList('/admin/airplanes'),

  bulkUpsert: (entity: BulkEntity, items: unknown[]) =>
    request<unknown>(`/admin/${entity}/bulk`, {
      method: 'POST',
      body: JSON.stringify(items),
    }),
};
