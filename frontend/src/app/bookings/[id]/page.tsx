'use client';

import { Suspense, use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import type { BookingRecord, FlightRecord } from '@/lib/types';

function BookingDetailInner({ bookingId }: { bookingId: string }) {
  const params = useSearchParams();
  const flightId = params.get('flightId') || '';

  const [booking, setBooking] = useState<BookingRecord | null>(null);
  const [flight, setFlight] = useState<FlightRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    if (!flightId) {
      setError('Missing flightId query parameter.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [bk, fl] = await Promise.all([
        api.bookings.get(bookingId, flightId),
        api.flights.details(flightId).catch(() => null),
      ]);
      setBooking(bk);
      setFlight(fl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load booking');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [bookingId, flightId]);

  async function handleCancelOrRefund() {
    if (!booking) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const paymentId =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(`aerolink_payment_${booking.id}`)
          : null;

      if (booking.status === 'CONFIRMED' && paymentId) {
        await api.payments.refund(paymentId, booking.id);
        setMessage('Payment refunded and booking cancelled.');
      } else {
        await api.bookings.cancel(booking.id, booking.flightId);
        setMessage('Booking cancelled and seat released.');
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="skeleton" />;

  if (!booking) {
    return (
      <div className="stack-md">
        <p className="notice notice--error">{error || 'Booking not found.'}</p>
        <Link href="/bookings" className="btn btn--sm">
          Back to My trips
        </Link>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Booking {booking.id.slice(0, 8).toUpperCase()}</h1>
          <p className="page-sub">Status: {booking.status}</p>
        </div>
        <Link href="/bookings" className="btn btn--sm">
          All trips
        </Link>
      </div>

      {error && <p className="notice notice--error">{error}</p>}
      {message && <p className="notice notice--success">{message}</p>}

      <div className="plate stack-sm">
        <div className="row-between">
          <span>Status</span>
          <span className="figure">{booking.status}</span>
        </div>
        <div className="row-between">
          <span>Flight</span>
          <span>{flight ? flight.flightNumber : booking.flightId}</span>
        </div>
        {flight && (
          <div className="row-between">
            <span>Departure (UTC)</span>
            <span>{new Date(flight.scheduledDepartureUtc).toUTCString()}</span>
          </div>
        )}
        <div className="row-between">
          <span>Total paid / due</span>
          <span className="figure">INR {booking.totalAmount.toLocaleString()}</span>
        </div>
      </div>

      <div className="filter-bar">
        {booking.status === 'PENDING' && (
          <Link
            href={`/checkout/${booking.id}?flightId=${booking.flightId}`}
            className="btn btn--primary"
          >
            Complete payment
          </Link>
        )}
        {(booking.status === 'PENDING' || booking.status === 'CONFIRMED') && (
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={handleCancelOrRefund}
          >
            {busy
              ? 'Cancelling...'
              : booking.status === 'CONFIRMED'
                ? 'Cancel and refund booking'
                : 'Cancel hold'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<div className="skeleton" />}>
      <BookingDetailInner bookingId={id} />
    </Suspense>
  );
}
