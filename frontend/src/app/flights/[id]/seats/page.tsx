import { serverApi } from '@/lib/server-api';
import { SeatMapClient } from '@/components/SeatMapClient';

export const dynamic = 'force-dynamic';

export default async function FlightSeatMapPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { flight, seatData, error } = await serverApi.flightWithSeats(id);

  return (
    <SeatMapClient
      flightId={id}
      initialFlight={flight}
      initialSeatData={seatData}
      initialError={error}
    />
  );
}
