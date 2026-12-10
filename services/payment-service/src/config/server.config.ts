import { getPort, getEnv } from '@aerolink/shared';

interface IServerConfig {
    PORT: number;
    CORS_ORIGINS: string;
    SERVICE_NAME: string;
    BOOKING_SERVICE_URL: string;
    PAYMENT_PROVIDER: string;
}

const ServerConfig: IServerConfig = {
    PORT: getPort('PORT', '7004'),
    CORS_ORIGINS: getEnv('CORS_ORIGINS', '*'),
    SERVICE_NAME: getEnv('SERVICE_NAME', 'aerolink-payment-service'),
    BOOKING_SERVICE_URL: getEnv('BOOKING_SERVICE_URL', 'http://127.0.0.1:7003'),
    PAYMENT_PROVIDER: getEnv('PAYMENT_PROVIDER', 'mock'),
};

export default ServerConfig;