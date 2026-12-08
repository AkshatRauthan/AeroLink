/**
 * Flight Service's own Redis key patterns and TTLs.
 */
export const FlightCacheKeys = {
    // JSON — per-seat status within a flight
    seatAvailability: (flightId: string) => `FLIGHT_SERVICE::seats:${flightId}`,

    // JSON — single flight details + current fare
    flightDetails: (flightId: string) => `FLIGHT_SERVICE::flight:${flightId}`,

    // JSON — last known-good price snapshot, used as fallback if DB fare row is absent
    priceFeedSnapshot: (flightId: string) => `FLIGHT_SERVICE::pricefeed:${flightId}`,

    // JSON — short-lived route search results (30s TTL; avoids stampede on popular routes)
    searchResults: (fromIata: string, toIata: string, date: string, connections: boolean) =>
        `FLIGHT_SERVICE::search:${fromIata}:${toIata}:${date}:${connections ? '1' : '0'}`,

    // JSON — reference lookups (rarely change; invalidated on Kafka upsert)
    airportByIata: (iataCode: string) => `FLIGHT_SERVICE::airport:iata:${iataCode}`,
    cityByCode: (cityCode: string) => `FLIGHT_SERVICE::city:code:${cityCode}`,
    airlineByIata: (iataCode: string) => `FLIGHT_SERVICE::airline:iata:${iataCode}`,
    cabinLayoutFull: (layoutId: string) => `FLIGHT_SERVICE::layout:full:${layoutId}`,
};

export const FlightCacheTTL = {
    seatAvailability: 60,     // 1 min — seats change fast
    flightDetails: 300,       // 5 min — invalidated on schedule/status/price events
    priceFeedSnapshot: 3600,  // 1 hr — fallback should outlive a typical outage
    searchResults: 30,        // 30s — absorbs burst search traffic without being cleared every price tick
    referenceData: 3600,      // 1 hr — cities, airports, airlines, cabin layouts
};
