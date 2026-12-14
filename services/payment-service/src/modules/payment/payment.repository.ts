import { randomUUID } from 'crypto';
import type { Knex } from 'knex';
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { AttemptStatus, PaymentRecord, PaymentStatus } from './payment.types';

const PAYMENTS_TABLE = 'payments';
const ATTEMPTS_TABLE = 'payment_attempts';

interface PaymentRow {
    id: Buffer;
    booking_id: string;
    flight_id: string;
    user_id: Buffer;
    amount: string | number;
    currency: string;
    status: PaymentStatus;
    provider: string;
    provider_ref: string | null;
    failure_reason: string | null;
    created_at: Date;
    updated_at: Date;
}

function toPaymentRecord(row: PaymentRow): PaymentRecord {
    return {
        id: binaryToUuid(row.id),
        bookingId: row.booking_id,
        flightId: row.flight_id,
        userId: binaryToUuid(row.user_id),
        amount: Number(row.amount),
        currency: row.currency,
        status: row.status,
        provider: row.provider,
        providerRef: row.provider_ref,
        failureReason: row.failure_reason,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

export const PaymentRepository = {
    async createProcessing(
        trx: Knex.Transaction,
        input: {
            id: string;
            bookingId: string;
            flightId: string;
            userId: string;
            amount: number;
            currency: string;
            provider: string;
        },
    ): Promise<PaymentRecord> {
        const idBin = uuidToBinary(input.id);
        await trx(PAYMENTS_TABLE).insert({
            id: idBin,
            booking_id: input.bookingId,
            flight_id: input.flightId,
            user_id: uuidToBinary(input.userId),
            amount: input.amount,
            currency: input.currency,
            status: 'PROCESSING',
            provider: input.provider,
        });

        await PaymentRepository.recordAttempt(trx, {
            paymentId: input.id,
            attemptNo: 1,
            status: 'PROCESSING',
        });

        const row = await trx<PaymentRow>(PAYMENTS_TABLE).where({ id: idBin }).first();
        return toPaymentRecord(row!);
    },

    async recordAttempt(
        trx: Knex.Transaction,
        input: {
            paymentId: string;
            attemptNo: number;
            status: AttemptStatus;
            providerRef?: string | null;
            errorMessage?: string | null;
        },
    ): Promise<void> {
        await trx(ATTEMPTS_TABLE).insert({
            id: uuidToBinary(randomUUID()),
            payment_id: uuidToBinary(input.paymentId),
            attempt_no: input.attemptNo,
            status: input.status,
            provider_ref: input.providerRef ?? null,
            error_message: input.errorMessage ?? null,
        });
    },

    async finalizeStatus(
        trx: Knex.Transaction,
        input: {
            paymentId: string;
            status: PaymentStatus;
            providerRef: string | null;
            failureReason?: string | null;
            attemptNo: number;
        },
    ): Promise<PaymentRecord> {
        const idBin = uuidToBinary(input.paymentId);
        await trx(PAYMENTS_TABLE)
            .where({ id: idBin })
            .update({
                status: input.status,
                provider_ref: input.providerRef,
                failure_reason: input.failureReason ?? null,
                updated_at: trx.fn.now(),
            });

        if (input.status === 'CAPTURED' || input.status === 'FAILED' || input.status === 'REFUNDED') {
            await PaymentRepository.recordAttempt(trx, {
                paymentId: input.paymentId,
                attemptNo: input.attemptNo,
                status: input.status,
                providerRef: input.providerRef,
                errorMessage: input.failureReason ?? null,
            });
        }

        const row = await trx<PaymentRow>(PAYMENTS_TABLE).where({ id: idBin }).first();
        return toPaymentRecord(row!);
    },

    async findById(db: Knex | Knex.Transaction, paymentId: string, forUpdate = false): Promise<PaymentRecord | null> {
        const query = db<PaymentRow>(PAYMENTS_TABLE).where({ id: uuidToBinary(paymentId) });
        if (forUpdate) query.forUpdate();
        const row = await query.first();
        return row ? toPaymentRecord(row) : null;
    },
};
