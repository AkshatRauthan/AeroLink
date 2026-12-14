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

export const datagenApi = {
  health: () => request<HealthResponse>('/health'),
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

  listFlights: (limit = 50, status?: string) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (status) qs.set('status', status);
    return request<Array<Record<string, unknown>>>(`/admin/flights?${qs.toString()}`);
  },
  deleteFlight: (id: string) =>
    request<unknown>(`/admin/flights/${id}`, { method: 'DELETE' }),

  listSchedules: () => request<Array<Record<string, unknown>>>('/admin/schedules'),
  materializeSchedules: () =>
    request<unknown>('/admin/schedules/materialize', { method: 'POST' }),
  deleteSchedule: (id: string) =>
    request<unknown>(`/admin/schedules/${id}`, { method: 'DELETE' }),

  listCities: () => request<Array<Record<string, unknown>>>('/admin/cities'),
  listAirports: () => request<Array<Record<string, unknown>>>('/admin/airports'),
  listAirlines: () => request<Array<Record<string, unknown>>>('/admin/airlines'),
  listModels: () => request<Array<Record<string, unknown>>>('/admin/airplane-models'),
  listAirplanes: () => request<Array<Record<string, unknown>>>('/admin/airplanes'),

  bulkUpsert: (entity: BulkEntity, items: unknown[]) =>
    request<unknown>(`/admin/${entity}/bulk`, {
      method: 'POST',
      body: JSON.stringify(items),
    }),
};
