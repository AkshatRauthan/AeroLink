import type {
  Airport,
  FlightRecord,
  FlightSearchResponse,
  FlightSeatsResponse,
} from './types';

const INTERNAL_API_BASE =
  process.env.INTERNAL_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  'http://127.0.0.1:7000/api/v1';

async function serverGet<T>(path: string): Promise<T> {
  const res = await fetch(`${INTERNAL_API_BASE}${path}`, {
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Server fetch failed (${res.status})`);
  }
  return json.data as T;
}

export const serverApi = {
  async airports(limit = 20): Promise<Airport[]> {
    try {
      return await serverGet<Airport[]>(`/flights/airports?limit=${limit}`);
    } catch {
      return [];
    }
  },

  async searchFlights(input: {
    from: string;
    to: string;
    date: string;
    connections?: boolean;
  }): Promise<{ data: FlightSearchResponse | null; error: string }> {
    try {
      const params = new URLSearchParams({
        from: input.from.toUpperCase(),
        to: input.to.toUpperCase(),
        date: input.date,
      });
      if (input.connections) params.set('connections', 'true');
      const data = await serverGet<FlightSearchResponse>(`/flights/search?${params.toString()}`);
      return { data, error: '' };
    } catch (err) {
      return {
        data: null,
        error: err instanceof Error ? err.message : 'Unable to load flights',
      };
    }
  },

  async flightWithSeats(flightId: string): Promise<{
    flight: FlightRecord | null;
    seatData: FlightSeatsResponse | null;
    error: string;
  }> {
    try {
      const [flight, seatData] = await Promise.all([
        serverGet<FlightRecord>(`/flights/${flightId}`),
        serverGet<FlightSeatsResponse>(`/flights/${flightId}/seats`),
      ]);
      return { flight, seatData, error: '' };
    } catch (err) {
      return {
        flight: null,
        seatData: null,
        error: err instanceof Error ? err.message : 'Unable to load seat map',
      };
    }
  },
};
