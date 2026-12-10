import path from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import app from '@root/app';
import { ServerConfig } from "@root/config";
import { CustomError, Logger } from '@aerolink/shared';
import { connectBookingCache } from "@root/infrastructure/cache";
import { connectBookingDatabases } from "@root/infrastructure/db";
import { BookingService } from "@root/modules/booking/booking.service";
import { OutboxPublisher } from "@root/modules/booking/outbox.publisher";

const HOST = process.env.HOST || '127.0.0.1';
const PORT: number = ServerConfig.PORT ? ServerConfig.PORT : 7860;

app.listen(PORT, HOST, () => {
    Logger.info(`Server running on http://${HOST}:${PORT}`);
    Logger.info(`Health checks: http://${HOST}:${PORT}/api/health`);
});

connectBookingDatabases().then(() => {
    Logger.info("Booking database connected successfully");

    setInterval(() => {
        BookingService.expirePendingBookings().catch((err) => {
            Logger.error("Booking expiry reaper failed", {
                message: err instanceof Error ? err.message : String(err),
            });
        });
    }, 30_000);

    let outboxBusy = false;
    setInterval(() => {
        if (outboxBusy) return;
        outboxBusy = true;
        OutboxPublisher.publishPendingBatch()
            .catch((err) => {
                Logger.error("Booking outbox publisher failed", {
                    message: err instanceof Error ? err.message : String(err),
                });
            })
            .finally(() => {
                outboxBusy = false;
            });
    }, 2_000);
}).catch((error) => {
    Logger.error("Booking database connection failed", {
        stack: error instanceof Error ? error.stack : undefined,
        message: error instanceof Error ? error.message : String(error),
        errorCode: error instanceof CustomError ? error.errorCode : 500,
        isOperational: error instanceof CustomError ? error.isOperational : false,
    })
});

connectBookingCache().then(() => {
    Logger.info("Booking cache connected successfully")
}).catch((error) => {
    Logger.error("Booking cache connection failed", {
        stack: error instanceof Error ? error.stack : undefined,
        message: error instanceof Error ? error.message : String(error),
        errorCode: error instanceof CustomError ? error.errorCode : 500,
        isOperational: error instanceof CustomError ? error.isOperational : false,
    })
});