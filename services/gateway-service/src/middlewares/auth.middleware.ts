import { StatusCodes } from 'http-status-codes';
import type { Request, Response, NextFunction } from 'express';
import { CustomError } from '@aerolink/shared';
import { validateToken } from '@aerolink/shared/proto';

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
        // Never trust client-supplied identity headers
        delete req.headers['x-user-id'];
        delete req.headers['x-user-role'];

        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            throw new CustomError('Missing or malformed Authorization header', StatusCodes.UNAUTHORIZED);
        }

        const token = authHeader.slice('Bearer '.length).trim();
        if (!token) {
            throw new CustomError('Access token is required', StatusCodes.UNAUTHORIZED);
        }

        let result;
        try {
            result = await validateToken(token);
        } catch (err: unknown) {
            const grpcErr = err as { code?: number; details?: string; message?: string };
            if (grpcErr.code === 14) {
                throw new CustomError('Auth service unavailable', StatusCodes.SERVICE_UNAVAILABLE);
            }
            throw new CustomError(grpcErr.details || 'Invalid or expired access token', StatusCodes.UNAUTHORIZED);
        }

        if (!result.userId) {
            throw new CustomError('Invalid access token', StatusCodes.UNAUTHORIZED);
        }

        req.headers['x-user-id'] = result.userId;
        req.headers['x-user-role'] = result.role;
        next();
    } catch (err) {
        next(err);
    }
}
