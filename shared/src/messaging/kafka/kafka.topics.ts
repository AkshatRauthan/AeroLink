/**
 * Single source of truth for every Kafka topic name.
 */
export const Topics = {
    referenceData: 'flight.reference.updated',       // Data Gen -> Flight Service (cities, airports, models, airplanes)
    airlineConfig: 'airline.config.updated',         // Data Gen -> Flight Service (airlines, cabin layouts, seat configs)
    flightDataGenerated: 'flight.data.generated',    // Data Gen -> Flight Service (flights, schedules, statuses)
    priceUpdated: 'price.updated',                   // Data Gen -> Flight Service (per-flight flexi-fares)
    bookingEvents: 'booking.events',                 // Booking Service -> Data Gen / Notification (seat bookings & cancellations)
};