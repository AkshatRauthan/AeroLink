export interface EmailTemplateOutput {
    subject: string;
    text: string;
    html: string;
}

export function bookingConfirmedTemplate(data: {
    bookingId: string;
    flightId: string;
    seatNo?: string;
    totalAmount?: number;
    currency?: string;
}): EmailTemplateOutput {
    const currency = data.currency || 'INR';
    const amount = data.totalAmount != null ? `${currency} ${data.totalAmount.toFixed(2)}` : 'Paid';
    const seat = data.seatNo || 'Assigned';

    const subject = `Booking Confirmed — ${data.bookingId.slice(0, 8).toUpperCase()}`;
    const text = [
        'Your AeroLink flight booking is confirmed!',
        '',
        `Booking ID: ${data.bookingId}`,
        `Flight ID: ${data.flightId}`,
        `Seat: ${seat}`,
        `Total Paid: ${amount}`,
        '',
        'Have a great flight with AeroLink!',
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px;">
        <h2 style="color: #0f766e; margin-top: 0;">Booking Confirmed ✈️</h2>
        <p>Your AeroLink flight reservation is confirmed.</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 8px 0; color: #6b7280;">Booking ID</td><td style="padding: 8px 0; font-weight: 600;">${data.bookingId}</td></tr>
          <tr><td style="padding: 8px 0; color: #6b7280;">Flight ID</td><td style="padding: 8px 0; font-weight: 600;">${data.flightId}</td></tr>
          <tr><td style="padding: 8px 0; color: #6b7280;">Seat</td><td style="padding: 8px 0; font-weight: 600;">${seat}</td></tr>
          <tr><td style="padding: 8px 0; color: #6b7280;">Total Paid</td><td style="padding: 8px 0; font-weight: 600;">${amount}</td></tr>
        </table>
        <p style="color: #6b7280; font-size: 13px;">Thank you for flying with AeroLink.</p>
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
