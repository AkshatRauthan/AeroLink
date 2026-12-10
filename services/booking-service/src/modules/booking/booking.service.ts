import { randomUUID } from 'crypto';
import { StatusCodes } from 'http-status-codes';
import { CustomError, Logger } from '@aerolink/shared';
import { ServerConfig } from '@root/config';
import {
    getBookingReadDatabase,
    onAllBookingShards,
    runBookingAllShardsTransaction,
    runBookingShardTransaction,
} from '@root/infrastructure/db';
import { BookingRepository } from './booking.repository';
import { SeatRepository } from './seat.repository';
import { IdempotencyRepository } from './idempotency.repository';
import { OutboxRepository } from './outbox.repository';
import { CABIN_CLASS_CODE, FlightClient } from './flight-client';
import type { BookingRecord, BookingStatus, CreateBookingInput } from './booking.types';

export const BookingService = {
    async createBooking(input: CreateBookingInput): Promise<{ booking: BookingRecord; replayed: boolean }> {
        const cabinClass = input.cabinClass ?? 'ECONOMY';
        const seatClass = CABIN_CLASS_CODE[cabinClass] ?? 1;

        // Fetch authoritative seat & fare outside the DB transaction so we never
        // hold a MySQL connection or row lock across an HTTP call.
        const { seats, fare } = await FlightClient.getFlightSeatsAndFare(input.flightId);
        const remoteSeat = seats.find((s) => s.seatDefinitionId === input.seatDefinitionId);
        if (!remoteSeat) {
            throw new CustomError(
                `Seat ${input.seatDefinitionId} not found on flight ${input.flightId}`,
                StatusCodes.NOT_FOUND,
            );
        }
        if (remoteSeat.status !== 'available') {
            throw new CustomError(`Seat ${input.seatNo} is not available`, StatusCodes.CONFLICT);
        }

        const authoritativePrice = FlightClient.computeAuthoritativePrice(fare, cabinClass);
        const expiresAt = new Date(Date.now() + ServerConfig.BOOKING_HOLD_SECONDS * 1000);

        return runBookingShardTransaction(input.flightId, async (trx) => {
            const { isNew, record } = await IdempotencyRepository.claimOrLock(
                trx,
                input.userId,
                input.idempotencyKey,
            );

            if (!isNew) {
                if (record.status === 'COMPLETED' && record.responseBody) {
                    return {
                        booking: record.responseBody as unknown as BookingRecord,
                        replayed: true,
                    };
                }
                if (record.status === 'PROCESSING') {
                    throw new CustomError(
                        'A booking request with this Idempotency-Key is already in progress',
                        StatusCodes.CONFLICT,
                    );
                }
            }

            const claimedSeat = await SeatRepository.lockAndClaimSeat(trx, {
                seatId: remoteSeat.id,
                flightId: input.flightId,
                seatNo: input.seatNo,
                seatClass,
                price: authoritativePrice,
            });

            const booking = await BookingRepository.create(trx, {
                id: randomUUID(),
                flightId: input.flightId,
                userId: input.userId,
                seatId: claimedSeat.id,
                totalAmount: authoritativePrice,
                expiresAt,
            });

            await OutboxRepository.insert(trx, {
                eventType: 'booking.created',
                aggregateId: booking.id,
                payload: {
                    bookingId: booking.id,
                    flightId: booking.flightId,
                    userId: booking.userId,
                    seatId: claimedSeat.id,
                    seatDefinitionId: input.seatDefinitionId,
                    seatNo: input.seatNo,
                    seatCount: 1,
                    totalAmount: authoritativePrice,
                    expiresAt: booking.expiresAt,
                },
            });

            await IdempotencyRepository.markCompleted(
                trx,
                input.userId,
                input.idempotencyKey,
                booking.id,
                booking as unknown as Record<string, unknown>,
            );

            return { booking, replayed: false };
        });
    },

    async getBooking(bookingId: string, flightId: string): Promise<BookingRecord> {
        const db = getBookingReadDatabase(flightId);
        const booking = await BookingRepository.findById(db, bookingId);
        if (!booking) {
            throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
        }
        return booking;
    },

    async listUserBookings(userId: string, status?: BookingStatus, limit = 50): Promise<BookingRecord[]> {
        const shardResults = await onAllBookingShards((db) =>
            BookingRepository.findByUserId(db, userId, status, limit),
        );
        return shardResults
            .flat()
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, limit);
    },

    async confirmBooking(bookingId: string, flightId: string): Promise<BookingRecord> {
        return runBookingShardTransaction(flightId, async (trx) => {
            const booking = await BookingRepository.findById(trx, bookingId, true);
            if (!booking) {
                throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
            }
            if (booking.status === 'CONFIRMED') {
                return booking;
            }
            if (booking.status !== 'PENDING' && booking.status !== 'PAYMENT_PROCESSING') {
                throw new CustomError(
                    `Cannot confirm booking in status ${booking.status}`,
                    StatusCodes.CONFLICT,
                );
            }

            await BookingRepository.updateStatus(trx, booking.id, 'CONFIRMED');
            await OutboxRepository.insert(trx, {
                eventType: 'booking.confirmed',
                aggregateId: booking.id,
                payload: {
                    bookingId: booking.id,
                    flightId: booking.flightId,
                    userId: booking.userId,
                    seatId: booking.seatId,
                    seatCount: 1,
                    totalAmount: booking.totalAmount,
                },
            });

            return { ...booking, status: 'CONFIRMED' };
        });
    },

    async cancelBooking(bookingId: string, flightId: string, userId: string): Promise<BookingRecord> {
        return runBookingShardTransaction(flightId, async (trx) => {
            const booking = await BookingRepository.findById(trx, bookingId, true);
            if (!booking) {
                throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
            }
            if (booking.userId !== userId) {
                throw new CustomError('Forbidden', StatusCodes.FORBIDDEN);
            }
            if (booking.status === 'CANCELLED' || booking.status === 'EXPIRED') {
                return booking;
            }

            await SeatRepository.releaseSeat(trx, booking.seatId);
            await BookingRepository.updateStatus(trx, booking.id, 'CANCELLED');
            await OutboxRepository.insert(trx, {
                eventType: 'booking.cancelled',
                aggregateId: booking.id,
                payload: {
                    bookingId: booking.id,
                    flightId: booking.flightId,
                    userId: booking.userId,
                    seatId: booking.seatId,
                    seatCount: 1,
                },
            });

            return { ...booking, status: 'CANCELLED' };
        });
    },

    async expirePendingBookings(): Promise<number> {
        const now = new Date();
        const counts = await runBookingAllShardsTransaction(async (trx) => {
            const expired = await BookingRepository.findExpiredPending(trx, now, 50);
            for (const booking of expired) {
                await SeatRepository.releaseSeat(trx, booking.seatId);
                await BookingRepository.updateStatus(trx, booking.id, 'EXPIRED');
                await OutboxRepository.insert(trx, {
                    eventType: 'booking.expired',
                    aggregateId: booking.id,
                    payload: {
                        bookingId: booking.id,
                        flightId: booking.flightId,
                        userId: booking.userId,
                        seatId: booking.seatId,
                        seatCount: 1,
                    },
                });
            }
            return expired.length;
        });

        const total = counts.reduce((sum, n) => sum + n, 0);
        if (total > 0) {
            Logger.info(`[booking-reaper] expired ${total} unpaid booking holds`);
        }
        return total;
    },
};
