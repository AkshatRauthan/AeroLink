'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, CalendarClock, Database, Globe2, KeyRound, Lock, Moon, ShieldCheck, Sun, UploadCloud, X } from 'lucide-react';
import { AdminModeProvider, useAdminMode } from '@/lib/admin-mode';

const NAV_ITEMS = [
  { href: '/', label: 'Telemetry & Controls', icon: Activity },
  { href: '/globe', label: 'Live Globe', icon: Globe2 },
  { href: '/schedules', label: 'Schedules & Flights', icon: CalendarClock },
  { href: '/catalog', label: 'Reference Catalog', icon: Database },
  { href: '/bulk', label: 'Bulk Import', icon: UploadCloud },
];

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  return (
    <AdminModeProvider>
      <ConsoleShellInner>{children}</ConsoleShellInner>
    </AdminModeProvider>
  );
}

function ConsoleShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [dark, setDark] = useState(true);
  const [mounted, setMounted] = useState(false);
  const { isAdmin, login, logout } = useAdminMode();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  async function handleAdminButtonClick() {
    if (isAdmin) {
      await logout();
      return;
    }
    setAuthError('');
    setAdminKeyInput('');
    setShowAuthModal(true);
  }

  async function handleUnlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adminKeyInput.trim()) {
      setAuthError('Enter the admin key');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    const res = await login(adminKeyInput);
    setAuthBusy(false);
    if (!res.ok) {
      setAuthError(res.error || 'Invalid admin key');
      return;
    }
    setAdminKeyInput('');
    setShowAuthModal(false);
  }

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
              className={`theme-toggle ${isAdmin ? 'is-admin-active' : ''}`}
              aria-label={isAdmin ? 'Lock and return to Monitor-only mode' : 'Unlock Admin mode'}
              aria-pressed={isAdmin}
              onClick={handleAdminButtonClick}
              title={isAdmin ? 'Admin Mode ON — click to lock' : 'Monitor Only — click to authenticate for Admin Mode'}
            >
              {isAdmin ? (
                <ShieldCheck size={14} aria-hidden="true" />
              ) : (
                <Lock size={14} aria-hidden="true" />
              )}
              <span>{isAdmin ? 'Admin' : 'Monitor'}</span>
            </button>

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

      {showAuthModal && (
        <div
          className="admin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-auth-title"
          onClick={() => !authBusy && setShowAuthModal(false)}
        >
          <div className="admin-modal-card card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: '0.75rem' }}>
              <div className="row-wrap" style={{ gap: '0.5rem' }}>
                <KeyRound size={16} aria-hidden="true" />
                <h2 id="admin-auth-title" style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
                  Authenticate Admin Mode
                </h2>
              </div>
              <button
                type="button"
                className="btn btn--xs"
                onClick={() => setShowAuthModal(false)}
                disabled={authBusy}
                aria-label="Close modal"
              >
                <X size={14} />
              </button>
            </div>
            <p className="muted-sm" style={{ marginBottom: '0.85rem' }}>
              Enter the <code>DATAGEN_ADMIN_KEY</code> to unlock write controls, scenario overrides, schedule materialization, and bulk imports.
            </p>
            <form onSubmit={handleUnlockSubmit} className="stack-sm">
              <input
                type="password"
                className="input"
                placeholder="Admin key..."
                value={adminKeyInput}
                onChange={(e) => setAdminKeyInput(e.target.value)}
                autoFocus
                disabled={authBusy}
              />
              {authError && <p className="notice notice--error">{authError}</p>}
              <div className="row-wrap" style={{ justifyContent: 'flex-end', marginTop: '0.25rem' }}>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setShowAuthModal(false)}
                  disabled={authBusy}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary btn--sm" disabled={authBusy}>
                  {authBusy ? 'Verifying...' : 'Unlock Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
