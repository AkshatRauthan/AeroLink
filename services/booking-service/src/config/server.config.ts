import { getPort, getEnv } from '@aerolink/shared';

interface IServerConfig {
    PORT: number;
    CORS_ORIGINS: string;
    SERVICE_NAME: string;
    FLIGHT_SERVICE_URL: string;
    BOOKING_HOLD_SECONDS: number;
}

const ServerConfig: IServerConfig = {
    PORT: getPort('PORT', '7003'),
    CORS_ORIGINS: getEnv('CORS_ORIGINS', '*'),
    SERVICE_NAME: getEnv('SERVICE_NAME', 'aerolink-booking-service'),
    FLIGHT_SERVICE_URL: getEnv('FLIGHT_SERVICE_URL', 'http://127.0.0.1:7002'),
    BOOKING_HOLD_SECONDS: Number(getEnv('BOOKING_HOLD_SECONDS', '600')),
};

export default ServerConfig;