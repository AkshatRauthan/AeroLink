import { Logger } from '@aerolink/shared';
import { runTransaction } from '@aerolink/shared/db';
import {
    KafkaPublisher,
    KafkaTopics,
    RabbitMQPublisher,
    RebbitMQConfig,
} from '@aerolink/shared/messaging';
import { getAllBookingPrimaryPools } from '@root/infrastructure/db';
import { OutboxRepository, type OutboxRecord } from './outbox.repository';

async function dispatchOutboxEvent(record: OutboxRecord): Promise<void> {
    const flightId = typeof record.payload.flightId === 'string' ? record.payload.flightId : undefined;
    const envelope = {
        eventId: record.id,
        eventType: record.eventType,
        schemaVersion: 1,
        occurredAt: record.occurredAt.toISOString(),
        flightId,
        payload: {
            seatCount: 1,
            ...record.payload,
        },
    };

    // 1. Always publish lifecycle events to Kafka (feeds data-gen demand pricing)
    if (
        record.eventType === 'booking.confirmed' ||
        record.eventType === 'booking.cancelled' ||
        record.eventType === 'booking.expired'
    ) {
        await KafkaPublisher.publishToTopic(KafkaTopics.Topics.bookingEvents, envelope, flightId);
    }

    // 2. Publish notification-worthy events to RabbitMQ queues (for notification-service)
    if (record.eventType === 'booking.confirmed' || record.eventType === 'booking.reminder') {
        await RabbitMQPublisher.publishToQueue(RebbitMQConfig.Queues.bookingConfirmed, envelope);
    } else if (record.eventType === 'booking.cancelled' || record.eventType === 'booking.expired') {
        await RabbitMQPublisher.publishToQueue(RebbitMQConfig.Queues.bookingCancelled, envelope);
    }
}

export const OutboxPublisher = {
    async publishPendingBatch(): Promise<number> {
        const pools = getAllBookingPrimaryPools();
        let publishedCount = 0;

        for (const pool of pools) {
            await runTransaction(pool, async (trx) => {
                const pending = await OutboxRepository.claimPending(trx, 50);
                for (const record of pending) {
                    try {
                        await dispatchOutboxEvent(record);
                        await OutboxRepository.markPublished(trx, record.id);
                        publishedCount++;
                    } catch (err) {
                        const msg = err instanceof Error ? err.message : String(err);
                        await OutboxRepository.markFailedAttempt(trx, record.id, msg);
                        Logger.warn(`[booking-outbox] failed to publish ${record.eventType} (${record.id})`, {
                            message: msg,
                        });
                    }
                }
            });
        }

        return publishedCount;
    },
};
