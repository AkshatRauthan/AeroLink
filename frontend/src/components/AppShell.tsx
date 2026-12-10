'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner container">
          <Link href="/" className="wordmark">
            AeroLink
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
