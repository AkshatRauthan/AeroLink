export type CabinClass = 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';
export type DeckType = 'MAIN' | 'UPPER';
export type SeatType = 'WINDOW' | 'MIDDLE' | 'AISLE';
export type FlightSeatStatus = 'available' | 'held' | 'booked';
export type BookingStatus = 'PENDING' | 'PAYMENT_PROCESSING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
export type PaymentStatus = 'PENDING' | 'CAPTURED' | 'FAILED' | 'REFUNDED';

export interface Airport {
  id: string;
  iataCode: string;
  name: string;
  timezone: string;
  cityName: string;
  cityCode: string;
  countryCode: string;
}

export interface FlightFare {
  flightId: string;
  currency: string;
  cabinFares: Partial<Record<CabinClass, number>>;
  seatAddons: Record<string, number>;
  priceUpdatedAt?: string;
}

export interface FlightRecord {
  id: string;
  flightNumber: string;
  airlineId: string;
  airplaneId: string;
  originAirportId: string;
  destinationAirportId: string;
  scheduledDepartureUtc: string;
  scheduledArrivalUtc: string;
  durationMinutes: number;
  status: string;
  fare?: FlightFare | null;
}

export interface FlightSearchResponse {
  direct: FlightRecord[];
  connecting: Array<{
    legs: FlightRecord[];
    totalDurationMinutes: number;
    layoverMinutes: number;
  }>;
}

export interface CabinZone {
  id: string;
  cabinLayoutId: string;
  name: string;
  class: CabinClass;
  deck: DeckType;
  rowStart: number;
  rowEnd: number;
  displayOrder: number;
  columns: string[];
  aislesAfterColumns: string[];
}

export interface EnrichedSeat {
  id: string;
  flightId: string;
  seatDefinitionId: string;
  status: FlightSeatStatus;
  heldUntil: string | null;
  cabinZoneId: string | null;
  zoneName: string | null;
  cabinClass: CabinClass | null;
  deck: DeckType | null;
  seatNumber: string | null;
  rowNumber: number | null;
  columnLetter: string | null;
  columnOrder: number | null;
  seatType: SeatType | null;
  isBlocked: boolean;
  isExitRow: boolean;
  hasExtraLegroom: boolean;
}

export interface FlightSeatsResponse {
  flightId: string;
  layout: {
    id: string;
    name: string;
    totalSeats: number;
  } | null;
  zones: CabinZone[];
  seats: EnrichedSeat[];
  fare: FlightFare | null;
}

export interface BookingSeatItem {
  seatId: string;
  seatDefinitionId: string;
  seatNo: string;
  cabinClass: CabinClass;
  price: number;
  passengerName?: string | null;
  passengerAge?: number | null;
  passengerGender?: string | null;
  passengerPhone?: string | null;
  passengerEmail?: string | null;
}

export interface BookingRecord {
  id: string;
  flightId: string;
  userId: string;
  seatId: string;
  seats?: BookingSeatItem[];
  status: BookingStatus;
  totalAmount: number;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SeatVerifyResponse {
  flightId: string;
  seat: {
    id: string;
    seatDefinitionId: string;
    seatNumber: string;
    seatType: SeatType;
    cabinClass: CabinClass;
    isExitRow: boolean;
    hasExtraLegroom: boolean;
    status: 'available';
  };
  fare: FlightFare;
}

export interface PaymentRecord {
  id: string;
  bookingId: string;
  userId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  provider: string;
  providerRef: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface PaymentGatewayConfig {
  activeProvider: 'razorpay' | 'simulated';
  razorpayConfigured: boolean;
  razorpayDevFallback: boolean;
  razorpayKeyId: string;
  devSimulatorEnabled: boolean;
}

export interface RazorpayOrderResponse {
  orderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
  isDevOrder: boolean;
  bookingId: string;
  flightId: string;
  amountInr: number;
}

export interface AuthUser {
  id: string;
  email: string;
  phoneNo: string;
  role: string;
}

export interface AuthProfile {
  id: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  address: string | null;
}
