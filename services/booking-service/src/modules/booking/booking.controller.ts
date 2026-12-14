import { z } from 'zod';
import { StatusCodes } from 'http-status-codes';
import type { Request, Response, NextFunction } from 'express';
import { CustomError } from '@aerolink/shared';
import { BookingService } from './booking.service';

const SeatSelectionSchema = z.object({
    seatDefinitionId: z.string().uuid('invalid seatDefinitionId'),
    seatNo: z.string().trim().min(2).max(8),
    cabinClass: z.enum(['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST']).optional(),
});

const CreateBookingSchema = z
    .object({
        flightId: z.string().uuid('invalid flightId'),
        seatDefinitionId: z.string().uuid('invalid seatDefinitionId').optional(),
        seatNo: z.string().trim().min(2).max(8).optional(),
        cabinClass: z.enum(['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST']).optional(),
        seats: z.array(SeatSelectionSchema).min(1).max(6).optional(),
        userId: z.string().uuid().optional(),
    })
    .refine(
        (d) => (d.seats && d.seats.length > 0) || (d.seatDefinitionId && d.seatNo),
        { message: 'Provide either seats[] or seatDefinitionId and seatNo' },
    );

const FlightIdBodySchema = z.object({
    flightId: z.string().uuid('invalid flightId'),
    userId: z.string().uuid().optional(),
});

const UpdatePassengersSchema = z.object({
    flightId: z.string().uuid('invalid flightId'),
    userId: z.string().uuid().optional(),
    passengers: z
        .array(
            z.object({
                seatDefinitionId: z.string().uuid('invalid seatDefinitionId'),
                passengerName: z.string().trim().min(2, 'Passenger name is required').max(120),
                passengerAge: z.number().int().min(1).max(120),
                passengerGender: z.string().trim().max(24).optional(),
                passengerPhone: z.string().trim().min(6, 'Phone number is required').max(32),
                passengerEmail: z.string().trim().email().optional().or(z.literal('')),
            }),
        )
        .min(1)
        .max(6),
});

const BookingIdParamsSchema = z.object({
    id: z.string().uuid('invalid booking id'),
});

function resolveUserId(req: Request, bodyUserId?: string): string {
    const headerUserId = req.headers['x-user-id'];
    const userId = typeof headerUserId === 'string' && headerUserId.trim() ? headerUserId.trim() : bodyUserId;
    if (!userId || !z.string().uuid().safeParse(userId).success) {
        throw new CustomError('Valid userId (x-user-id header) is required', StatusCodes.UNAUTHORIZED);
    }
    return userId;
}

export const BookingController = {
    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const idempotencyKey = req.headers['idempotency-key'];
            if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
                throw new CustomError('Idempotency-Key header is required', StatusCodes.BAD_REQUEST);
            }

            const parsed = CreateBookingSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new CustomError(parsed.error.errors[0]?.message ?? 'Invalid booking payload', StatusCodes.BAD_REQUEST);
            }

            const userId = resolveUserId(req, parsed.data.userId);
            const { booking, replayed } = await BookingService.createBooking({
                userId,
                flightId: parsed.data.flightId,
                seatDefinitionId: parsed.data.seatDefinitionId,
                seatNo: parsed.data.seatNo,
                cabinClass: parsed.data.cabinClass,
                seats: parsed.data.seats,
                idempotencyKey: idempotencyKey.trim(),
            });

            res.status(replayed ? StatusCodes.OK : StatusCodes.CREATED).json({
                success: true,
                replayed,
                data: booking,
            });
        } catch (err) {
            next(err);
        }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = BookingIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid booking id', StatusCodes.BAD_REQUEST);
            }
            const flightId = req.query.flightId;
            if (typeof flightId !== 'string' || !z.string().uuid().safeParse(flightId).success) {
                throw new CustomError('flightId query parameter is required', StatusCodes.BAD_REQUEST);
            }

            const booking = await BookingService.getBooking(params.data.id, flightId);
            res.status(StatusCodes.OK).json({ success: true, data: booking });
        } catch (err) {
            next(err);
        }
    },

    async confirm(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = BookingIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid booking id', StatusCodes.BAD_REQUEST);
            }
            const body = FlightIdBodySchema.safeParse(req.body);
            if (!body.success) {
                throw new CustomError(body.error.errors[0]?.message ?? 'Invalid payload', StatusCodes.BAD_REQUEST);
            }

            const booking = await BookingService.confirmBooking(params.data.id, body.data.flightId);
            res.status(StatusCodes.OK).json({ success: true, data: booking });
        } catch (err) {
            next(err);
        }
    },

    async cancel(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = BookingIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid booking id', StatusCodes.BAD_REQUEST);
            }
            const body = FlightIdBodySchema.safeParse(req.body);
            if (!body.success) {
                throw new CustomError(body.error.errors[0]?.message ?? 'Invalid payload', StatusCodes.BAD_REQUEST);
            }

            const userId = resolveUserId(req, body.data.userId);
            const booking = await BookingService.cancelBooking(params.data.id, body.data.flightId, userId);
            res.status(StatusCodes.OK).json({ success: true, data: booking });
        } catch (err) {
            next(err);
        }
    },

    async updatePassengers(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = BookingIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid booking id', StatusCodes.BAD_REQUEST);
            }
            const parsed = UpdatePassengersSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new CustomError(parsed.error.errors[0]?.message ?? 'Invalid passenger details', StatusCodes.BAD_REQUEST);
            }
            const userId = resolveUserId(req, parsed.data.userId);
            const booking = await BookingService.updatePassengers(
                params.data.id,
                parsed.data.flightId,
                userId,
                parsed.data.passengers.map((p) => ({
                    ...p,
                    passengerEmail: p.passengerEmail || undefined,
                })),
            );
            res.status(StatusCodes.OK).json({ success: true, data: booking });
        } catch (err) {
            next(err);
        }
    },

    async sendReminder(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = BookingIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid booking id', StatusCodes.BAD_REQUEST);
            }
            const body = FlightIdBodySchema.safeParse(req.body);
            if (!body.success) {
                throw new CustomError(body.error.errors[0]?.message ?? 'Invalid payload', StatusCodes.BAD_REQUEST);
            }
            const userId = resolveUserId(req, body.data.userId);
            await BookingService.sendReminder(params.data.id, body.data.flightId, userId);
            res.status(StatusCodes.OK).json({ success: true, message: 'Reminder email queued' });
        } catch (err) {
            next(err);
        }
    },

    async listByUser(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const userId = resolveUserId(req);
            const statusParam = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
            const StatusSchema = z
                .enum(['PENDING', 'PAYMENT_PROCESSING', 'CONFIRMED', 'CANCELLED', 'EXPIRED'])
                .optional();
            const parsedStatus = StatusSchema.safeParse(statusParam);
            if (!parsedStatus.success) {
                throw new CustomError('Invalid booking status filter', StatusCodes.BAD_REQUEST);
            }

            const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
            const limit = Number.isFinite(limitRaw) ? limitRaw : 50;

            const bookings = await BookingService.listUserBookings(userId, parsedStatus.data, limit);
            res.status(StatusCodes.OK).json({ success: true, data: bookings });
        } catch (err) {
            next(err);
        }
    },
};
