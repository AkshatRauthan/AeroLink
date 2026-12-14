import path from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import app from '@root/app';
import { ServerConfig } from "@root/config";
import { CustomError, Logger } from '@aerolink/shared';
import { connectNotificationCache } from './infrastructure/cache';
import { connectNotificationDatabases } from "@root/infrastructure/db";
import { startNotificationConsumers } from './modules/notifications/notification.consumer';

const HOST = process.env.HOST || '127.0.0.1';
const PORT: number = ServerConfig.PORT ? ServerConfig.PORT : 7860;

app.listen(PORT, HOST, () => {
    Logger.info(`Server running on http://${HOST}:${PORT}`);
    Logger.info(`Health checks: http://${HOST}:${PORT}/api/health`);
});

connectNotificationDatabases().then(async () => {
    Logger.info("Notification database connected successfully");
    await startNotificationConsumers();
}).catch((error) => {
    Logger.error("Notification database connection failed", {
        stack: error instanceof Error ? error.stack : undefined,
        message: error instanceof Error ? error.message : String(error),
        errorCode: error instanceof CustomError ? error.errorCode : 500,
        isOperational: error instanceof CustomError ? error.isOperational : false,
    })
});

connectNotificationCache().then(() => {
    Logger.info("Notification cache connected successfully")
}).catch((error) => {
    Logger.error("Notification cache connection failed", {
        stack: error instanceof Error ? error.stack : undefined,
        message: error instanceof Error ? error.message : String(error),
        errorCode: error instanceof CustomError ? error.errorCode : 500,
        isOperational: error instanceof CustomError ? error.isOperational : false,
    })
});