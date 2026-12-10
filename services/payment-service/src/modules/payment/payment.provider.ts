import { randomUUID } from 'crypto';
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
 * booking compensation without external API keys. Swap with Razorpay/Stripe later.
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
