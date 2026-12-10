import { createRedisClient, createCacheManager, pingRedis } from '@aerolink/shared/cache';
import { gatewayRedisConfig } from '@root/config';

const gatewayRedisClient = createRedisClient(gatewayRedisConfig, 'gateway-redis');

/** Every Gateway Service module should go through this, not the raw client. */
export const gatewayCache = createCacheManager(gatewayRedisClient);

/**
 * Verifies Redis is actually reachable, by pinging it. Call once during
 * service startup alongside connectGatewayDatabases(), before accepting
 * traffic — ioredis's retryStrategy retries indefinitely by default, so
 * without this check a down Redis at boot won't surface clearly.
 */
export const connectGatewayCache = async (): Promise<void> => {
    await pingRedis(gatewayRedisClient, 'gateway-redis');
};

export const closeGatewayCacheConnection = async (): Promise<void> => {
    await gatewayRedisClient.quit();
};

const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return current
`;

export const consumeRateLimit = async (
    key: string,
    limit: number,
    windowSec: number,
): Promise<{ allowed: boolean; current: number; remaining: number }> => {
    const current = Number(await gatewayRedisClient.eval(RATE_LIMIT_LUA, 1, key, windowSec));
    const remaining = Math.max(0, limit - current);
    return {
        allowed: current <= limit,
        current,
        remaining,
    };
};