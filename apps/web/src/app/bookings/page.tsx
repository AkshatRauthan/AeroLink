'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { BookingRecord, BookingStatus } from '@/lib/types';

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
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">My trips</h1>
          <p className="page-sub">Manage seat holds, confirmed tickets, and refunds.</p>
        </div>
        <Link href="/" className="btn btn--primary btn--sm">
          Book a flight
        </Link>
      </div>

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
          <p>No bookings found in this view.</p>
          <Link href="/" className="btn btn--primary btn--sm">
            Search flights
          </Link>
        </div>
      )}

      {!loading && bookings.length > 0 && (
        <div className="board-wrap">
          <table className="board-table">
            <thead>
              <tr>
                <th>Booking ID</th>
                <th>Flight</th>
                <th>Status</th>
                <th>Total</th>
                <th>Created</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((bk) => (
                <tr key={bk.id}>
                  <td>{bk.id.slice(0, 8).toUpperCase()}</td>
                  <td>{bk.flightId.slice(0, 8)}</td>
                  <td className="board-figure">{bk.status}</td>
                  <td>INR {bk.totalAmount.toLocaleString()}</td>
                  <td>{new Date(bk.createdAt).toLocaleString()}</td>
                  <td>
                    {bk.status === 'PENDING' ? (
                      <Link
                        href={`/checkout/${bk.id}?flightId=${bk.flightId}`}
                        className="btn btn--primary btn--sm"
                      >
                        Complete payment
                      </Link>
                    ) : (
                      <Link
                        href={`/bookings/${bk.id}?flightId=${bk.flightId}`}
                        className="btn btn--sm"
                      >
                        View details
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
