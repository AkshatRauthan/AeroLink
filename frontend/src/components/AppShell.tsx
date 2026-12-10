'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();
  const [dark, setDark] = useState(false);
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
      window.localStorage.setItem('aerolink_theme', mode);
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner container">
          <Link href="/" className="wordmark">
            <span className="brand-badge" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />
              </svg>
            </span>
            <span>AeroLink</span>
          </Link>

          <nav className="topnav" aria-label="Primary">
            <Link href="/" className={pathname === '/' ? 'nav-link is-active' : 'nav-link'}>
              Search flights
            </Link>
            <Link
              href="/bookings"
              className={pathname.startsWith('/bookings') ? 'nav-link is-active' : 'nav-link'}
            >
              My trips
            </Link>

            <button
              type="button"
              className="theme-toggle"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={dark}
              onClick={toggleTheme}
            >
              {mounted && dark ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
              <span>{mounted ? (dark ? 'Light' : 'Dark') : 'Theme'}</span>
            </button>

            {!loading && user ? (
              <>
                <Link
                  href="/account"
                  className={pathname.startsWith('/account') ? 'nav-link is-active' : 'nav-link'}
                >
                  {user.email}
                </Link>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => logout()}>
                  Sign out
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
