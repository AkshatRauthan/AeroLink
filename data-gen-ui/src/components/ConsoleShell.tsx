'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_ITEMS = [
  { href: '/', label: 'Overview & Controls' },
  { href: '/schedules', label: 'Schedules & Flights' },
  { href: '/catalog', label: 'Reference Catalog' },
];

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner container">
          <Link href="/" className="wordmark">
            AeroLink · data-gen console
          </Link>
          <nav className="topnav" aria-label="Console navigation">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={pathname === item.href ? 'nav-link is-active' : 'nav-link'}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="main container">{children}</main>
    </div>
  );
}
