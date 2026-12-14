import { z } from 'zod';
import { StatusCodes } from 'http-status-codes';
import type { Request, Response, NextFunction } from 'express';
import { CustomError, Logger } from '@aerolink/shared';
import { RazorpayProvider } from './payment.provider';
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

const RazorpayOrderSchema = z.object({
    bookingId: z.string().uuid('invalid bookingId'),
    flightId: z.string().uuid('invalid flightId'),
    userId: z.string().uuid().optional(),
});

const RazorpayVerifySchema = z.object({
    bookingId: z.string().uuid('invalid bookingId'),
    flightId: z.string().uuid('invalid flightId'),
    razorpayOrderId: z.string().min(3, 'razorpayOrderId is required'),
    razorpayPaymentId: z.string().min(3, 'razorpayPaymentId is required'),
    razorpaySignature: z.string().min(3, 'razorpaySignature is required'),
    isDevOrder: z.boolean().optional(),
    userId: z.string().uuid().optional(),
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

    async config(_req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            res.status(StatusCodes.OK).json({
                success: true,
                data: PaymentService.getPublicConfig(),
            });
        } catch (err) {
            next(err);
        }
    },

    async createRazorpayOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const parsed = RazorpayOrderSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new CustomError(
                    parsed.error.errors[0]?.message ?? 'Invalid Razorpay order payload',
                    StatusCodes.BAD_REQUEST,
                );
            }
            const userId = resolveUserId(req, parsed.data.userId);
            const order = await PaymentService.createRazorpayOrder({
                userId,
                bookingId: parsed.data.bookingId,
                flightId: parsed.data.flightId,
            });
            res.status(StatusCodes.CREATED).json({ success: true, data: order });
        } catch (err) {
            next(err);
        }
    },

    async verifyRazorpayPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const idempotencyKey = req.headers['idempotency-key'];
            if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
                throw new CustomError('Idempotency-Key header is required', StatusCodes.BAD_REQUEST);
            }
            const parsed = RazorpayVerifySchema.safeParse(req.body);
            if (!parsed.success) {
                throw new CustomError(
                    parsed.error.errors[0]?.message ?? 'Invalid Razorpay verify payload',
                    StatusCodes.BAD_REQUEST,
                );
            }
            const userId = resolveUserId(req, parsed.data.userId);
            const result = await PaymentService.verifyRazorpayPayment({
                userId,
                bookingId: parsed.data.bookingId,
                flightId: parsed.data.flightId,
                razorpayOrderId: parsed.data.razorpayOrderId,
                razorpayPaymentId: parsed.data.razorpayPaymentId,
                razorpaySignature: parsed.data.razorpaySignature,
                isDevOrder: parsed.data.isDevOrder,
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

    async razorpayWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sigHeader = req.headers['x-razorpay-signature'];
            const signature = typeof sigHeader === 'string' ? sigHeader : undefined;
            const rawBody =
                typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});

            if (!RazorpayProvider.verifyWebhookSignature(rawBody, signature)) {
                throw new CustomError('Invalid Razorpay webhook signature', StatusCodes.UNAUTHORIZED);
            }

            const event = (req.body ?? {}) as { event?: string; payload?: unknown };
            Logger.info(`[razorpay-webhook] verified event=${event.event ?? 'unknown'}`);
            res.status(StatusCodes.OK).json({ received: true });
        } catch (err) {
            next(err);
        }
    },
};
