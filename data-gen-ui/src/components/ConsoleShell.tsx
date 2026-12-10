'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_ITEMS = [
  { href: '/', label: 'Overview & Controls' },
  { href: '/schedules', label: 'Schedules & Flights' },
  { href: '/catalog', label: 'Reference Catalog' },
  { href: '/bulk', label: 'Bulk Import' },
];

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [dark, setDark] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setDark(document.documentElement.classList.contains('dark'));
  }, []);

  function toggleTheme() {
    const nextDark = !dark;
    setDark(nextDark);
    const mode = nextDark ? 'dark' : 'light';
    const root = document.documentElement;
    root.classList.toggle('dark', nextDark);
    root.setAttribute('data-theme', mode);
    root.style.colorScheme = mode;
    try {
      window.localStorage.setItem('datagen_theme', mode);
    } catch {
      // ignore
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner container">
          <Link href="/" className="wordmark">
            <span className="brand-badge" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </span>
            <span>AeroLink data-gen</span>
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
            <button
              type="button"
              className="theme-toggle"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={dark}
              onClick={toggleTheme}
            >
              {mounted && dark ? 'Light' : 'Dark'}
            </button>
          </nav>
        </div>
      </header>
      <main className="main container">{children}</main>
    </div>
  );
}
