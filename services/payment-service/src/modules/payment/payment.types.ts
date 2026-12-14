export type PaymentStatus = 'INITIATED' | 'PROCESSING' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
export type AttemptStatus = 'PROCESSING' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
export type IdempotencyStatus = 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type SimulateMode = 'success' | 'decline' | 'timeout' | 'flaky';

export interface PaymentRecord {
    id: string;
    bookingId: string;
    flightId: string;
    userId: string;
    amount: number;
    currency: string;
    status: PaymentStatus;
    provider: string;
    providerRef: string | null;
    failureReason: string | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface ProcessPaymentInput {
    userId: string;
    bookingId: string;
    flightId: string;
    paymentMethod?: string;
    idempotencyKey: string;
    simulate?: SimulateMode;
}

export interface CreateRazorpayOrderInput {
    userId: string;
    bookingId: string;
    flightId: string;
}

export interface VerifyRazorpayPaymentInput {
    userId: string;
    bookingId: string;
    flightId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    isDevOrder?: boolean;
    idempotencyKey: string;
}
