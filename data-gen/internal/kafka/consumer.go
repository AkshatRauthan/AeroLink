package kafka

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"strconv"
	"time"

	"aerolink/data-gen/internal/db"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/twmb/franz-go/pkg/kgo"
)

type BookingEventPayload struct {
	SeatCount         int      `json:"seatCount"`
	SeatDefinitionID  string   `json:"seatDefinitionId"`
	SeatDefinitionIDs []string `json:"seatDefinitionIds"`
	SeatID            string   `json:"seatId"`
	SeatIDs           []string `json:"seatIds"`
	Source            string   `json:"source"`
}

type BookingConsumer struct {
	client     *kgo.Client
	pool       *pgxpool.Pool
	producer   *Producer
	priceTopic string
}

func NewBookingConsumer(brokers []string, topic, groupID string, pool *pgxpool.Pool, producer *Producer, priceTopic string) (*BookingConsumer, error) {
	client, err := kgo.NewClient(
		kgo.SeedBrokers(brokers...),
		kgo.ConsumerGroup(groupID),
		kgo.ConsumeTopics(topic),
		kgo.ConsumeResetOffset(kgo.NewOffset().AtEnd()),
	)
	if err != nil {
		return nil, fmt.Errorf("create booking consumer: %w", err)
	}
	return &BookingConsumer{
		client:     client,
		pool:       pool,
		producer:   producer,
		priceTopic: priceTopic,
	}, nil
}

func (c *BookingConsumer) Close() {
	c.client.Close()
}

func (c *BookingConsumer) Run(ctx context.Context) {
	for {
		fetches := c.client.PollFetches(ctx)
		if ctx.Err() != nil {
			return
		}
		if errs := fetches.Errors(); len(errs) > 0 {
			for _, fe := range errs {
				log.Printf("[booking-consumer] fetch error topic=%s partition=%d: %v", fe.Topic, fe.Partition, fe.Err)
			}
		}

		fetches.EachRecord(func(rec *kgo.Record) {
			if err := c.handleRecord(ctx, rec); err != nil {
				log.Printf("[booking-consumer] handle record error (key=%s): %v", string(rec.Key), err)
			}
		})
	}
}

func (c *BookingConsumer) handleRecord(ctx context.Context, rec *kgo.Record) error {
	var env EventEnvelope[BookingEventPayload]
	if err := json.Unmarshal(rec.Value, &env); err != nil {
		// Skip malformed payload without stalling the consumer group.
		log.Printf("[booking-consumer] skipping malformed event: %v", err)
		return nil
	}
	if env.EventID == "" || env.FlightID == "" || env.Payload.Source == "rival-platform" {
		return nil
	}
	seatRefSet := make(map[string]struct{})
	for _, id := range env.Payload.SeatDefinitionIDs {
		if id != "" {
			seatRefSet[id] = struct{}{}
		}
	}
	if len(seatRefSet) == 0 {
		if env.Payload.SeatDefinitionID != "" {
			seatRefSet[env.Payload.SeatDefinitionID] = struct{}{}
		} else if env.Payload.SeatID != "" {
			seatRefSet[env.Payload.SeatID] = struct{}{}
		}
	}

	seats := env.Payload.SeatCount
	if seats <= 0 {
		if len(seatRefSet) > 0 {
			seats = len(seatRefSet)
		} else {
			seats = 1
		}
	}

	var delta int
	switch env.EventType {
	case "booking.confirmed", "seat.booked":
		delta = seats
	case "booking.cancelled", "booking.expired", "seat.released":
		delta = -seats
	default:
		return nil
	}

	var shouldPublishPrice bool
	var currency string
	var updatedCabins, updatedAddons map[string]string

	if err := db.RunTransaction(ctx, c.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`INSERT INTO processed_booking_events (event_id, flight_id, event_type, seat_delta)
			 VALUES ($1, $2, $3, $4) ON CONFLICT (event_id) DO NOTHING`,
			env.EventID, env.FlightID, env.EventType, delta,
		)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return nil // duplicate delivery
		}

		for seatRefID := range seatRefSet {
			if delta > 0 {
				_, _ = tx.Exec(ctx,
					`INSERT INTO flight_seat_bookings (flight_id, seat_definition_id, booked_by)
					 VALUES ($1, $2, 'AEROLINK') ON CONFLICT DO NOTHING`,
					env.FlightID, seatRefID,
				)
			} else {
				_, _ = tx.Exec(ctx,
					`DELETE FROM flight_seat_bookings WHERE flight_id = $1 AND seat_definition_id = $2`,
					env.FlightID, seatRefID,
				)
			}
		}

		var booked, total int
		var cabinsRaw, addonsRaw []byte
		if err := tx.QueryRow(ctx,
			`SELECT booked_seats, total_seats, currency, cabin_fares, seat_addons
			 FROM flights WHERE id = $1 FOR UPDATE`,
			env.FlightID,
		).Scan(&booked, &total, &currency, &cabinsRaw, &addonsRaw); err != nil {
			return err
		}

		nextBooked := booked + delta
		if nextBooked < 0 {
			nextBooked = 0
		}
		if total > 0 && nextBooked > total {
			nextBooked = total
		}

		prevTier := loadTier(booked, total)
		nextTier := loadTier(nextBooked, total)

		if nextTier != prevTier {
			_ = json.Unmarshal(cabinsRaw, &updatedCabins)
			_ = json.Unmarshal(addonsRaw, &updatedAddons)
			factor := 1.0 + float64(nextTier-prevTier)*0.08
			for k, v := range updatedCabins {
				if p, err := strconv.ParseFloat(v, 64); err == nil {
					updatedCabins[k] = fmt.Sprintf("%.2f", math.Max(1500, math.Round(p*factor/10)*10))
				}
			}
			cJSON, _ := json.Marshal(updatedCabins)
			if _, err := tx.Exec(ctx,
				`UPDATE flights SET booked_seats = $1, cabin_fares = $2::jsonb, price_updated_at = NOW(), updated_at = NOW() WHERE id = $3`,
				nextBooked, string(cJSON), env.FlightID,
			); err != nil {
				return err
			}
			shouldPublishPrice = true
			return nil
		}

		_, err = tx.Exec(ctx,
			`UPDATE flights SET booked_seats = $1, updated_at = NOW() WHERE id = $2`,
			nextBooked, env.FlightID,
		)
		return err
	}); err != nil {
		return err
	}

	if shouldPublishPrice {
		priceEnv, err := NewEnvelope(EventFlightPriceUpdated, env.FlightID, time.Now().UTC(), FlightPriceUpdatedPayload{
			Currency:   currency,
			CabinFares: updatedCabins,
			SeatAddons: updatedAddons,
		})
		if err != nil {
			return err
		}
		return PublishJSON(ctx, c.producer, c.priceTopic, env.FlightID, priceEnv)
	}
	return nil
}

func loadTier(booked, total int) int {
	if total <= 0 {
		return 0
	}
	ratio := float64(booked) / float64(total)
	switch {
	case ratio >= 0.90:
		return 3
	case ratio >= 0.75:
		return 2
	case ratio >= 0.50:
		return 1
	default:
		return 0
	}
}
