import { Router } from 'express';
import { CorrelationIdUtils } from '@aerolink/shared';
import { ServerConfig } from '@root/config';
import { requireAuth } from '@root/middlewares/auth.middleware';
import { rateLimitMiddleware } from '@root/middlewares/rateLimit.middleware';
import { proxyTo } from '@root/proxy/service-proxy';
import healthRoutes from './health';

const {
    AUTH_SERVICE,
    FLIGHT_SERVICE,
    BOOKING_SERVICE,
    PAYMENT_SERVICE,
} = ServerConfig;

const router: Router = Router();

router.use('/health', healthRoutes);

router.use(CorrelationIdUtils.requestIdMiddleware);
router.use(rateLimitMiddleware);

// Public edge routes
router.use('/api/v1/auth', proxyTo(AUTH_SERVICE));
router.use('/api/v1/flights', proxyTo(FLIGHT_SERVICE));

// Public Razorpay webhook (authenticated via X-Razorpay-Signature HMAC)
router.use('/api/v1/payments/razorpay/webhook', proxyTo(PAYMENT_SERVICE));

// Protected routes (validated via auth-service gRPC ValidateToken)
router.use('/api/v1/bookings', requireAuth, proxyTo(BOOKING_SERVICE));
router.use('/api/v1/payments', requireAuth, proxyTo(PAYMENT_SERVICE));

export default router;
