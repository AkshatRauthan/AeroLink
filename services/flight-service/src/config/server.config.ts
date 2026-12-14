import { getPort, getEnv } from '@aerolink/shared';

interface IServerConfig {
    PORT: number,
    CORS_ORIGINS: string;
    SERVICE_NAME: string;
    DATA_GEN_URL: string;
}

const ServerConfig: IServerConfig = {
    PORT: getPort('PORT', '7000'),
    CORS_ORIGINS: getEnv('CORS_ORIGINS', '*'),
    SERVICE_NAME: getEnv('SERVICE_NAME', 'aerolink-flight-service'),
    DATA_GEN_URL: getEnv('DATA_GEN_URL', 'http://127.0.0.1:7900'),
}

export default ServerConfig;