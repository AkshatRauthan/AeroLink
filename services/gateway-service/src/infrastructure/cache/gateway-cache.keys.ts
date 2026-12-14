/**
 * Gateway Service's own Redis key patterns and TTLs.
 */
export const GatewayCacheKeys = {
    rateLimit: (scope: string) => `GATEWAY_SERVICE::ratelimit:${scope}`,
};

export const GatewayCacheTTL = {
    rateLimitWindowSec: Number(process.env.RATE_LIMIT_WINDOW_SEC ?? '60'),
    rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? '100'),
};
