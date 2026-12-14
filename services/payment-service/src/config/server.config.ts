import { getPort, getEnv } from '@aerolink/shared';

interface IServerConfig {
    PORT: number;
    NODE_ENV: string;
    CORS_ORIGINS: string;
    SERVICE_NAME: string;
    BOOKING_SERVICE_URL: string;
    PAYMENT_PROVIDER: string;
    RAZORPAY_KEY_ID: string;
    RAZORPAY_KEY_SECRET: string;
    RAZORPAY_WEBHOOK_SECRET: string;
}

const ServerConfig: IServerConfig = {
    PORT: getPort('PORT', '7004'),
    NODE_ENV: getEnv('NODE_ENV', 'development'),
    CORS_ORIGINS: getEnv('CORS_ORIGINS', '*'),
    SERVICE_NAME: getEnv('SERVICE_NAME', 'aerolink-payment-service'),
    BOOKING_SERVICE_URL: getEnv('BOOKING_SERVICE_URL', 'http://127.0.0.1:7003'),
    PAYMENT_PROVIDER: getEnv('PAYMENT_PROVIDER', 'simulated'),
    RAZORPAY_KEY_ID: getEnv('RAZORPAY_KEY_ID', ''),
    RAZORPAY_KEY_SECRET: getEnv('RAZORPAY_KEY_SECRET', ''),
    RAZORPAY_WEBHOOK_SECRET: getEnv('RAZORPAY_WEBHOOK_SECRET', ''),
};

export default ServerConfig;