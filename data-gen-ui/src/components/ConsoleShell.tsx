'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, CalendarClock, Database, Globe2, Moon, Sun, UploadCloud } from 'lucide-react';

const NAV_ITEMS = [
  { href: '/', label: 'Telemetry & Controls', icon: Activity },
  { href: '/globe', label: 'Live Globe', icon: Globe2 },
  { href: '/schedules', label: 'Schedules & Flights', icon: CalendarClock },
  { href: '/catalog', label: 'Reference Catalog', icon: Database },
  { href: '/bulk', label: 'Bulk Import', icon: UploadCloud },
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
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', mode);
    try {
      window.localStorage.setItem('datagen_theme', mode);
    } catch {
      // ignore
    }
  }

  return (
    <div className="shell">
      <div className="bg-atmosphere" aria-hidden="true">
        <div className="bg-grid" />
        <div className="bg-glow" />
      </div>

      <header className="topbar">
        <div className="topbar-inner container">
          <Link href="/" className="wordmark">
            <span className="brand-badge" aria-hidden="true">
              <Activity size={17} strokeWidth={2.3} />
            </span>
            <span>AeroLink · data-gen</span>
          </Link>

          <nav className="topnav" aria-label="Console navigation">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={pathname === href ? 'nav-link is-active' : 'nav-link'}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}

            <button
              type="button"
              className="theme-toggle"
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-pressed={dark}
              onClick={toggleTheme}
            >
              {mounted && dark ? (
                <Sun size={14} aria-hidden="true" />
              ) : (
                <Moon size={14} aria-hidden="true" />
              )}
              <span>{mounted ? (dark ? 'Light' : 'Dark') : 'Theme'}</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="main container">{children}</main>
    </div>
  );
}
