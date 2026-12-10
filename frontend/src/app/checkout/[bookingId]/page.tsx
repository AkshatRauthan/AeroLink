'use client';

import { Suspense, use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import type { BookingRecord } from '@/lib/types';

function CheckoutInner({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const flightId = params.get('flightId') || '';

  const [booking, setBooking] = useState<BookingRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState('CARD');
  const [simulate, setSimulate] = useState<'success' | 'decline' | 'timeout' | 'flaky'>('success');
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!flightId) {
      setError('Missing flightId query parameter.');
      setLoading(false);
      return;
    }
    let active = true;
    api.bookings
      .get(bookingId, flightId)
      .then((res) => {
        if (active) setBooking(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load booking');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookingId, flightId]);

  useEffect(() => {
    if (!booking?.expiresAt || booking.status !== 'PENDING') return;
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(booking.expiresAt!).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [booking]);

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await api.payments.process({
        bookingId: booking.id,
        flightId: booking.flightId,
        paymentMethod,
        simulate,
      });
      if (res.payment.status === 'CAPTURED') {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(`aerolink_payment_${booking.id}`, res.payment.id);
        }
        router.push(`/bookings/${booking.id}?flightId=${booking.flightId}`);
      } else {
        setError(res.payment.failureReason || 'Payment failed. Try again or pick another seat.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment processing failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="skeleton" />;

  if (!booking) {
    return (
      <div className="stack-md">
        <p className="notice notice--error">{error || 'Booking not found.'}</p>
        <Link href="/bookings" className="btn btn--sm">
          Go to My trips
        </Link>
      </div>
    );
  }

  const mm = secondsLeft != null ? String(Math.floor(secondsLeft / 60)).padStart(2, '0') : '--';
  const ss = secondsLeft != null ? String(secondsLeft % 60).padStart(2, '0') : '--';

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Checkout</h1>
          <p className="page-sub">Booking {booking.id}</p>
        </div>
        {booking.status === 'PENDING' && (
          <div className="plate" style={{ padding: '12px 16px' }}>
            <span>Hold expires in </span>
            <span className="figure">
              {mm}:{ss}
            </span>
          </div>
        )}
      </div>

      {error && <p className="notice notice--error">{error}</p>}

      <div className="seat-workspace">
        <form className="panel stack-md" onSubmit={handlePay}>
          <h2>Payment details</h2>
          <div className="field">
            <label className="field-label" htmlFor="pay-method">
              Payment method
            </label>
            <select
              id="pay-method"
              className="select"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option value="CARD">Credit / Debit Card</option>
              <option value="UPI">UPI</option>
              <option value="NETBANKING">Netbanking</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="pay-sim">
              Simulated gateway mode
            </label>
            <select
              id="pay-sim"
              className="select"
              value={simulate}
              onChange={(e) => setSimulate(e.target.value as typeof simulate)}
            >
              <option value="success">Success (Capture payment)</option>
              <option value="decline">Decline (Card declined)</option>
              <option value="timeout">Timeout (Gateway timeout)</option>
              <option value="flaky">Flaky (50% fail simulation)</option>
            </select>
          </div>

          <button
            type="submit"
            className="btn btn--primary"
            disabled={submitting || booking.status !== 'PENDING'}
          >
            {submitting
              ? 'Processing payment...'
              : booking.status === 'CONFIRMED'
                ? 'Already confirmed'
                : `Pay INR ${booking.totalAmount.toLocaleString()}`}
          </button>
        </form>

        <aside className="plate stack-sm">
          <h2>Order summary</h2>
          <div className="row-between">
            <span>Status</span>
            <span className="figure">{booking.status}</span>
          </div>
          <div className="row-between">
            <span>Flight ID</span>
            <span>{booking.flightId.slice(0, 8)}</span>
          </div>
          <div className="row-between">
            <span>Amount due</span>
            <span className="figure">INR {booking.totalAmount.toLocaleString()}</span>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function CheckoutPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = use(params);
  return (
    <Suspense fallback={<div className="skeleton" />}>
      <CheckoutInner bookingId={bookingId} />
    </Suspense>
  );
}
