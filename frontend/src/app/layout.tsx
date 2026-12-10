import type { Metadata } from 'next';
import { Chivo_Mono } from 'next/font/google';
import { AuthProvider } from '@/lib/auth-context';
import { AppShell } from '@/components/AppShell';
import '@/styles/app.css';

const chivoMono = Chivo_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '800'],
  variable: '--font-chivo-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'AeroLink — Flight Search, Seat Map & Booking',
  description: 'Search flights, inspect live aircraft seat maps, lock seats, and manage trips.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={chivoMono.variable}>
      <body>
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
