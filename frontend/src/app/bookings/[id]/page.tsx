'use client';

import { Suspense, use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Plane,
  Printer,
  RotateCcw,
  Ticket,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { BookingJourneyBar } from '@/components/BookingJourneyBar';
import type { BookingRecord, FlightRecord } from '@/lib/types';

function BookingDetailInner({ bookingId }: { bookingId: string }) {
  const params = useSearchParams();
  const flightId = params.get('flightId') || '';
  const { user } = useAuth();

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

  const pnr = booking.id.slice(0, 6).toUpperCase();
  const depDate = flight ? new Date(flight.scheduledDepartureUtc) : null;
  const arrDate = flight ? new Date(flight.scheduledArrivalUtc) : null;

  return (
    <div className="stack-lg">
      {booking.status === 'CONFIRMED' && <BookingJourneyBar current="pass" />}
      <div className="page-head no-print">
        <div>
          <span className="eyebrow">
            <Ticket size={12} /> BOOKING RECORD · PNR {pnr}
          </span>
          <h1 className="page-title">Booking {booking.id.slice(0, 8).toUpperCase()}</h1>
          <p className="page-sub">Status: {booking.status}</p>
        </div>
        <div className="row-wrap" style={{ gap: 8 }}>
          {booking.status === 'CONFIRMED' && (
            <>
              <button
                type="button"
                className="btn btn--sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  setMessage('');
                  try {
                    await api.bookings.sendReminder(booking.id, booking.flightId);
                    setMessage('Flight & check-in reminder email queued.');
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Unable to queue reminder');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <span>Email Reminder</span>
              </button>
              <button type="button" className="btn btn--sm" onClick={() => window.print()}>
                <Printer size={14} />
                <span>Print Boarding Pass</span>
              </button>
            </>
          )}
          <Link href="/bookings" className="btn btn--sm">
            <ArrowLeft size={14} />
            <span>All trips</span>
          </Link>
        </div>
      </div>

      {error && <p className="notice notice--error no-print">{error}</p>}
      {message && <p className="notice notice--success no-print">{message}</p>}

      {booking.status === 'CONFIRMED' ? (
        <article className="boarding-pass" aria-label="Electronic Boarding Pass">
          <div className="boarding-pass-main">
            <div className="row-between">
              <div className="row-wrap" style={{ gap: 8 }}>
                <span className="brand-badge" style={{ width: 28, height: 28 }}>
                  <Plane size={14} />
                </span>
                <strong>AEROLINK BOARDING PASS</strong>
              </div>
              <span className="tag tag--ok">
                <CheckCircle2 size={12} /> CONFIRMED
              </span>
            </div>

            <div className="bp-route-row">
              <div>
                <span className="bp-label">FLIGHT</span>
                <div className="bp-big mono">{flight ? flight.flightNumber : 'AL-000'}</div>
              </div>
              <div className="bp-flight-line">
                <span className="bp-dot" />
                <span className="bp-dash" />
                <Plane size={18} />
                <span className="bp-dash" />
                <span className="bp-dot" />
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className="bp-label">PNR</span>
                <div className="bp-big mono">{pnr}</div>
              </div>
            </div>

            <div className="bp-meta-grid">
              <div>
                <span className="bp-label">PASSENGER</span>
                <strong>
                  {booking.seats?.[0]?.passengerName || user?.email || 'Verified Passenger'}
                </strong>
              </div>
              <div>
                <span className="bp-label">DEPARTURE (UTC)</span>
                <strong className="mono">
                  {depDate ? depDate.toUTCString().slice(0, 22) : '--'}
                </strong>
              </div>
              <div>
                <span className="bp-label">ARRIVAL (UTC)</span>
                <strong className="mono">
                  {arrDate ? arrDate.toUTCString().slice(0, 22) : '--'}
                </strong>
              </div>
              <div>
                <span className="bp-label">SEAT(S)</span>
                <strong className="mono">
                  {booking.seats && booking.seats.length > 0
                    ? booking.seats.map((s) => s.seatNo).join(', ')
                    : booking.seatId.slice(0, 8).toUpperCase()}
                </strong>
              </div>
              <div>
                <span className="bp-label">TOTAL PAID</span>
                <strong className="mono">INR {booking.totalAmount.toLocaleString()}</strong>
              </div>
            </div>
          </div>

          <div className="boarding-pass-stub">
            <span className="bp-label">E-TICKET STUB</span>
            <div className="bp-big mono">{pnr}</div>
            <div className="bp-meta-grid" style={{ gridTemplateColumns: '1fr', gap: 8 }}>
              <div>
                <span className="bp-label">FLIGHT</span>
                <strong className="mono">{flight?.flightNumber || booking.flightId.slice(0, 8)}</strong>
              </div>
              <div>
                <span className="bp-label">SEAT(S)</span>
                <strong className="mono">
                  {booking.seats && booking.seats.length > 0
                    ? booking.seats.map((s) => s.seatNo).join(', ')
                    : booking.seatId.slice(0, 8).toUpperCase()}
                </strong>
              </div>
            </div>
            <div className="bp-barcode" aria-hidden="true" />
            <span className="mono" style={{ fontSize: '0.68rem', opacity: 0.7 }}>
              {booking.id.slice(0, 18).toUpperCase()}
            </span>
          </div>
        </article>
      ) : (
        <div className="plate stack-sm">
          <div className="row-between">
            <span>Status</span>
            <span className="figure">{booking.status}</span>
          </div>
          <div className="row-between">
            <span>Flight</span>
            <span className="mono">{flight ? flight.flightNumber : booking.flightId}</span>
          </div>
          {depDate && (
            <div className="row-between">
              <span>Departure (UTC)</span>
              <span className="mono">{depDate.toUTCString()}</span>
            </div>
          )}
          <div className="row-between">
            <span>Total due</span>
            <span className="figure">INR {booking.totalAmount.toLocaleString()}</span>
          </div>
        </div>
      )}

      <div className="filter-bar no-print">
        {booking.status === 'PENDING' && (
          <Link
            href={`/checkout/${booking.id}?flightId=${booking.flightId}`}
            className="btn btn--primary"
          >
            <CreditCard size={15} />
            <span>Complete payment</span>
          </Link>
        )}
        {(booking.status === 'PENDING' || booking.status === 'CONFIRMED') && (
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={handleCancelOrRefund}
          >
            <RotateCcw size={15} />
            <span>
              {busy
                ? 'Cancelling...'
                : booking.status === 'CONFIRMED'
                  ? 'Cancel and refund booking'
                  : 'Cancel hold'}
            </span>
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
