import { StatusCodes } from 'http-status-codes';
import type { Request, Response, NextFunction } from 'express';
import { CustomError, Logger } from '@aerolink/shared';
import {
    consumeRateLimit,
    GatewayCacheKeys,
    GatewayCacheTTL,
} from '@root/infrastructure/cache';

export async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    const scope = (req.headers['x-user-id'] as string) || req.ip || 'anonymous';
    const key = GatewayCacheKeys.rateLimit(scope);
    const limit = GatewayCacheTTL.rateLimitMax;
    const windowSec = GatewayCacheTTL.rateLimitWindowSec;

    try {
        const { allowed, remaining } = await consumeRateLimit(key, limit, windowSec);
        res.setHeader('X-RateLimit-Limit', String(limit));
        res.setHeader('X-RateLimit-Remaining', String(remaining));

        if (!allowed) {
            next(new CustomError('Too many requests, please try again later', StatusCodes.TOO_MANY_REQUESTS));
            return;
        }
    } catch (err) {
        // Fail open on Redis hiccups so rate-limiter outages don't block traffic.
        Logger.warn('[gateway] rate limiter bypassed due to cache error', {
            message: err instanceof Error ? err.message : String(err),
        });
    }

    next();
}
