import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import ServerConfig from '@root/config/server.config';
import type { SimulateMode } from './payment.types';

export interface ChargeRequest {
    paymentId: string;
    bookingId: string;
    amount: number;
    currency: string;
    paymentMethod: string;
    simulate?: SimulateMode;
}

export interface ChargeResult {
    success: boolean;
    providerRef: string;
    failureReason?: string;
}

export interface RefundRequest {
    paymentId: string;
    providerRef: string | null;
    amount: number;
    currency: string;
}

export interface RefundResult {
    success: boolean;
    refundRef: string;
    failureReason?: string;
}

export interface PaymentProvider {
    readonly name: string;
    charge(req: ChargeRequest): Promise<ChargeResult>;
    refund(req: RefundRequest): Promise<RefundResult>;
}

/**
 * Local simulated gateway for testing AeroLink's idempotency, retries, and
 * booking compensation without external API keys.
 */
export const SimulatedPaymentProvider: PaymentProvider = {
    name: 'mock',

    async charge(req: ChargeRequest): Promise<ChargeResult> {
        const refSuffix = randomUUID().slice(0, 12);
        const mode = req.simulate ?? 'success';

        if (mode === 'decline') {
            return {
                success: false,
                providerRef: `mock_dec_${refSuffix}`,
                failureReason: 'Card declined by simulated issuer',
            };
        }
        if (mode === 'timeout') {
            return {
                success: false,
                providerRef: `mock_to_${refSuffix}`,
                failureReason: 'Simulated payment gateway timeout',
            };
        }
        if (mode === 'flaky' && Math.random() < 0.5) {
            return {
                success: false,
                providerRef: `mock_flk_${refSuffix}`,
                failureReason: 'Simulated transient gateway error',
            };
        }

        return {
            success: true,
            providerRef: `mock_cap_${refSuffix}`,
        };
    },

    async refund(_req: RefundRequest): Promise<RefundResult> {
        return {
            success: true,
            refundRef: `mock_ref_${randomUUID().slice(0, 12)}`,
        };
    },
};

export interface RazorpayOrderResult {
    orderId: string;
    amountPaise: number;
    currency: string;
    keyId: string;
    isDevOrder: boolean;
}

function safeHexEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
}

/**
 * Razorpay Sandbox / Test Mode provider using Razorpay's official REST API
 * and HMAC-SHA256 signature verification, with local dev fallback when
 * RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set in development.
 */
export const RazorpayProvider = {
    name: 'razorpay' as const,

    isConfigured(): boolean {
        return Boolean(ServerConfig.RAZORPAY_KEY_ID && ServerConfig.RAZORPAY_KEY_SECRET);
    },

    isDevFallbackAllowed(): boolean {
        return ServerConfig.NODE_ENV !== 'production';
    },

    async createOrder(input: {
        bookingId: string;
        flightId: string;
        userId: string;
        amountInr: number;
    }): Promise<RazorpayOrderResult> {
        const amountPaise = Math.max(100, Math.round(input.amountInr * 100));

        if (!this.isConfigured()) {
            if (!this.isDevFallbackAllowed()) {
                throw new Error('Razorpay keys are not configured in production');
            }
            return {
                orderId: `order_dev_${randomUUID().replace(/-/g, '').slice(0, 14)}`,
                amountPaise,
                currency: 'INR',
                keyId: 'rzp_test_dev_sandbox',
                isDevOrder: true,
            };
        }

        const auth = Buffer.from(
            `${ServerConfig.RAZORPAY_KEY_ID}:${ServerConfig.RAZORPAY_KEY_SECRET}`,
        ).toString('base64');

        const res = await fetch('https://api.razorpay.com/v1/orders', {
            method: 'POST',
            headers: {
                Authorization: `Basic ${auth}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                amount: amountPaise,
                currency: 'INR',
                receipt: input.bookingId.slice(0, 40),
                notes: {
                    bookingId: input.bookingId,
                    flightId: input.flightId,
                    userId: input.userId,
                },
            }),
        });

        const payload = (await res.json()) as {
            id?: string;
            amount?: number;
            currency?: string;
            error?: { description?: string };
        };

        if (!res.ok || !payload.id) {
            throw new Error(
                payload.error?.description || `Razorpay order creation failed (${res.status})`,
            );
        }

        return {
            orderId: payload.id,
            amountPaise: payload.amount ?? amountPaise,
            currency: payload.currency ?? 'INR',
            keyId: ServerConfig.RAZORPAY_KEY_ID,
            isDevOrder: false,
        };
    },

    verifyPaymentSignature(input: {
        orderId: string;
        paymentId: string;
        signature: string;
        isDevOrder?: boolean;
    }): boolean {
        if (!input.orderId || !input.paymentId || !input.signature) return false;

        if (input.isDevOrder && !this.isConfigured() && this.isDevFallbackAllowed()) {
            return safeHexEqual(input.signature, `dev_sig_${input.orderId}`);
        }

        if (!ServerConfig.RAZORPAY_KEY_SECRET) return false;
        const expected = createHmac('sha256', ServerConfig.RAZORPAY_KEY_SECRET)
            .update(`${input.orderId}|${input.paymentId}`)
            .digest('hex');
        return safeHexEqual(expected, input.signature);
    },

    verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
        if (!signature || !ServerConfig.RAZORPAY_WEBHOOK_SECRET) return false;
        const expected = createHmac('sha256', ServerConfig.RAZORPAY_WEBHOOK_SECRET)
            .update(rawBody)
            .digest('hex');
        return safeHexEqual(expected, signature);
    },

    async refund(req: RefundRequest): Promise<RefundResult> {
        if (!this.isConfigured() || !req.providerRef || !req.providerRef.startsWith('pay_')) {
            return SimulatedPaymentProvider.refund(req);
        }

        const auth = Buffer.from(
            `${ServerConfig.RAZORPAY_KEY_ID}:${ServerConfig.RAZORPAY_KEY_SECRET}`,
        ).toString('base64');

        const res = await fetch(
            `https://api.razorpay.com/v1/payments/${encodeURIComponent(req.providerRef)}/refund`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Basic ${auth}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    amount: Math.max(100, Math.round(req.amount * 100)),
                }),
            },
        );

        const payload = (await res.json()) as {
            id?: string;
            error?: { description?: string };
        };

        if (!res.ok || !payload.id) {
            return {
                success: false,
                refundRef: '',
                failureReason: payload.error?.description || `Razorpay refund failed (${res.status})`,
            };
        }

        return {
            success: true,
            refundRef: payload.id,
        };
    },
};
