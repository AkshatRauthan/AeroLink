import { z } from 'zod';
import { StatusCodes } from 'http-status-codes';
import type { Request, Response, NextFunction } from 'express';
import { CustomError } from '@aerolink/shared';
import { AirportRepository } from '@root/modules/airport/airport.repository';
import { FlightService } from './flight.service';

const SearchQuerySchema = z.object({
    from: z.string().trim().length(3, 'from must be a 3-letter IATA code'),
    to: z.string().trim().length(3, 'to must be a 3-letter IATA code'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
    connections: z.enum(['true', 'false']).optional(),
});

const FlightIdParamsSchema = z.object({
    id: z.string().uuid('invalid flight id'),
});

const VerifySeatBodySchema = z.object({
    seatDefinitionId: z.string().uuid('invalid seatDefinitionId'),
});

export const FlightController = {
    async search(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const parsed = SearchQuerySchema.safeParse(req.query);
            if (!parsed.success) {
                throw new CustomError(parsed.error.errors[0]?.message ?? 'Invalid search query', StatusCodes.BAD_REQUEST);
            }

            const result = await FlightService.searchFlights({
                fromIata: parsed.data.from,
                toIata: parsed.data.to,
                date: parsed.data.date,
                includeConnections: parsed.data.connections === 'true',
            });

            res.status(StatusCodes.OK).json({ success: true, data: result });
        } catch (err) {
            next(err);
        }
    },

    async getDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const parsed = FlightIdParamsSchema.safeParse(req.params);
            if (!parsed.success) {
                throw new CustomError(parsed.error.errors[0]?.message ?? 'Invalid flight id', StatusCodes.BAD_REQUEST);
            }

            const flight = await FlightService.getFlightDetails(parsed.data.id);
            res.status(StatusCodes.OK).json({ success: true, data: flight });
        } catch (err) {
            next(err);
        }
    },

    async getSeats(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const parsed = FlightIdParamsSchema.safeParse(req.params);
            if (!parsed.success) {
                throw new CustomError(parsed.error.errors[0]?.message ?? 'Invalid flight id', StatusCodes.BAD_REQUEST);
            }

            const seats = await FlightService.getFlightSeats(parsed.data.id);
            res.status(StatusCodes.OK).json({ success: true, data: seats });
        } catch (err) {
            next(err);
        }
    },

    async verifySeat(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const params = FlightIdParamsSchema.safeParse(req.params);
            if (!params.success) {
                throw new CustomError(params.error.errors[0]?.message ?? 'Invalid flight id', StatusCodes.BAD_REQUEST);
            }
            const body = VerifySeatBodySchema.safeParse(req.body);
            if (!body.success) {
                throw new CustomError(body.error.errors[0]?.message ?? 'Invalid seatDefinitionId', StatusCodes.BAD_REQUEST);
            }

            const verified = await FlightService.verifySeatWithDataGen(params.data.id, body.data.seatDefinitionId);
            res.status(StatusCodes.OK).json({ success: true, data: verified });
        } catch (err) {
            next(err);
        }
    },

    async listAirports(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const q = typeof req.query.q === 'string' ? req.query.q : undefined;
            const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
            const limit = Number.isFinite(limitRaw) ? limitRaw : 50;

            const airports = await AirportRepository.searchWithCity(q, limit);
            res.status(StatusCodes.OK).json({ success: true, data: airports });
        } catch (err) {
            next(err);
        }
    },
};
