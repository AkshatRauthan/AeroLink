import { serverApi } from '@/lib/server-api';
import { LandingSearchClient } from '@/components/LandingSearchClient';

export const dynamic = 'force-dynamic';

export default async function LandingPage() {
  const initialAirports = await serverApi.airports(16);
  return <LandingSearchClient initialAirports={initialAirports} />;
}
