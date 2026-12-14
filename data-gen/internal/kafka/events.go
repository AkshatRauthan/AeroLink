package kafka

import (
	"time"

	"github.com/google/uuid"
)

const SchemaVersion = 1

const (
	EventReferenceCitiesUpserted         = "reference.cities.upserted"
	EventReferenceAirportsUpserted       = "reference.airports.upserted"
	EventReferenceAirlinesUpserted       = "reference.airlines.upserted"
	EventReferenceAirplaneModelsUpserted = "reference.airplane_models.upserted"
	EventReferenceCabinLayoutCreated     = "reference.cabin_layout.created"
	EventReferenceAirplanesUpserted      = "reference.airplanes.upserted"

	EventFlightCreated         = "flight.created"
	EventFlightScheduleUpdated = "flight.schedule.updated"
	EventFlightStatusUpdated   = "flight.status.updated"
	EventFlightPriceUpdated    = "flight.price.updated"
)

type EventEnvelope[T any] struct {
	EventID       string    `json:"eventId"`
	EventType     string    `json:"eventType"`
	SchemaVersion int       `json:"schemaVersion"`
	OccurredAt    time.Time `json:"occurredAt"`
	CorrelationID string    `json:"correlationId"`
	FlightID      string    `json:"flightId,omitempty"`
	Payload       T         `json:"payload"`
}

func NewEnvelope[T any](eventType string, flightID string, occurredAt time.Time, payload T) (EventEnvelope[T], error) {
	eventID, err := uuid.NewV7()
	if err != nil {
		return EventEnvelope[T]{}, err
	}
	corrID, err := uuid.NewV7()
	if err != nil {
		return EventEnvelope[T]{}, err
	}
	return EventEnvelope[T]{
		EventID:       eventID.String(),
		EventType:     eventType,
		SchemaVersion: SchemaVersion,
		OccurredAt:    occurredAt.UTC(),
		CorrelationID: corrID.String(),
		FlightID:      flightID,
		Payload:       payload,
	}, nil
}

type CityItem struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Timezone    string `json:"timezone"`
	CityCode    string `json:"cityCode"`
	CountryCode string `json:"countryCode"`
}

type AirportItem struct {
	ID        string  `json:"id"`
	CityID    string  `json:"cityId"`
	Name      string  `json:"name"`
	Timezone  string  `json:"timezone"`
	IataCode  string  `json:"iataCode"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

type AirlineItem struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	IcaoCode    *string `json:"icaoCode"`
	IataCode    string  `json:"iataCode"`
	CountryCode string  `json:"countryCode"`
	Status      string  `json:"status"`
}

type AirplaneModelItem struct {
	ID           string `json:"id"`
	ModelName    string `json:"modelName"`
	Manufacturer string `json:"manufacturer"`
	MaxDecks     int    `json:"maxDecks"`
	MaxCapacity  int    `json:"maxCapacity"`
}

type CabinZoneItem struct {
	ID                 string   `json:"id"`
	CabinLayoutID      string   `json:"cabinLayoutId"`
	Name               string   `json:"name"`
	Class              string   `json:"class"`
	Deck               string   `json:"deck"`
	RowStart           int      `json:"rowStart"`
	RowEnd             int      `json:"rowEnd"`
	DisplayOrder       int      `json:"displayOrder"`
	Columns            []string `json:"columns"`
	AislesAfterColumns []string `json:"aislesAfterColumns"`
}

type SeatDefinitionItem struct {
	ID              string `json:"id"`
	CabinLayoutID   string `json:"cabinLayoutId"`
	CabinZoneID     string `json:"cabinZoneId"`
	SeatNumber      string `json:"seatNumber"`
	ColumnLetter    string `json:"columnLetter"`
	RowNumber       int    `json:"rowNumber"`
	ColumnOrder     int    `json:"columnOrder"`
	SeatType        string `json:"seatType"`
	IsBlocked       bool   `json:"isBlocked"`
	IsExitRow       bool   `json:"isExitRow"`
	HasExtraLegroom bool   `json:"hasExtraLegroom"`
}

type CabinLayoutPayload struct {
	ID              string               `json:"id"`
	AirplaneModelID string               `json:"airplaneModelId"`
	AirlineID       string               `json:"airlineId"`
	Name            string               `json:"name"`
	TotalSeats      int                  `json:"totalSeats"`
	LayoutVersion   int                  `json:"layoutVersion"`
	Zones           []CabinZoneItem      `json:"zones"`
	Seats           []SeatDefinitionItem `json:"seats"`
}

type AirplaneItem struct {
	ID              string `json:"id"`
	TailNumber      string `json:"tailNumber"`
	AirlineID       string `json:"airlineId"`
	AirplaneModelID string `json:"airplaneModelId"`
	CabinLayoutID   string `json:"cabinLayoutId"`
	Status          string `json:"status"`
}

type FlightCreatedPayload struct {
	ID                    string            `json:"id"`
	FlightNumber          string            `json:"flightNumber"`
	AirlineID             string            `json:"airlineId"`
	AirplaneID            string            `json:"airplaneId"`
	CabinLayoutID         string            `json:"cabinLayoutId"`
	OriginAirportID       string            `json:"originAirportId"`
	DestinationAirportID  string            `json:"destinationAirportId"`
	ScheduledDepartureUTC time.Time         `json:"scheduledDepartureUtc"`
	ScheduledArrivalUTC   time.Time         `json:"scheduledArrivalUtc"`
	Status                string            `json:"status"`
	Currency              string            `json:"currency"`
	CabinFares            map[string]string `json:"cabinFares"`
	SeatAddons            map[string]string `json:"seatAddons"`
}

type FlightScheduleUpdatedPayload struct {
	ScheduledDepartureUTC time.Time `json:"scheduledDepartureUtc"`
	ScheduledArrivalUTC   time.Time `json:"scheduledArrivalUtc"`
}

type FlightStatusUpdatedPayload struct {
	Status             string         `json:"status"`
	DelayReason        map[string]any `json:"delayReason,omitempty"`
	ActualDepartureUTC *time.Time     `json:"actualDepartureUtc,omitempty"`
	ActualArrivalUTC   *time.Time     `json:"actualArrivalUtc,omitempty"`
}

type FlightPriceUpdatedPayload struct {
	Currency   string            `json:"currency"`
	CabinFares map[string]string `json:"cabinFares"`
	SeatAddons map[string]string `json:"seatAddons"`
}
