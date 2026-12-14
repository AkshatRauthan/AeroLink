import { serverApi } from '@/lib/server-api';
import { FlightResultsClient } from '@/components/FlightResultsClient';
import type { CabinClass } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function FlightsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const from = (typeof sp.from === 'string' ? sp.from : 'DXB').toUpperCase();
  const to = (typeof sp.to === 'string' ? sp.to : 'BLR').toUpperCase();
  const date = typeof sp.date === 'string' ? sp.date : '2026-12-23';
  const cabin = (typeof sp.cabin === 'string' ? sp.cabin : 'ALL') as CabinClass | 'ALL';
  const passengers = Math.min(6, Math.max(1, Number(sp.passengers) || 1));
  const connections = sp.connections !== 'false';

  const { data, error } = await serverApi.searchFlights({ from, to, date, connections });

  return (
    <FlightResultsClient
      initialFrom={from}
      initialTo={to}
      initialDate={date}
      initialCabin={cabin}
      initialPassengers={passengers}
      connections={connections}
      initialData={data}
      initialError={error}
    />
  );
}
