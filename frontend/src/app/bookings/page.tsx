'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CreditCard, Plane, Ticket } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { BookingRecord, BookingStatus } from '@/lib/types';

function badgeForStatus(status: BookingStatus): string {
  if (status === 'CONFIRMED') return 'tag tag--ok';
  if (status === 'PENDING' || status === 'PAYMENT_PROCESSING') return 'tag tag--warn';
  if (status === 'CANCELLED' || status === 'EXPIRED') return 'tag tag--danger';
  return 'tag tag--info';
}

export default function BookingsPage() {
  const { user, loading: authLoading } = useAuth();
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    api.bookings
      .list(statusFilter === 'ALL' ? undefined : statusFilter)
      .then((res) => {
        if (active) setBookings(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load bookings');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, authLoading, statusFilter]);

  const stats = useMemo(() => {
    const confirmed = bookings.filter((b) => b.status === 'CONFIRMED');
    const pending = bookings.filter((b) => b.status === 'PENDING');
    const spend = confirmed.reduce((acc, b) => acc + Number(b.totalAmount || 0), 0);
    return {
      total: bookings.length,
      confirmed: confirmed.length,
      pending: pending.length,
      spend,
    };
  }, [bookings]);

  if (!authLoading && !user) {
    return (
      <div className="panel stack-md">
        <h1>Sign in to view your trips</h1>
        <p>Your confirmed tickets, active seat holds, and cancellations live here.</p>
        <Link href="/auth?next=/bookings" className="btn btn--primary">
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <Ticket size={12} /> PASSENGER ITINERARIES
          </span>
          <h1 className="page-title">My trips</h1>
          <p className="page-sub">
            Manage seat holds, download boarding passes, and trigger instant refunds.
          </p>
        </div>
        <Link href="/" className="btn btn--primary btn--sm">
          <Plane size={14} />
          <span>Book a flight</span>
        </Link>
      </div>

      {!loading && bookings.length > 0 && (
        <div className="trip-stats-grid">
          <div className="panel stack-xs">
            <span className="muted-sm">Visible bookings</span>
            <strong className="mono" style={{ fontSize: '1.4rem' }}>
              {stats.total}
            </strong>
          </div>
          <div className="panel stack-xs">
            <span className="muted-sm">Confirmed tickets</span>
            <strong className="mono" style={{ fontSize: '1.4rem', color: 'var(--success)' }}>
              {stats.confirmed}
            </strong>
          </div>
          <div className="panel stack-xs">
            <span className="muted-sm">Active holds</span>
            <strong className="mono" style={{ fontSize: '1.4rem', color: 'var(--amber)' }}>
              {stats.pending}
            </strong>
          </div>
          <div className="panel stack-xs">
            <span className="muted-sm">Confirmed spend</span>
            <strong className="mono" style={{ fontSize: '1.4rem' }}>
              INR {stats.spend.toLocaleString()}
            </strong>
          </div>
        </div>
      )}

      <div className="filter-bar">
        {(['ALL', 'CONFIRMED', 'PENDING', 'CANCELLED', 'EXPIRED'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={statusFilter === s ? 'chip is-selected' : 'chip'}
            onClick={() => setStatusFilter(s)}
          >
            {s === 'ALL' ? 'All trips' : s.toLowerCase()}
          </button>
        ))}
      </div>

      {loading && <div className="skeleton" />}
      {error && <p className="notice notice--error">{error}</p>}

      {!loading && !error && bookings.length === 0 && (
        <div className="panel stack-sm">
          <p style={{ margin: 0 }}>No bookings found in this view.</p>
          <Link href="/" className="btn btn--primary btn--sm">
            Search flights
          </Link>
        </div>
      )}

      {!loading && bookings.length > 0 && (
        <div className="stack-sm">
          {bookings.map((b) => (
            <div key={b.id} className="panel row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div className="stack-xs">
                <div className="row-wrap" style={{ gap: 10 }}>
                  <strong className="mono">PNR {b.id.slice(0, 6).toUpperCase()}</strong>
                  <span className={badgeForStatus(b.status)}>{b.status}</span>
                </div>
                <p className="muted-sm" style={{ margin: 0 }}>
                  Flight <span className="mono">{b.flightId.slice(0, 8)}</span> ·{' '}
                  <strong className="mono">INR {b.totalAmount.toLocaleString()}</strong> ·{' '}
                  {new Date(b.createdAt).toLocaleDateString()}
                </p>
              </div>
              <div className="row-wrap" style={{ gap: 8 }}>
                {b.status === 'PENDING' && (
                  <Link
                    href={`/checkout/${b.id}?flightId=${b.flightId}`}
                    className="btn btn--primary btn--sm"
                  >
                    <CreditCard size={14} />
                    <span>Complete payment</span>
                  </Link>
                )}
                <Link href={`/bookings/${b.id}?flightId=${b.flightId}`} className="btn btn--sm">
                  <span>{b.status === 'CONFIRMED' ? 'Boarding pass' : 'View details'}</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
