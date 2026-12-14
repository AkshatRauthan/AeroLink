'use client';

import { Suspense, use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Lock,
  Plane,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { BookingJourneyBar } from '@/components/BookingJourneyBar';
import type {
  BookingRecord,
  FlightRecord,
  PaymentGatewayConfig,
  RazorpayOrderResponse,
} from '@/lib/types';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: unknown) => void) => void;
    };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function CheckoutInner({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const flightId = params.get('flightId') || '';
  const { user } = useAuth();

  const [booking, setBooking] = useState<BookingRecord | null>(null);
  const [flight, setFlight] = useState<FlightRecord | null>(null);
  const [gatewayConfig, setGatewayConfig] = useState<PaymentGatewayConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [rail, setRail] = useState<'razorpay' | 'simulated'>('razorpay');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD' | 'NETBANKING'>('UPI');
  const [simulate, setSimulate] = useState<'success' | 'decline' | 'timeout' | 'flaky'>('success');
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  // Dev Sandbox Razorpay Modal state (used when RAZORPAY_KEY_ID/SECRET are not set)
  const [devOrder, setDevOrder] = useState<RazorpayOrderResponse | null>(null);

  const [passengerForms, setPassengerForms] = useState<
    Array<{
      seatDefinitionId: string;
      seatNo: string;
      passengerName: string;
      passengerAge: string;
      passengerGender: string;
      passengerPhone: string;
      passengerEmail: string;
    }>
  >([]);

  useEffect(() => {
    if (!flightId) {
      setError('Missing flightId query parameter.');
      setLoading(false);
      return;
    }
    let active = true;
    Promise.all([
      api.bookings.get(bookingId, flightId),
      api.flights.details(flightId).catch(() => null),
      api.payments.config().catch(() => null),
    ])
      .then(([bk, fl, cfg]) => {
        if (!active) return;
        setBooking(bk);
        setFlight(fl);
        setGatewayConfig(cfg);
        const seatsList =
          bk.seats && bk.seats.length > 0
            ? bk.seats
            : [{ seatDefinitionId: bk.seatId, seatNo: 'Assigned' }];
        setPassengerForms(
          seatsList.map((s, idx) => ({
            seatDefinitionId: s.seatDefinitionId,
            seatNo: s.seatNo,
            passengerName: ('passengerName' in s && s.passengerName) || '',
            passengerAge:
              'passengerAge' in s && s.passengerAge != null ? String(s.passengerAge) : '',
            passengerGender: ('passengerGender' in s && s.passengerGender) || 'Male',
            passengerPhone:
              ('passengerPhone' in s && s.passengerPhone) || (idx === 0 ? user?.phoneNo || '' : ''),
            passengerEmail:
              ('passengerEmail' in s && s.passengerEmail) || (idx === 0 ? user?.email || '' : ''),
          })),
        );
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
      const diff = Math.max(
        0,
        Math.floor((new Date(booking.expiresAt!).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(diff);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [booking]);

  async function finalizeSuccess(paymentId: string) {
    if (!booking) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`aerolink_payment_${booking.id}`, paymentId);
    }
    router.push(`/bookings/${booking.id}?flightId=${booking.flightId}`);
  }

  async function savePassengersBeforePay(): Promise<boolean> {
    if (!booking || passengerForms.length === 0) return true;
    for (let i = 0; i < passengerForms.length; i++) {
      const p = passengerForms[i];
      if (!p.passengerName.trim() || p.passengerName.trim().length < 2) {
        setError(`Enter full name for Traveler ${i + 1} (Seat ${p.seatNo}).`);
        return false;
      }
      const age = Number(p.passengerAge);
      if (!Number.isInteger(age) || age < 1 || age > 120) {
        setError(`Enter a valid age (1–120) for Traveler ${i + 1} (Seat ${p.seatNo}).`);
        return false;
      }
      if (!p.passengerPhone.trim() || p.passengerPhone.trim().length < 6) {
        setError(`Enter mobile number for Traveler ${i + 1} (Seat ${p.seatNo}).`);
        return false;
      }
    }
    await api.bookings.updatePassengers(
      booking.id,
      booking.flightId,
      passengerForms.map((p) => ({
        seatDefinitionId: p.seatDefinitionId,
        passengerName: p.passengerName.trim(),
        passengerAge: Number(p.passengerAge),
        passengerGender: p.passengerGender,
        passengerPhone: p.passengerPhone.trim(),
        passengerEmail: p.passengerEmail.trim() || undefined,
      })),
    );
    return true;
  }

  async function handleRazorpayCheckout() {
    if (!booking) return;
    setSubmitting(true);
    setError('');
    try {
      const ok = await savePassengersBeforePay();
      if (!ok) {
        setSubmitting(false);
        return;
      }
      const order = await api.payments.createRazorpayOrder({
        bookingId: booking.id,
        flightId: booking.flightId,
      });

      if (order.isDevOrder) {
        setDevOrder(order);
        setSubmitting(false);
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Failed to load Razorpay Checkout SDK. Try Simulated Dev mode.');
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: 'AeroLink Airlines',
        description: `Flight ${flight?.flightNumber || booking.flightId.slice(0, 8)} · Booking ${booking.id.slice(0, 8).toUpperCase()}`,
        order_id: order.orderId,
        prefill: {
          email: user?.email || '',
          contact: user?.phoneNo || '',
        },
        theme: { color: '#1d4ed8' },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          setSubmitting(true);
          try {
            const verified = await api.payments.verifyRazorpay({
              bookingId: booking.id,
              flightId: booking.flightId,
              razorpayOrderId: resp.razorpay_order_id,
              razorpayPaymentId: resp.razorpay_payment_id,
              razorpaySignature: resp.razorpay_signature,
              isDevOrder: false,
            });
            if (verified.payment.status === 'CAPTURED') {
              await finalizeSuccess(verified.payment.id);
            } else {
              setError(verified.payment.failureReason || 'Razorpay verification failed.');
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Verification failed');
          } finally {
            setSubmitting(false);
          }
        },
        modal: {
          ondismiss: () => {
            setSubmitting(false);
          },
        },
      });

      rzp.on('payment.failed', (resp: unknown) => {
        const msg =
          typeof resp === 'object' && resp !== null && 'error' in resp
            ? String((resp as { error?: { description?: string } }).error?.description || 'Payment failed')
            : 'Razorpay payment failed';
        setError(msg);
        setSubmitting(false);
      });

      rzp.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initiate Razorpay checkout');
      setSubmitting(false);
    }
  }

  async function handleDevOrderComplete(shouldFail: boolean) {
    if (!booking || !devOrder) return;
    setSubmitting(true);
    setError('');
    try {
      const paymentId = `pay_dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const signature = shouldFail ? 'simulate_fail' : `dev_sig_${devOrder.orderId}`;
      const verified = await api.payments.verifyRazorpay({
        bookingId: booking.id,
        flightId: booking.flightId,
        razorpayOrderId: devOrder.orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
        isDevOrder: true,
      });
      setDevOrder(null);
      if (verified.payment.status === 'CAPTURED') {
        await finalizeSuccess(verified.payment.id);
      } else {
        setError(
          verified.payment.failureReason ||
            'Signature verification failed. Seat hold was automatically released.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dev verification failed');
      setDevOrder(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSimulatedPay(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    setSubmitting(true);
    setError('');
    try {
      const ok = await savePassengersBeforePay();
      if (!ok) {
        setSubmitting(false);
        return;
      }
      const res = await api.payments.process({
        bookingId: booking.id,
        flightId: booking.flightId,
        paymentMethod,
        simulate,
      });
      if (res.payment.status === 'CAPTURED') {
        await finalizeSuccess(res.payment.id);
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
      <div className="panel stack-md">
        <p className="notice notice--error">{error || 'Booking not found.'}</p>
        <Link href="/bookings" className="btn btn--sm">
          Go to My trips
        </Link>
      </div>
    );
  }

  const mm = secondsLeft != null ? String(Math.floor(secondsLeft / 60)).padStart(2, '0') : '--';
  const ss = secondsLeft != null ? String(secondsLeft % 60).padStart(2, '0') : '--';
  const isExpired = booking.status !== 'PENDING' || secondsLeft === 0;

  return (
    <div className="stack-lg">
      <BookingJourneyBar current="payment" backHref={`/flights/${booking.flightId}/seats`} />

      <div className="page-head">
        <div>
          <span className="eyebrow">
            <Lock size={12} /> SECURE CHECKOUT · IDEMPOTENT SAGA
          </span>
          <h1 className="page-title">Complete your booking</h1>
          <p className="page-sub">
            Reference <span className="mono">{booking.id.slice(0, 8).toUpperCase()}</span>
            {flight ? ` · Flight ${flight.flightNumber}` : ''}
          </p>
        </div>
        {booking.status === 'PENDING' && (
          <div className={`hold-badge ${secondsLeft != null && secondsLeft < 120 ? 'is-urgent' : ''}`}>
            <Clock size={16} />
            <span>Hold expires in</span>
            <strong className="mono">
              {mm}:{ss}
            </strong>
          </div>
        )}
      </div>

      {error && (
        <p className="notice notice--error" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertCircle size={16} />
          <span>{error}</span>
        </p>
      )}

      <div className="seat-workspace">
        <div className="stack-md">
          {passengerForms.length > 0 && (
            <div className="panel stack-md">
              <div className="row-between">
                <h2 style={{ margin: 0 }}>Traveler details</h2>
                <span className="muted-sm">{passengerForms.length} {passengerForms.length === 1 ? 'passenger' : 'passengers'}</span>
              </div>
              <div className="stack-md">
                {passengerForms.map((p, idx) => (
                  <div
                    key={p.seatDefinitionId}
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-subtle)',
                    }}
                    className="stack-sm"
                  >
                    <div className="row-between">
                      <strong>Traveler {idx + 1}</strong>
                      <span className="tag tag--info mono">Seat {p.seatNo}</span>
                    </div>
                    <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
                      <div className="field">
                        <label className="field-label" htmlFor={`p-name-${idx}`}>Full name *</label>
                        <input
                          id={`p-name-${idx}`}
                          className="input"
                          placeholder="e.g. Akshat Rauthan"
                          value={p.passengerName}
                          onChange={(e) =>
                            setPassengerForms((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, passengerName: e.target.value } : item)),
                            )
                          }
                          required
                        />
                      </div>
                      <div className="field">
                        <label className="field-label" htmlFor={`p-age-${idx}`}>Age *</label>
                        <input
                          id={`p-age-${idx}`}
                          type="number"
                          min={1}
                          max={120}
                          className="input"
                          placeholder="26"
                          value={p.passengerAge}
                          onChange={(e) =>
                            setPassengerForms((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, passengerAge: e.target.value } : item)),
                            )
                          }
                          required
                        />
                      </div>
                      <div className="field">
                        <label className="field-label" htmlFor={`p-gender-${idx}`}>Gender</label>
                        <select
                          id={`p-gender-${idx}`}
                          className="select"
                          value={p.passengerGender}
                          onChange={(e) =>
                            setPassengerForms((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, passengerGender: e.target.value } : item)),
                            )
                          }
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                      <div className="field">
                        <label className="field-label" htmlFor={`p-phone-${idx}`}>Mobile number *</label>
                        <input
                          id={`p-phone-${idx}`}
                          type="tel"
                          className="input"
                          placeholder="+919876543210"
                          value={p.passengerPhone}
                          onChange={(e) =>
                            setPassengerForms((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, passengerPhone: e.target.value } : item)),
                            )
                          }
                          required
                        />
                      </div>
                      <div className="field">
                        <label className="field-label" htmlFor={`p-email-${idx}`}>Email (optional)</label>
                        <input
                          id={`p-email-${idx}`}
                          type="email"
                          className="input"
                          placeholder="traveler@example.com"
                          value={p.passengerEmail}
                          onChange={(e) =>
                            setPassengerForms((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, passengerEmail: e.target.value } : item)),
                            )
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="panel stack-md">
          <div className="row-between">
            <h2 style={{ margin: 0 }}>Choose payment rail</h2>
            <span className="tag tag--info">
              {gatewayConfig?.razorpayConfigured ? 'Razorpay Live Test' : 'Dev Sandbox Ready'}
            </span>
          </div>

          <div className="rail-tabs">
            <button
              type="button"
              className={`rail-tab ${rail === 'razorpay' ? 'is-active' : ''}`}
              onClick={() => setRail('razorpay')}
            >
              <ShieldCheck size={16} />
              <div>
                <strong>Razorpay Checkout</strong>
                <span>UPI · Cards · Netbanking · Wallets</span>
              </div>
            </button>
            <button
              type="button"
              className={`rail-tab ${rail === 'simulated' ? 'is-active' : ''}`}
              onClick={() => setRail('simulated')}
            >
              <Sparkles size={16} />
              <div>
                <strong>Simulated Dev Gateway</strong>
                <span>Test decline, timeout &amp; flaky retries</span>
              </div>
            </button>
          </div>

          {rail === 'razorpay' ? (
            <div className="stack-md">
              <div className="razorpay-banner">
                <div className="row-wrap" style={{ gap: 10 }}>
                  <Wallet size={18} />
                  <div>
                    <strong>
                      {gatewayConfig?.razorpayConfigured
                        ? 'Razorpay Test Mode Connected'
                        : 'Razorpay Dev Sandbox Mode'}
                    </strong>
                    <p className="muted-sm" style={{ margin: 0 }}>
                      {gatewayConfig?.razorpayConfigured
                        ? 'Orders are created via Razorpay API and verified with HMAC-SHA256.'
                        : 'No RAZORPAY_KEY_ID configured — launches our interactive Razorpay Dev Sandbox modal with 2-step order + HMAC verification.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="method-pills">
                {(['UPI', 'CARD', 'NETBANKING'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`chip ${paymentMethod === m ? 'is-selected' : ''}`}
                    onClick={() => setPaymentMethod(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn btn--primary btn--lg"
                disabled={submitting || isExpired}
                onClick={handleRazorpayCheckout}
              >
                <CreditCard size={17} />
                <span>
                  {submitting
                    ? 'Creating Razorpay Order...'
                    : `Pay INR ${booking.totalAmount.toLocaleString()} with Razorpay`}
                </span>
              </button>
            </div>
          ) : (
            <form className="stack-md" onSubmit={handleSimulatedPay}>
              <div className="field">
                <label htmlFor="pay-method">Payment method</label>
                <select
                  id="pay-method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as 'UPI' | 'CARD' | 'NETBANKING')}
                >
                  <option value="CARD">Card (Visa / Mastercard / RuPay)</option>
                  <option value="UPI">UPI</option>
                  <option value="NETBANKING">NetBanking</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="sim-mode">Dev simulation outcome</label>
                <select
                  id="sim-mode"
                  value={simulate}
                  onChange={(e) =>
                    setSimulate(e.target.value as 'success' | 'decline' | 'timeout' | 'flaky')
                  }
                >
                  <option value="success">Success — capture &amp; confirm booking</option>
                  <option value="decline">Decline — compensate &amp; release seat</option>
                  <option value="timeout">Timeout — simulate gateway latency</option>
                  <option value="flaky">Flaky — 50% random failure</option>
                </select>
              </div>

              <button
                type="submit"
                className="btn btn--primary btn--lg"
                disabled={submitting || isExpired}
              >
                {submitting ? 'Processing...' : `Simulate INR ${booking.totalAmount.toLocaleString()}`}
              </button>
            </form>
          )}
          </div>
        </div>

        <aside className="plate stack-md">
          <div className="row-between">
            <span className="eyebrow" style={{ margin: 0 }}>
              <Plane size={12} /> FARE SUMMARY
            </span>
            <span className="tag tag--info">{booking.status}</span>
          </div>

          <div className="stack-sm">
            <div className="row-between">
              <span className="muted-sm">Flight</span>
              <strong>{flight ? flight.flightNumber : booking.flightId.slice(0, 8)}</strong>
            </div>
            {flight && (
              <div className="row-between">
                <span className="muted-sm">Departure</span>
                <span className="mono" style={{ fontSize: '0.82rem' }}>
                  {new Date(flight.scheduledDepartureUtc).toLocaleString()}
                </span>
              </div>
            )}
            <div className="row-between">
              <span className="muted-sm">Booking ID</span>
              <span className="mono">{booking.id.slice(0, 12)}</span>
            </div>
            {booking.seats && booking.seats.length > 0 && (
              <div className="row-between">
                <span className="muted-sm">
                  {booking.seats.length === 1 ? 'Seat' : `Seats (${booking.seats.length})`}
                </span>
                <strong className="mono" style={{ color: 'var(--brand-primary)' }}>
                  {booking.seats.map((s) => s.seatNo).join(', ')}
                </strong>
              </div>
            )}
            <div className="row-between">
              <span className="muted-sm">Seat Lock</span>
              <span>Active atomic hold</span>
            </div>
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '4px 0' }} />

          <div className="row-between">
            <span>Total due</span>
            <span className="figure">INR {booking.totalAmount.toLocaleString()}</span>
          </div>

          <p className="muted-sm" style={{ margin: 0 }}>
            Protected by idempotent Saga orchestration: if payment fails, your seat hold is automatically compensated.
          </p>
        </aside>
      </div>

      {devOrder && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rzp-dev-title">
          <div className="modal-card card stack-md">
            <div className="row-between">
              <div className="row-wrap" style={{ gap: 8 }}>
                <ShieldCheck size={18} color="#1d4ed8" />
                <h2 id="rzp-dev-title" style={{ margin: 0, fontSize: '1.05rem' }}>
                  Razorpay Dev Sandbox
                </h2>
              </div>
              <span className="tag tag--info">{paymentMethod}</span>
            </div>
            <div className="stack-xs">
              <div className="row-between">
                <span className="muted-sm">Order ID</span>
                <span className="mono">{devOrder.orderId}</span>
              </div>
              <div className="row-between">
                <span className="muted-sm">Amount</span>
                <strong className="mono">INR {(devOrder.amountPaise / 100).toLocaleString()}</strong>
              </div>
            </div>
            <p className="muted-sm" style={{ margin: 0 }}>
              Choose how the sandbox checkout should respond to test your backend signature verification &amp; Saga compensation:
            </p>
            <div className="row-wrap" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn--sm"
                disabled={submitting}
                onClick={() => setDevOrder(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger btn--sm"
                disabled={submitting}
                onClick={() => handleDevOrderComplete(true)}
              >
                Simulate Failure
              </button>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={submitting}
                onClick={() => handleDevOrderComplete(false)}
              >
                <CheckCircle2 size={14} />
                <span>Authorize &amp; Pay</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CheckoutPage({
  params,
}: {
  params: Promise<{ bookingId: string }>;
}) {
  const { bookingId } = use(params);
  return (
    <Suspense fallback={<div className="skeleton" />}>
      <CheckoutInner bookingId={bookingId} />
    </Suspense>
  );
}
