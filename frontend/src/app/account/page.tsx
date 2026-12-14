'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export default function AccountPage() {
  const { user, profile, loading, refreshMe } = useAuth();
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="skeleton" />;

  if (!user) {
    return (
      <div className="panel stack-md">
        <h1>Sign in to manage your account</h1>
        <Link href="/auth?next=/account" className="btn btn--primary">
          Sign in
        </Link>
      </div>
    );
  }

  async function handleRequestOtp() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await api.auth.requestEmailOtp();
      setOtpSent(true);
      setMessage(`6-digit verification code sent to ${user!.email} (valid ${Math.floor(res.expiresInSeconds / 60)} min).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.auth.verifyEmailOtp(otp);
      setVerified(true);
      setMessage('Email verified successfully.');
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-md" style={{ maxWidth: 680, margin: '0 auto' }}>
      <div className="page-head">
        <div>
          <span className="eyebrow">PASSENGER PROFILE &amp; SECURITY</span>
          <h1 className="page-title">Account</h1>
          <p className="page-sub">{user.email}</p>
        </div>
      </div>

      <div className="plate stack-sm">
        <div className="row-between">
          <span>User ID</span>
          <span>{user.id}</span>
        </div>
        <div className="row-between">
          <span>Email</span>
          <span>{user.email}</span>
        </div>
        <div className="row-between">
          <span>Phone</span>
          <span>{user.phoneNo}</span>
        </div>
        <div className="row-between">
          <span>Profile</span>
          <span>
            {profile ? `${profile.firstName} ${profile.lastName}` : 'Not completed yet'}
          </span>
        </div>
      </div>

      <section className="panel stack-md">
        <h2>Email verification</h2>
        <p>Verify your email address with a 6-digit OTP sent via AeroLink Mail.</p>

        {!verified && (
          <div className="filter-bar">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={handleRequestOtp}
            >
              {busy ? 'Sending...' : otpSent ? 'Resend verification code' : 'Send verification code'}
            </button>
          </div>
        )}

        {otpSent && !verified && (
          <form className="form-grid" onSubmit={handleConfirmOtp}>
            <div className="field">
              <label className="field-label" htmlFor="otp-input">
                6-digit OTP
              </label>
              <input
                id="otp-input"
                className="input"
                maxLength={6}
                pattern="\d{6}"
                placeholder="123456"
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              Confirm OTP
            </button>
          </form>
        )}

        {message && <p className="notice notice--success">{message}</p>}
        {error && <p className="notice notice--error">{error}</p>}
      </section>
    </div>
  );
}
