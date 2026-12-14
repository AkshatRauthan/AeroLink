export interface EmailTemplateOutput {
    subject: string;
    text: string;
    html: string;
}

export interface EmailSeatPassenger {
    seatNo: string;
    cabinClass?: string;
    passengerName?: string | null;
    passengerAge?: number | null;
    passengerGender?: string | null;
    passengerPhone?: string | null;
}

export function bookingConfirmedTemplate(data: {
    bookingId: string;
    flightId: string;
    seatNo?: string;
    seats?: EmailSeatPassenger[];
    totalAmount?: number;
    currency?: string;
}): EmailTemplateOutput {
    const currency = data.currency || 'INR';
    const amount = data.totalAmount != null ? `${currency} ${data.totalAmount.toFixed(2)}` : 'Paid';
    const seat =
        data.seats && data.seats.length > 0
            ? data.seats.map((s) => s.seatNo).join(', ')
            : data.seatNo || 'Assigned';
    const pnr = data.bookingId.slice(0, 8).toUpperCase();

    const passengerLines =
        data.seats && data.seats.length > 0
            ? data.seats.map(
                  (s, i) =>
                      `  ${i + 1}. Seat ${s.seatNo} (${s.cabinClass || 'ECONOMY'}) — ${s.passengerName || 'Passenger'}${s.passengerAge ? `, Age ${s.passengerAge}` : ''}${s.passengerPhone ? `, ${s.passengerPhone}` : ''}`,
              )
            : [`  Seat: ${seat}`];

    const subject = `E-Ticket & Booking Confirmed — PNR ${pnr}`;
    const text = [
        'Your AeroLink flight booking & seat tickets are confirmed!',
        '',
        `PNR / Booking ID: ${pnr} (${data.bookingId})`,
        `Flight ID: ${data.flightId}`,
        `Total Paid: ${amount}`,
        '',
        'Seat Tickets:',
        ...passengerLines,
        '',
        'Have a great flight with AeroLink!',
    ].join('\n');

    const passengerRowsHtml =
        data.seats && data.seats.length > 0
            ? data.seats
                  .map(
                      (s) => `
                  <tr>
                    <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; font-weight: 700; color: #1d4ed8;">${s.seatNo}</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e5e7eb;">${s.passengerName || 'Passenger'}${s.passengerAge ? ` (${s.passengerAge}${s.passengerGender ? `/${s.passengerGender[0]}` : ''})` : ''}</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; color: #4b5563;">${s.cabinClass || 'ECONOMY'}</td>
                    <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; color: #4b5563;">${s.passengerPhone || '—'}</td>
                  </tr>`,
                  )
                  .join('')
            : `<tr><td colspan="4" style="padding: 8px;">Seat: <strong>${seat}</strong></td></tr>`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; background: #ffffff;">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 16px;">
          <h2 style="color: #1d4ed8; margin: 0;">AeroLink E-Ticket ✈️</h2>
          <span style="background: #dbeafe; color: #1e40af; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700;">PNR ${pnr}</span>
        </div>
        <p style="color: #374151;">Your reservation and seat tickets are confirmed.</p>
        <table style="width: 100%; border-collapse: collapse; margin: 12px 0 18px;">
          <tr><td style="padding: 6px 0; color: #6b7280;">Booking ID</td><td style="padding: 6px 0; font-weight: 600;">${data.bookingId}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">Flight ID</td><td style="padding: 6px 0; font-weight: 600;">${data.flightId}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">Total Paid</td><td style="padding: 6px 0; font-weight: 700; color: #047857;">${amount}</td></tr>
        </table>
        <h3 style="margin: 16px 0 8px; font-size: 14px; color: #111827;">Passenger &amp; Seat Tickets</h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; border: 1px solid #e5e7eb;">
          <thead>
            <tr style="background: #f9fafb; text-align: left;">
              <th style="padding: 8px; border-bottom: 1px solid #e5e7eb;">Seat</th>
              <th style="padding: 8px; border-bottom: 1px solid #e5e7eb;">Passenger</th>
              <th style="padding: 8px; border-bottom: 1px solid #e5e7eb;">Cabin</th>
              <th style="padding: 8px; border-bottom: 1px solid #e5e7eb;">Phone</th>
            </tr>
          </thead>
          <tbody>${passengerRowsHtml}</tbody>
        </table>
        <p style="color: #6b7280; font-size: 12px; margin-top: 18px;">Present your PNR (${pnr}) at airport check-in. Thank you for flying with AeroLink.</p>
      </div>
    `;

    return { subject, text, html };
}

export function bookingReminderTemplate(data: {
    bookingId: string;
    flightId: string;
    seatNo?: string;
    seats?: EmailSeatPassenger[];
}): EmailTemplateOutput {
    const pnr = data.bookingId.slice(0, 8).toUpperCase();
    const seatList =
        data.seats && data.seats.length > 0
            ? data.seats.map((s) => s.seatNo).join(', ')
            : data.seatNo || 'Assigned';

    const subject = `Flight & Check-in Reminder — PNR ${pnr}`;
    const text = [
        `Reminder for your upcoming AeroLink flight (PNR ${pnr}).`,
        '',
        `Flight ID: ${data.flightId}`,
        `Assigned Seat(s): ${seatList}`,
        '',
        'Please arrive at the airport at least 2 hours prior to departure with a valid photo ID.',
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <h2 style="color: #1d4ed8; margin-top: 0;">Flight &amp; Check-in Reminder ⏰</h2>
        <p>Your AeroLink journey is coming up. Here are your trip details:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 8px 0; color: #6b7280;">PNR</td><td style="padding: 8px 0; font-weight: 700;">${pnr}</td></tr>
          <tr><td style="padding: 8px 0; color: #6b7280;">Flight ID</td><td style="padding: 8px 0; font-weight: 600;">${data.flightId}</td></tr>
          <tr><td style="padding: 8px 0; color: #6b7280;">Seat(s)</td><td style="padding: 8px 0; font-weight: 700; color: #1d4ed8;">${seatList}</td></tr>
        </table>
        <p style="color: #4b5563; font-size: 13px;">Arrive at the terminal 2 hours before departure and carry a valid government ID.</p>
      </div>
    `;

    return { subject, text, html };
}

export function bookingCancelledTemplate(data: {
    bookingId: string;
    flightId: string;
    seatNo?: string;
    eventType: string;
}): EmailTemplateOutput {
    const isExpired = data.eventType === 'booking.expired';
    const title = isExpired ? 'Booking Hold Expired' : 'Booking Cancelled';
    const reason = isExpired
        ? 'Your unpaid seat hold expired and the seat has been released.'
        : 'Your booking has been cancelled and the seat has been released.';

    const subject = `${title} — ${data.bookingId.slice(0, 8).toUpperCase()}`;
    const text = [
        `${title}`,
        '',
        reason,
        `Booking ID: ${data.bookingId}`,
        `Flight ID: ${data.flightId}`,
        ...(data.seatNo ? [`Seat: ${data.seatNo}`] : []),
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px;">
        <h2 style="color: #b91c1c; margin-top: 0;">${title}</h2>
        <p>${reason}</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 8px 0; color: #6b7280;">Booking ID</td><td style="padding: 8px 0; font-weight: 600;">${data.bookingId}</td></tr>
          <tr><td style="padding: 8px 0; color: #6b7280;">Flight ID</td><td style="padding: 8px 0; font-weight: 600;">${data.flightId}</td></tr>
          ${data.seatNo ? `<tr><td style="padding: 8px 0; color: #6b7280;">Seat</td><td style="padding: 8px 0; font-weight: 600;">${data.seatNo}</td></tr>` : ''}
        </table>
      </div>
    `;

    return { subject, text, html };
}

export function emailOtpTemplate(data: { otp: string; expiresMinutes: number }): EmailTemplateOutput {
    const subject = 'Verify your AeroLink email address';
    const text = [
        `Your AeroLink email verification code is: ${data.otp}`,
        '',
        `This code expires in ${data.expiresMinutes} minutes. Do not share it with anyone.`,
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px;">
        <h2 style="color: #1d4ed8; margin-top: 0;">Verify your email ✉️</h2>
        <p>Use the verification code below to verify your AeroLink email address:</p>
        <div style="font-size: 32px; font-weight: 700; letter-spacing: 6px; padding: 16px; background: #f3f4f6; text-align: center; border-radius: 8px; margin: 16px 0;">
          ${data.otp}
        </div>
        <p style="color: #6b7280; font-size: 13px;">This code expires in ${data.expiresMinutes} minutes.</p>
      </div>
    `;

    return { subject, text, html };
}
