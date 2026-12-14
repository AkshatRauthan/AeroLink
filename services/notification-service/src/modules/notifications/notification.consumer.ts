import crypto from 'crypto';
import { Logger } from '@aerolink/shared';
import { RebbitMQConfig, RabbitMQConsumer } from '@aerolink/shared/messaging';
import { getUser } from '@aerolink/shared/proto';
import { getAllNotificationPrimaryPools } from '@root/infrastructure/db';
import { sendEmail } from '../email/email.sender';
import {
    bookingCancelledTemplate,
    bookingConfirmedTemplate,
    bookingReminderTemplate,
    emailOtpTemplate,
    type EmailSeatPassenger,
    type EmailTemplateOutput,
} from '../email/email.templates';

interface OutboxEnvelope<T = Record<string, unknown>> {
    eventId?: string;
    eventType?: string;
    payload?: T;
}

function getPool() {
    const pools = getAllNotificationPrimaryPools();
    if (!pools.length) {
        throw new Error('No notification primary database pool configured');
    }
    return pools[0];
}

async function isAlreadySent(eventId: string): Promise<boolean> {
    const existing = await getPool()('notifications')
        .where({ event_id: eventId, status: 'SENT' })
        .first('id');
    return Boolean(existing);
}

async function recordNotification(entry: {
    eventId: string;
    eventType: string;
    userId: string;
    recipient: string;
    subject: string;
    status: 'SENT' | 'FAILED';
    providerMessageId?: string;
    errorMessage?: string;
}): Promise<void> {
    const db = getPool();
    await db('notifications')
        .insert({
            id: Buffer.from(crypto.randomUUID().replace(/-/g, ''), 'hex'),
            event_id: entry.eventId.slice(0, 64),
            event_type: entry.eventType.slice(0, 80),
            user_id: entry.userId.slice(0, 36),
            channel: 'EMAIL',
            recipient: entry.recipient.slice(0, 255),
            subject: entry.subject.slice(0, 255),
            status: entry.status,
            provider_message_id: entry.providerMessageId?.slice(0, 255) ?? null,
            error_message: entry.errorMessage?.slice(0, 500) ?? null,
        })
        .onConflict('event_id')
        .merge(['status', 'provider_message_id', 'error_message', 'recipient', 'subject']);
}

async function resolveRecipientEmail(payload: Record<string, unknown>): Promise<string | null> {
    if (typeof payload.email === 'string' && payload.email.trim()) {
        return payload.email.trim();
    }
    if (typeof payload.userId === 'string' && payload.userId.trim()) {
        const user = await getUser(payload.userId.trim());
        if (user?.email) {
            return user.email;
        }
    }
    return null;
}

async function processEmailEvent(
    raw: unknown,
    defaultEventType: string,
    buildTemplate: (payload: Record<string, unknown>, eventType: string) => EmailTemplateOutput,
): Promise<void> {
    const msg = (raw && typeof raw === 'object' ? raw : {}) as OutboxEnvelope<Record<string, unknown>>;
    const payload = (msg.payload && typeof msg.payload === 'object' ? msg.payload : msg) as Record<string, unknown>;
    const eventType = msg.eventType || defaultEventType;
    const eventId = msg.eventId || `${eventType}:${crypto.randomUUID()}`;
    const userId = typeof payload.userId === 'string' ? payload.userId : 'unknown';

    if (await isAlreadySent(eventId)) {
        Logger.debug(`[notification] skipping duplicate event ${eventId}`);
        return;
    }

    const recipient = await resolveRecipientEmail(payload);
    if (!recipient) {
        Logger.warn(`[notification] unable to resolve recipient email for event ${eventId} (${eventType})`);
        return;
    }

    const template = buildTemplate(payload, eventType);

    try {
        const { messageId } = await sendEmail({
            to: recipient,
            subject: template.subject,
            text: template.text,
            html: template.html,
        });

        await recordNotification({
            eventId,
            eventType,
            userId,
            recipient,
            subject: template.subject,
            status: 'SENT',
            providerMessageId: messageId,
        });
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await recordNotification({
            eventId,
            eventType,
            userId,
            recipient,
            subject: template.subject,
            status: 'FAILED',
            errorMessage,
        });
        throw error;
    }
}

export async function startNotificationConsumers(): Promise<void> {
    await RabbitMQConsumer.consumeQueue(RebbitMQConfig.Queues.bookingConfirmed, async (message) => {
        await processEmailEvent(message, 'booking.confirmed', (payload, eventType) => {
            const seats = Array.isArray(payload.seats)
                ? (payload.seats as EmailSeatPassenger[])
                : undefined;
            if (eventType === 'booking.reminder') {
                return bookingReminderTemplate({
                    bookingId: String(payload.bookingId ?? ''),
                    flightId: String(payload.flightId ?? ''),
                    seatNo: typeof payload.seatNo === 'string' ? payload.seatNo : undefined,
                    seats,
                });
            }
            return bookingConfirmedTemplate({
                bookingId: String(payload.bookingId ?? ''),
                flightId: String(payload.flightId ?? ''),
                seatNo: typeof payload.seatNo === 'string' ? payload.seatNo : undefined,
                seats,
                totalAmount: typeof payload.totalAmount === 'number' ? payload.totalAmount : undefined,
                currency: typeof payload.currency === 'string' ? payload.currency : undefined,
            });
        });
    });

    await RabbitMQConsumer.consumeQueue(RebbitMQConfig.Queues.bookingCancelled, async (message) => {
        await processEmailEvent(message, 'booking.cancelled', (payload, eventType) =>
            bookingCancelledTemplate({
                bookingId: String(payload.bookingId ?? ''),
                flightId: String(payload.flightId ?? ''),
                seatNo: typeof payload.seatNo === 'string' ? payload.seatNo : undefined,
                eventType,
            }),
        );
    });

    await RabbitMQConsumer.consumeQueue(RebbitMQConfig.Queues.authEmailOtp, async (message) => {
        await processEmailEvent(message, 'auth.email.otp', (payload) =>
            emailOtpTemplate({
                otp: String(payload.otp ?? ''),
                expiresMinutes: typeof payload.expiresMinutes === 'number' ? payload.expiresMinutes : 10,
            }),
        );
    });

    Logger.info('[notification] RabbitMQ consumers started (bookingConfirmed, bookingCancelled, authEmailOtp)');
}
