'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Compass, LogOut, Moon, Plane, Radio, Sun, Ticket, User } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();
  const [dark, setDark] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setDark(document.documentElement.classList.contains('dark'));

    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'aerolink_theme') return;
      const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const nextDark = e.newValue ? e.newValue === 'dark' : sysDark;
      setDark(nextDark);
      document.documentElement.classList.toggle('dark', nextDark);
      document.documentElement.setAttribute('data-theme', nextDark ? 'dark' : 'light');
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.setAttribute('content', e.newValue || 'light dark');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  function toggleTheme() {
    const nextDark = !dark;
    setDark(nextDark);
    const mode = nextDark ? 'dark' : 'light';
    const root = document.documentElement;
    root.classList.toggle('dark', nextDark);
    root.setAttribute('data-theme', mode);

    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute('content', nextDark === sysDark ? 'light dark' : mode);
    }

    try {
      if (nextDark === sysDark) {
        window.localStorage.removeItem('aerolink_theme');
      } else {
        window.localStorage.setItem('aerolink_theme', mode);
      }
    } catch {
      // ignore storage access issues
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
              <Plane size={18} strokeWidth={2.2} />
            </span>
            <span>AeroLink</span>
          </Link>

          <nav className="topnav" aria-label="Primary">
            <Link href="/" className={pathname === '/' ? 'nav-link is-active' : 'nav-link'}>
              <Compass size={15} aria-hidden="true" />
              <span>Search</span>
            </Link>
            <Link
              href="/status"
              className={pathname.startsWith('/status') ? 'nav-link is-active' : 'nav-link'}
            >
              <Radio size={15} aria-hidden="true" />
              <span>Flight status</span>
            </Link>
            <Link
              href="/bookings"
              className={pathname.startsWith('/bookings') ? 'nav-link is-active' : 'nav-link'}
            >
              <Ticket size={15} aria-hidden="true" />
              <span>My trips</span>
            </Link>

            <button
              type="button"
              className="theme-toggle"
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-pressed={dark}
              onClick={toggleTheme}
            >
              {mounted && dark ? (
                <Sun size={15} aria-hidden="true" />
              ) : (
                <Moon size={15} aria-hidden="true" />
              )}
              <span>{mounted ? (dark ? 'Light' : 'Dark') : 'Theme'}</span>
            </button>

            {!loading && user ? (
              <>
                <Link
                  href="/account"
                  className={pathname.startsWith('/account') ? 'nav-link is-active' : 'nav-link'}
                >
                  <User size={15} aria-hidden="true" />
                  <span>{user.email.split('@')[0]}</span>
                </Link>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => logout()}
                  aria-label="Sign out"
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </>
            ) : (
              <Link href="/auth" className="btn btn--primary btn--sm">
                Sign in
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="main container">{children}</main>
    </div>
  );
}
