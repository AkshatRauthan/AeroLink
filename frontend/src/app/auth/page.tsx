'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

function AuthInner() {
  const router = useRouter();
  const params = useSearchParams();
  const nextUrl = params.get('next') || '/';
  const { login, register } = useAuth();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [phoneNo, setPhoneNo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'login') {
        await login({ email, password });
      } else {
        await register({ email, phoneNo, password });
      }
      router.push(nextUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-md" style={{ maxWidth: 480, margin: '24px auto' }}>
      <div className="page-head">
        <div>
          <span className="eyebrow">AEROLINK PASSENGER ACCESS</span>
          <h1 className="page-title">{mode === 'login' ? 'Sign in' : 'Create account'}</h1>
          <p className="page-sub">Access atomic seat holds, Razorpay checkout, and boarding passes.</p>
        </div>
      </div>

      <div className="filter-bar">
        <button
          type="button"
          className={mode === 'login' ? 'chip is-selected' : 'chip'}
          onClick={() => setMode('login')}
        >
          Sign in
        </button>
        <button
          type="button"
          className={mode === 'register' ? 'chip is-selected' : 'chip'}
          onClick={() => setMode('register')}
        >
          Register
        </button>
      </div>

      <form className="panel stack-md" onSubmit={handleSubmit}>
        <div className="field">
          <label className="field-label" htmlFor="auth-email">
            Email address
          </label>
          <input
            id="auth-email"
            type="email"
            className="input"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {mode === 'register' && (
          <div className="field">
            <label className="field-label" htmlFor="auth-phone">
              Phone number (with country code)
            </label>
            <input
              id="auth-phone"
              type="tel"
              className="input"
              required
              placeholder="+919876543210"
              value={phoneNo}
              onChange={(e) => setPhoneNo(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label className="field-label" htmlFor="auth-password">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            className="input"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        {error && <p className="notice notice--error">{error}</p>}

        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? 'Submitting...' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<div className="skeleton" />}>
      <AuthInner />
    </Suspense>
  );
}
