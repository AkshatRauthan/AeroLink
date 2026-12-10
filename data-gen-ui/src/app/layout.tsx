import type { Metadata } from 'next';
import { ConsoleShell } from '@/components/ConsoleShell';
import '@/styles/app.css';

export const metadata: Metadata = {
  title: 'AeroLink data-gen Console',
  description: 'Monitor Kafka generator state, replay events, materialize schedules, and inspect reference data.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ConsoleShell>{children}</ConsoleShell>
      </body>
    </html>
  );
}
