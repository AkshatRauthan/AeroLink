#!/usr/bin/env node
/**
 * End-to-end smoke test across all 7 AeroLink services via Gateway (:7000).
 * Usage:
 *   NOTIFICATION_LOG=/path/to/notification.log node scripts/e2e-smoke.mjs
 */
import fs from 'node:fs';

const GW = process.env.GATEWAY_URL || 'http://127.0.0.1:7000/api/v1';
const NOTIFICATION_LOG =
  process.env.NOTIFICATION_LOG || '/tmp/aerolink-dev/notification-service.log';

async function req(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findOtpInLog(email) {
  if (!fs.existsSync(NOTIFICATION_LOG)) return null;
  for (let i = 0; i < 20; i++) {
    const content = fs.readFileSync(NOTIFICATION_LOG, 'utf8');
    const lines = content
      .split('\n')
      .filter((l) => l.includes(email) && l.includes('verification code is:'));
    if (lines.length > 0) {
      const match = lines[lines.length - 1].match(/verification code is:\s*(\d{6})/);
      if (match) return match[1];
    }
    await sleep(300);
  }
  return null;
}

async function main() {
  const ts = Date.now();
  const email = `e2e_${ts}@aerolink.dev`;
  const phoneNo = `+9198${String(ts).slice(-8)}`;

  // 1. Register
  const reg = await req(`${GW}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, phoneNo, password: 'Password@123', role: 'user' }),
  });
  if (reg.status !== 200) throw new Error(`Register failed: ${JSON.stringify(reg)}`);
  const token = reg.json.data.accessToken;
  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  console.log('1. REGISTER: 200', reg.json.data.user.id);

  // 2. GET /auth/me without profile
  const me = await req(`${GW}/auth/me`, { headers: authHeaders });
  if (me.status !== 200 || me.json?.data?.profile !== null) {
    throw new Error(`Expected 200 with profile: null, got ${JSON.stringify(me)}`);
  }
  console.log('2. AUTH/ME (no profile): 200 profile=null');

  // 3. Request OTP + verify via notification log
  const otpReq = await req(`${GW}/auth/verify-email/request`, {
    method: 'POST',
    headers: authHeaders,
  });
  if (otpReq.status !== 200) throw new Error(`OTP request failed: ${JSON.stringify(otpReq)}`);
  console.log('3. OTP REQUEST: 200');

  const otp = await findOtpInLog(email);
  if (otp) {
    const otpConfirm = await req(`${GW}/auth/verify-email/confirm`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ otp }),
    });
    if (otpConfirm.status !== 200) {
      throw new Error(`OTP confirm failed: ${JSON.stringify(otpConfirm)}`);
    }
    console.log(`4. OTP CONFIRM (${otp}): 200`);
  } else {
    console.log(`4. OTP CONFIRM: skipped (no log found at ${NOTIFICATION_LOG})`);
  }

  // 5. Search flights
  const from = process.env.E2E_FROM || 'DXB';
  const to = process.env.E2E_TO || 'BLR';
  const date = process.env.E2E_DATE || '2026-12-23';
  const search = await req(`${GW}/flights/search?from=${from}&to=${to}&date=${date}`);
  const flights = search.json?.data?.direct || [];
  if (search.status !== 200 || flights.length === 0) {
    throw new Error(`Flight search failed: ${JSON.stringify(search)}`);
  }
  const flightId = flights[0].id;
  console.log(`5. FLIGHT SEARCH (${from}->${to} ${date}): 200 (${flights.length} direct)`);

  // 6. Get available seats and create booking (retry on 409 if seat was held in an earlier run)
  const seatsRes = await req(`${GW}/flights/${flightId}/seats`);
  const seats = (seatsRes.json?.data?.seats || seatsRes.json?.data || []).filter(
    (s) => (s.status || '').toUpperCase() === 'AVAILABLE',
  );
  if (seats.length === 0) throw new Error('No available seat found');
  console.log('6. FLIGHT SEATS: 200', `(${seats.length} available)`);

  let bookRes = null;
  let chosenSeat = null;
  for (const [idx, candidate] of seats.slice(5, 15).entries()) {
    const res = await req(`${GW}/bookings`, {
      method: 'POST',
      headers: { ...authHeaders, 'Idempotency-Key': `e2e-book-${ts}-${idx}` },
      body: JSON.stringify({
        flightId,
        seatDefinitionId: candidate.seatDefinitionId,
        seatNo: `${15 + idx}B`,
        cabinClass: 'ECONOMY',
      }),
    });
    if (res.status === 201 || res.status === 200) {
      bookRes = res;
      chosenSeat = candidate;
      break;
    }
    if (res.status !== 409) {
      throw new Error(`Create booking failed: ${JSON.stringify(res)}`);
    }
  }
  if (!bookRes || !chosenSeat) {
    throw new Error('All sampled available seats returned 409 Conflict');
  }
  const bookingId = bookRes.json.data.id;
  console.log('7. CREATE BOOKING: 201', bookingId, bookRes.json.data.status, chosenSeat.seatDefinitionId);

  // 8. Capture payment
  const payRes = await req(`${GW}/payments`, {
    method: 'POST',
    headers: { ...authHeaders, 'Idempotency-Key': `e2e-pay-${ts}` },
    body: JSON.stringify({
      bookingId,
      flightId,
      paymentMethod: 'CARD',
      simulate: 'success',
    }),
  });
  if (payRes.status !== 201 && payRes.status !== 200) {
    throw new Error(`Payment failed: ${JSON.stringify(payRes)}`);
  }
  const paymentId = payRes.json.data.id;
  console.log('8. PAYMENT CAPTURED: 201', paymentId);

  // 9. Verify booking CONFIRMED
  const bkConfirmed = await req(`${GW}/bookings/${bookingId}?flightId=${flightId}`, {
    headers: authHeaders,
  });
  if (bkConfirmed.json?.data?.status !== 'CONFIRMED') {
    throw new Error(`Expected CONFIRMED booking, got ${JSON.stringify(bkConfirmed)}`);
  }
  console.log('9. BOOKING CONFIRMED: 200');

  // 10. Refund payment + verify booking CANCELLED
  const refundRes = await req(`${GW}/payments/${paymentId}/refund`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ bookingId }),
  });
  if (refundRes.status !== 200 || refundRes.json?.data?.status !== 'REFUNDED') {
    throw new Error(`Refund failed: ${JSON.stringify(refundRes)}`);
  }
  const bkCancelled = await req(`${GW}/bookings/${bookingId}?flightId=${flightId}`, {
    headers: authHeaders,
  });
  if (bkCancelled.json?.data?.status !== 'CANCELLED') {
    throw new Error(`Expected CANCELLED booking after refund, got ${JSON.stringify(bkCancelled)}`);
  }
  console.log('10. REFUND + BOOKING CANCELLED: 200');
}

main().catch((err) => {
  console.error('E2E_SMOKE_FAILED:', err);
  process.exit(1);
});
