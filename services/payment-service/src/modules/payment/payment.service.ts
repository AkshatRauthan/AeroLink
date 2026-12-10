import { randomUUID } from 'crypto';
import { StatusCodes } from 'http-status-codes';
import { CustomError, Logger } from '@aerolink/shared';
import { getPaymentReadDatabase, runPaymentShardTransaction } from '@root/infrastructure/db';
import { BookingClient } from './booking-client';
import { IdempotencyRepository } from './idempotency.repository';
import { SimulatedPaymentProvider } from './payment.provider';
import { PaymentRepository } from './payment.repository';
import type { PaymentRecord, ProcessPaymentInput } from './payment.types';

const provider = SimulatedPaymentProvider;

function isDuplicateEntryError(err: unknown): boolean {
    return typeof err === 'object' && err !== null && 'errno' in err && (err as { errno: number }).errno === 1062;
}

export const PaymentService = {
    async processPayment(input: ProcessPaymentInput): Promise<{
        payment: PaymentRecord;
        replayed: boolean;
        bookingStatus: 'CONFIRMED' | 'CANCELLED';
    }> {
        // 1. Check idempotency first so retries after booking confirmation/cancellation
        // still return the stored payment result instead of failing on booking.status.
        const existingIdempotency = await runPaymentShardTransaction(input.bookingId, async (trx) => {
            const { isNew, record } = await IdempotencyRepository.claimOrLock(
                trx,
                input.userId,
                input.idempotencyKey,
            );
            if (!isNew && record.status === 'COMPLETED' && record.responseBody) {
                return { payment: record.responseBody as unknown as PaymentRecord, replayed: true };
            }
            if (!isNew && record.status === 'PROCESSING') {
                throw new CustomError(
                    'A payment request with this Idempotency-Key is already in progress',
                    StatusCodes.CONFLICT,
                );
            }
            return null;
        });

        if (existingIdempotency) {
            return {
                payment: existingIdempotency.payment,
                replayed: true,
                bookingStatus: existingIdempotency.payment.status === 'CAPTURED' ? 'CONFIRMED' : 'CANCELLED',
            };
        }

        // 2. Fetch authoritative booking state from booking-service (never trust client amounts)
        const booking = await BookingClient.getBooking(input.bookingId, input.flightId);
        if (booking.userId !== input.userId) {
            throw new CustomError('Booking does not belong to this user', StatusCodes.FORBIDDEN);
        }
        if (booking.status !== 'PENDING') {
            throw new CustomError(`Booking is already in status ${booking.status}`, StatusCodes.CONFLICT);
        }
        if (booking.expiresAt && new Date(booking.expiresAt) <= new Date()) {
            throw new CustomError('Booking hold has expired', StatusCodes.CONFLICT);
        }

        // 3. Phase 1 Tx: create PROCESSING payment row
        let phase1: { payment: PaymentRecord };
        try {
            phase1 = await runPaymentShardTransaction(input.bookingId, async (trx) => {
                const created = await PaymentRepository.createProcessing(trx, {
                    id: randomUUID(),
                    bookingId: input.bookingId,
                    flightId: input.flightId,
                    userId: input.userId,
                    amount: booking.totalAmount,
                    currency: 'INR',
                    provider: provider.name,
                });

                return { payment: created };
            });
        } catch (err) {
            if (isDuplicateEntryError(err)) {
                throw new CustomError(
                    `Booking ${input.bookingId} already has an active or captured payment`,
                    StatusCodes.CONFLICT,
                );
            }
            throw err;
        }

        // 3. Call payment provider OUTSIDE any DB transaction
        const chargeResult = await provider.charge({
            paymentId: phase1.payment.id,
            bookingId: input.bookingId,
            amount: booking.totalAmount,
            currency: 'INR',
            paymentMethod: input.paymentMethod ?? 'CARD',
            simulate: input.simulate,
        });

        const nextStatus = chargeResult.success ? 'CAPTURED' : 'FAILED';

        // 4. Phase 2 Tx: finalize payment status + idempotency response
        const finalized = await runPaymentShardTransaction(input.bookingId, async (trx) => {
            const updated = await PaymentRepository.finalizeStatus(trx, {
                paymentId: phase1.payment.id,
                status: nextStatus,
                providerRef: chargeResult.providerRef,
                failureReason: chargeResult.failureReason ?? null,
                attemptNo: 2,
            });

            await IdempotencyRepository.markCompleted(
                trx,
                input.userId,
                input.idempotencyKey,
                updated.id,
                updated as unknown as Record<string, unknown>,
            );

            return updated;
        });

        // 5. Saga step: confirm booking on capture, or compensate (release seat) on failure
        if (finalized.status === 'CAPTURED') {
            await BookingClient.confirmBooking(input.bookingId, input.flightId);
            return { payment: finalized, replayed: false, bookingStatus: 'CONFIRMED' };
        }

        try {
            await BookingClient.cancelBooking(input.bookingId, input.flightId, input.userId);
        } catch (compErr) {
            Logger.error(`[payment-saga] compensation cancelBooking failed for ${input.bookingId}`, {
                message: compErr instanceof Error ? compErr.message : String(compErr),
            });
        }

        return { payment: finalized, replayed: false, bookingStatus: 'CANCELLED' };
    },

    async getPayment(paymentId: string, bookingId: string): Promise<PaymentRecord> {
        const db = getPaymentReadDatabase(bookingId);
        const payment = await PaymentRepository.findById(db, paymentId);
        if (!payment) {
            throw new CustomError(`Payment ${paymentId} not found`, StatusCodes.NOT_FOUND);
        }
        return payment;
    },

    async refundPayment(paymentId: string, bookingId: string, userId: string): Promise<PaymentRecord> {
        const existing = await PaymentService.getPayment(paymentId, bookingId);
        if (existing.userId !== userId) {
            throw new CustomError('Forbidden', StatusCodes.FORBIDDEN);
        }
        if (existing.status === 'REFUNDED') {
            return existing;
        }
        if (existing.status !== 'CAPTURED') {
            throw new CustomError(
                `Cannot refund payment in status ${existing.status}`,
                StatusCodes.CONFLICT,
            );
        }

        const refundRes = await provider.refund({
            paymentId: existing.id,
            providerRef: existing.providerRef,
            amount: existing.amount,
            currency: existing.currency,
        });

        const refunded = await runPaymentShardTransaction(bookingId, async (trx) => {
            const locked = await PaymentRepository.findById(trx, paymentId, true);
            if (!locked) {
                throw new CustomError(`Payment ${paymentId} not found`, StatusCodes.NOT_FOUND);
            }
            if (locked.status === 'REFUNDED') {
                return locked;
            }
            return PaymentRepository.finalizeStatus(trx, {
                paymentId: locked.id,
                status: 'REFUNDED',
                providerRef: refundRes.refundRef,
                attemptNo: 3,
            });
        });

        try {
            await BookingClient.cancelBooking(bookingId, existing.flightId, userId);
        } catch (cancelErr) {
            Logger.warn(`[payment-refund] cancelBooking skipped or failed for ${bookingId}`, {
                message: cancelErr instanceof Error ? cancelErr.message : String(cancelErr),
            });
        }

        return refunded;
    },
};
