import { StatusCodes } from "http-status-codes";
import type { Request, Response, NextFunction } from "express";

import CustomError from "./customError.class";
import { Logger } from "@shared/utils";

/**
 * Centralized error handler — register this as the LAST middleware in
 * every service's Express app. Operational errors (CustomError instances)
 * return their actual message + code; anything else (unexpected bugs) is
 * masked behind a generic 500 so internals never leak to the client.
 */
export default function ErrorHandler(
    err: unknown,
    req: Request,
    res: Response,
    _: NextFunction,
): void {
    // Headers already sent -> No need to respond again.
    if (res.headersSent) {
        return;
    }

    const requestId = req.headers['x-request-id'] as string | undefined;

    // Errors that are either (thrown) or (catched + bundled) by us....
    if (err instanceof CustomError) {
        const baseMeta = {
            ...(requestId ? { requestId } : {}),
            status: err.errorCode,
            path: `${req.method} ${req.originalUrl}`,
        };

        // isOperational: false => Internal/unexpected error wrapped in CustomError.
        // Log stack and mask details from the client.
        if (err.isOperational === false) {
            Logger.error(err.message, { ...baseMeta, stack: err.stack });
            res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
                success: false,
                message: "Something went wrong while processing your request",
            });
        }
        // isOperational: true => Expected/handled error (4xx, business rule, auth).
        // Keep the log to a single concise line without a stack trace.
        else {
            Logger.warn(err.message, baseMeta);
            res.status(err.errorCode).json({
                success: false,
                message: err.message
            });
        }
        return;
    }
    else { // Unhandled errors that missed our all safety checks....
        const errorMessage = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        Logger.error(errorMessage, {
            ...(requestId ? { requestId } : {}),
            path: `${req.method} ${req.originalUrl}`,
            ...(err instanceof Error && err.stack ? { stack: err.stack } : {}),
        });

        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            success: false,
            message: "Something went wrong while processing your request.",
        });
        return;
    }
};