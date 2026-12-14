import { serverApi } from '@/lib/server-api';
import { SeatMapClient } from '@/components/SeatMapClient';

export const dynamic = 'force-dynamic';

export default async function FlightSeatMapPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const passengers = Math.min(6, Math.max(1, Number(sp.passengers) || 1));
  const { flight, seatData, error } = await serverApi.flightWithSeats(id);

  return (
    <SeatMapClient
      flightId={id}
      initialFlight={flight}
      initialSeatData={seatData}
      initialPassengers={passengers}
      initialError={error}
    />
  );
}
