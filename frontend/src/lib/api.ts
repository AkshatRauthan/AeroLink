import type {
  Airport,
  AuthProfile,
  AuthUser,
  BookingRecord,
  BookingStatus,
  CabinClass,
  FlightRecord,
  FlightSearchResponse,
  FlightSeatsResponse,
  PaymentGatewayConfig,
  PaymentRecord,
  RazorpayOrderResponse,
  SeatVerifyResponse,
} from './types';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || 'http://127.0.0.1:7000/api/v1';

const TOKEN_STORAGE_KEY = 'aerolink_access_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retryOn401 && path !== '/auth/refresh') {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return request<T>(path, options, false);
    }
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new ApiError(json.message || `Request failed (${res.status})`, res.status);
  }
  return json.data as T;
}

async function tryRefreshToken(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) return false;
    const json = await res.json();
    const newToken = json?.data?.accessToken;
    if (typeof newToken === 'string' && newToken) {
      setStoredToken(newToken);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const api = {
  auth: {
    async register(input: { email: string; phoneNo: string; password: string }) {
      const data = await request<{ accessToken: string; user: AuthUser }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ ...input, role: 'user' }),
      });
      setStoredToken(data.accessToken);
      return data;
    },
    async login(input: { email?: string; phoneNo?: string; password: string }) {
      const data = await request<{ accessToken: string; user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setStoredToken(data.accessToken);
      return data;
    },
    async me() {
      return request<{ user: AuthUser; profile: AuthProfile | null }>('/auth/me');
    },
    async logout() {
      try {
        await request('/auth/logout', { method: 'POST' });
      } finally {
        setStoredToken(null);
      }
    },
    async requestEmailOtp() {
      return request<{ expiresInSeconds: number }>('/auth/verify-email/request', {
        method: 'POST',
      });
    },
    async verifyEmailOtp(otp: string) {
      return request<{ emailVerified: boolean }>('/auth/verify-email/confirm', {
        method: 'POST',
        body: JSON.stringify({ otp }),
      });
    },
  },

  flights: {
    async airports(q?: string, limit = 40) {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      params.set('limit', String(limit));
      return request<Airport[]>(`/flights/airports?${params.toString()}`);
    },
    async search(input: { from: string; to: string; date: string; connections?: boolean }) {
      const params = new URLSearchParams({
        from: input.from.toUpperCase(),
        to: input.to.toUpperCase(),
        date: input.date,
      });
      if (input.connections) params.set('connections', 'true');
      return request<FlightSearchResponse>(`/flights/search?${params.toString()}`);
    },
    async details(flightId: string) {
      return request<FlightRecord>(`/flights/${flightId}`);
    },
    async seats(flightId: string) {
      return request<FlightSeatsResponse>(`/flights/${flightId}/seats`);
    },
    async verifySeat(flightId: string, seatDefinitionId: string) {
      return request<SeatVerifyResponse>(`/flights/${flightId}/seats/verify`, {
        method: 'POST',
        body: JSON.stringify({ seatDefinitionId }),
      });
    },
  },

  bookings: {
    async list(status?: BookingStatus) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : '';
      return request<BookingRecord[]>(`/bookings${qs}`);
    },
    async get(bookingId: string, flightId: string) {
      return request<BookingRecord>(`/bookings/${bookingId}?flightId=${encodeURIComponent(flightId)}`);
    },
    async create(input: {
      flightId: string;
      seatDefinitionId?: string;
      seatNo?: string;
      cabinClass?: CabinClass;
      seats?: Array<{
        seatDefinitionId: string;
        seatNo: string;
        cabinClass: CabinClass;
      }>;
    }) {
      return request<BookingRecord>('/bookings', {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(input),
      });
    },
    async cancel(bookingId: string, flightId: string) {
      return request<BookingRecord>(`/bookings/${bookingId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ flightId }),
      });
    },
    async updatePassengers(
      bookingId: string,
      flightId: string,
      passengers: Array<{
        seatDefinitionId: string;
        passengerName: string;
        passengerAge: number;
        passengerGender?: string;
        passengerPhone: string;
        passengerEmail?: string;
      }>,
    ) {
      return request<BookingRecord>(`/bookings/${bookingId}/passengers`, {
        method: 'PATCH',
        body: JSON.stringify({ flightId, passengers }),
      });
    },
    async sendReminder(bookingId: string, flightId: string) {
      return request<{ message: string }>(`/bookings/${bookingId}/reminder`, {
        method: 'POST',
        body: JSON.stringify({ flightId }),
      });
    },
  },

  payments: {
    async config() {
      return request<PaymentGatewayConfig>('/payments/config');
    },
    async createRazorpayOrder(input: { bookingId: string; flightId: string }) {
      return request<RazorpayOrderResponse>('/payments/razorpay/order', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    async verifyRazorpay(input: {
      bookingId: string;
      flightId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
      isDevOrder?: boolean;
    }) {
      return request<{ payment: PaymentRecord; replayed: boolean; bookingStatus: string }>(
        '/payments/razorpay/verify',
        {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify(input),
        },
      );
    },
    async process(input: {
      bookingId: string;
      flightId: string;
      paymentMethod?: string;
      simulate?: 'success' | 'decline' | 'timeout' | 'flaky';
    }) {
      return request<{ payment: PaymentRecord; replayed: boolean; bookingStatus: string }>(
        '/payments',
        {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify(input),
        },
      );
    },
    async refund(paymentId: string, bookingId: string) {
      return request<PaymentRecord>(`/payments/${paymentId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ bookingId }),
      });
    },
  },
};
