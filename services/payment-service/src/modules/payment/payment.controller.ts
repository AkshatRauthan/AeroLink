import { z } from 'zod';
import { StatusCodes } from 'http-status-codes';
import type { Request, Response, NextFunction } from 'express';
import { CustomError } from '@aerolink/shared';
import { PaymentService } from './payment.service';

const ProcessPaymentSchema = z.object({
    bookingId: z.string().uuid('invalid bookingId'),
    flightId: z.string().uuid('invalid flightId'),
    paymentMethod: z.string().trim().min(2).max(32).optional(),
    simulate: z.enum(['success', 'decline', 'timeout', 'flaky']).optional(),
    userId: z.string().uuid().optional(),
});

const RefundSchema = z.object({
    bookingId: z.string().uuid('invalid bookingId'),
    userId: z.string().uuid().optional(),
});

const PaymentIdParamsSchema = z.object({
    id: z.string().uuid('invalid payment id'),
});

function resolveUserId(req: Request, bodyUserId?: string): string {
    const headerUserId = req.headers['x-user-id'];
    const userId = typeof headerUserId === 'string' && headerUserId.trim() ? headerUserId.trim() : bodyUserId;
    if (!userId || !z.string().uuid().safeParse(userId).success) {
        throw new CustomError('Valid userId (x-user-id header) is required', StatusCodes.UNAUTHORIZED);
    }
    return userId;
}

export const PaymentController = {
    async process(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const idempotencyKey = req.headers['idempotency-key'];
            if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
                throw new CustomError('Idempotency-Key header is required', StatusCodes.BAD_REQUEST);
            }

            const parsed = ProcessPaymentSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new CustomError(parsed.error.errors[0]?.message ?? 'Invalid payment payload', StatusCodes.BAD_REQUEST);
            }

            const userId = resolveUserId(req, parsed.data.userId);
            const result = await PaymentService.processPayment({
                userId,
                bookingId: parsed.data.bookingId,
                flightId: parsed.data.flightId,
                paymentMethod: parsed.data.paymentMethod,
                simulate: parsed.data.simulate,
                idempotencyKey: idempotencyKey.trim(),
            });

            const statusCode = result.replayed
                ? StatusCodes.OK
                : result.payment.status === 'CAPTURED'
                  ? StatusCodes.CREATED
                  : StatusCodes.PAYMENT_REQUIRED;

            res.status(statusCode).json({
                success: result.payment.status === 'CAPTURED',
                replayed: result.replayed,
                bookingStatus: result.bookingStatus,
                data: result.payment,
            });
        } catch (err) {
            next(err);
        }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = PaymentIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid payment id', StatusCodes.BAD_REQUEST);
            }
            const bookingId = req.query.bookingId;
            if (typeof bookingId !== 'string' || !z.string().uuid().safeParse(bookingId).success) {
                throw new CustomError('bookingId query parameter is required', StatusCodes.BAD_REQUEST);
            }

            const payment = await PaymentService.getPayment(params.data.id, bookingId);
            res.status(StatusCodes.OK).json({ success: true, data: payment });
        } catch (err) {
            next(err);
        }
    },

    async refund(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = PaymentIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid payment id', StatusCodes.BAD_REQUEST);
            }
            const parsed = RefundSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new CustomError(parsed.error.errors[0]?.message ?? 'Invalid refund payload', StatusCodes.BAD_REQUEST);
            }

            const userId = resolveUserId(req, parsed.data.userId);
            const payment = await PaymentService.refundPayment(params.data.id, parsed.data.bookingId, userId);
            res.status(StatusCodes.OK).json({ success: true, data: payment });
        } catch (err) {
            next(err);
        }
    },
};
