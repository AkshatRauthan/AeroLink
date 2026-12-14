import { StatusCodes } from 'http-status-codes';
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { CustomError } from '@aerolink/shared';

const FORWARD_HEADERS = [
    'authorization',
    'cookie',
    'idempotency-key',
    'x-request-id',
    'x-user-id',
    'x-user-role',
];

export function proxyTo(baseUrl: string, timeoutMs = 5000): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        const targetUrl = `${baseUrl.replace(/\/$/, '')}${req.originalUrl}`;
        const headers: Record<string, string> = {};

        for (const name of FORWARD_HEADERS) {
            const value = req.headers[name];
            if (typeof value === 'string' && value.length > 0) {
                headers[name] = value;
            }
        }

        const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
        let body: string | undefined;
        if (hasBody && req.body !== undefined && Object.keys(req.body).length > 0) {
            headers['content-type'] = 'application/json';
            body = JSON.stringify(req.body);
        }

        let upstream: globalThis.Response;
        try {
            upstream = await fetch(targetUrl, {
                method: req.method,
                headers,
                body,
                signal: AbortSignal.timeout(timeoutMs),
            });
        } catch (err) {
            if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
                next(new CustomError('Upstream service timed out', StatusCodes.GATEWAY_TIMEOUT));
                return;
            }
            next(new CustomError('Upstream service unreachable', StatusCodes.BAD_GATEWAY));
            return;
        }

        const setCookies = upstream.headers.getSetCookie?.() ?? [];
        if (setCookies.length > 0) {
            res.setHeader('set-cookie', setCookies);
        }

        const contentType = upstream.headers.get('content-type') ?? 'application/json';
        const text = await upstream.text();

        res.status(upstream.status).type(contentType).send(text);
    };
}
