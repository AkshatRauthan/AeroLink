package simulator

import (
	"context"
	"encoding/json"
	"log"
	"time"

	"aerolink/data-gen/internal/config"
	"aerolink/data-gen/internal/db"
	"aerolink/data-gen/internal/kafka"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ScheduleLeg struct {
	OriginAirportID      string `json:"originAirportId"`
	DestinationAirportID string `json:"destinationAirportId"`
	DurationMinutes      int    `json:"durationMinutes"`
	LayoverAfterMinutes  int    `json:"layoverAfterMinutes"`
	DistanceKM           int    `json:"distanceKm"`
}

type FlightSchedule struct {
	ID                 string
	FlightNumber       string
	ReturnFlightNumber string
	AirlineID          string
	AirlineIATA        string
	AirplaneID         string
	CabinLayoutID      string
	TotalSeats         int
	FirstDepartureUTC  time.Time
	PeriodHours        int
	HasReturn          bool
	ReturnAfterHours   int
	DefaultCurrency    string
	DefaultCabinFares  map[string]string
	DefaultSeatAddons  map[string]string
	Legs               []ScheduleLeg
}

type ScheduledFlightLeg struct {
	FlightNumber string
	LegIndex     int
	IsReturn     bool
	OriginID     string
	DestID       string
	DistanceKM   int
	DepartureUTC time.Time
	ArrivalUTC   time.Time
}

// ExpandScheduleCycle materializes all outbound and (if enabled) reverse return legs for a cycle.
func ExpandScheduleCycle(s FlightSchedule, cycleIndex int) []ScheduledFlightLeg {
	if len(s.Legs) == 0 {
		return nil
	}
	cycleStart := s.FirstDepartureUTC.UTC().Add(time.Duration(cycleIndex*s.PeriodHours) * time.Hour)
	out := make([]ScheduledFlightLeg, 0, len(s.Legs)*2)

	cursor := cycleStart
	var finalArrival time.Time
	for i, leg := range s.Legs {
		dep := cursor
		arr := dep.Add(time.Duration(leg.DurationMinutes) * time.Minute)
		out = append(out, ScheduledFlightLeg{
			FlightNumber: s.FlightNumber,
			LegIndex:     i,
			IsReturn:     false,
			OriginID:     leg.OriginAirportID,
			DestID:       leg.DestinationAirportID,
			DistanceKM:   leg.DistanceKM,
			DepartureUTC: dep,
			ArrivalUTC:   arr,
		})
		finalArrival = arr
		cursor = arr.Add(time.Duration(leg.LayoverAfterMinutes) * time.Minute)
	}

	if !s.HasReturn {
		return out
	}

	retNum := s.ReturnFlightNumber
	if retNum == "" {
		retNum = s.FlightNumber + "R"
	}

	cursor = finalArrival.Add(time.Duration(s.ReturnAfterHours) * time.Hour)
	for revIdx, i := 0, len(s.Legs)-1; i >= 0; revIdx, i = revIdx+1, i-1 {
		leg := s.Legs[i]
		dep := cursor
		arr := dep.Add(time.Duration(leg.DurationMinutes) * time.Minute)
		out = append(out, ScheduledFlightLeg{
			FlightNumber: retNum,
			LegIndex:     revIdx,
			IsReturn:     true,
			OriginID:     leg.DestinationAirportID,
			DestID:       leg.OriginAirportID,
			DistanceKM:   leg.DistanceKM,
			DepartureUTC: dep,
			ArrivalUTC:   arr,
		})
		if i > 0 {
			cursor = arr.Add(time.Duration(s.Legs[i-1].LayoverAfterMinutes) * time.Minute)
		}
	}

	return out
}

type Scheduler struct {
	pool     *pgxpool.Pool
	producer *kafka.Producer
	cfg      *config.Config
	rng      *RNG
}

func NewScheduler(pool *pgxpool.Pool, producer *kafka.Producer, cfg *config.Config, rng *RNG) *Scheduler {
	return &Scheduler{pool: pool, producer: producer, cfg: cfg, rng: rng}
}

func (s *Scheduler) Run(ctx context.Context) {
	// Run immediately after startup/seed, then periodically.
	if err := s.MaterializeHorizon(ctx); err != nil {
		log.Printf("[scheduler] initial horizon materialize error: %v", err)
	}

	horizonTicker := time.NewTicker(15 * time.Minute)
	sweepTicker := time.NewTicker(30 * time.Second)
	rivalTicker := time.NewTicker(5 * time.Second)
	defer horizonTicker.Stop()
	defer sweepTicker.Stop()
	defer rivalTicker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-horizonTicker.C:
			if err := s.MaterializeHorizon(ctx); err != nil {
				log.Printf("[scheduler] horizon materialize error: %v", err)
			}
		case <-sweepTicker.C:
			if err := s.SweepFares(ctx); err != nil {
				log.Printf("[scheduler] fare sweep error: %v", err)
			}
			if err := s.SweepStatuses(ctx); err != nil {
				log.Printf("[scheduler] status sweep error: %v", err)
			}
		case <-rivalTicker.C:
			if err := s.SimulateRivalBookings(ctx); err != nil {
				log.Printf("[scheduler] rival booking sim error: %v", err)
			}
		}
	}
}

func (s *Scheduler) MaterializeHorizon(ctx context.Context) error {
	rows, err := s.pool.Query(ctx, `
		SELECT fs.id::text, fs.flight_number, COALESCE(fs.return_flight_number, ''),
		       fs.airline_id::text, al.iata_code, fs.airplane_id::text, p.cabin_layout_id::text,
		       cl.total_seats, fs.first_departure_utc, fs.period_hours,
		       fs.has_return, fs.return_after_hours,
		       fs.default_currency, fs.default_cabin_fares, fs.default_seat_addons, fs.legs
		FROM flight_schedules fs
		JOIN airlines al ON al.id = fs.airline_id
		JOIN airplanes p ON p.id = fs.airplane_id
		JOIN cabin_layouts cl ON cl.id = p.cabin_layout_id
		WHERE fs.active = TRUE
	`)
	if err != nil {
		return err
	}
	defer rows.Close()

	var schedules []FlightSchedule
	for rows.Next() {
		var fs FlightSchedule
		var legsRaw, defaultCabinsRaw, defaultAddonsRaw []byte
		if err := rows.Scan(
			&fs.ID, &fs.FlightNumber, &fs.ReturnFlightNumber,
			&fs.AirlineID, &fs.AirlineIATA, &fs.AirplaneID, &fs.CabinLayoutID,
			&fs.TotalSeats, &fs.FirstDepartureUTC, &fs.PeriodHours,
			&fs.HasReturn, &fs.ReturnAfterHours,
			&fs.DefaultCurrency, &defaultCabinsRaw, &defaultAddonsRaw, &legsRaw,
		); err != nil {
			return err
		}
		if len(defaultCabinsRaw) > 0 {
			_ = json.Unmarshal(defaultCabinsRaw, &fs.DefaultCabinFares)
		}
		if len(defaultAddonsRaw) > 0 {
			_ = json.Unmarshal(defaultAddonsRaw, &fs.DefaultSeatAddons)
		}
		if err := json.Unmarshal(legsRaw, &fs.Legs); err != nil {
			return err
		}
		schedules = append(schedules, fs)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	now := time.Now().UTC()
	horizonEnd := now.Add(time.Duration(max(1, s.cfg.FlightHorizonDays)) * 24 * time.Hour)
	createdPayloads := make([]kafka.FlightCreatedPayload, 0)

	if err := db.RunTransaction(ctx, s.pool, func(tx pgx.Tx) error {
		for _, sched := range schedules {
			period := time.Duration(sched.PeriodHours) * time.Hour
			maxCycles := int(horizonEnd.Sub(sched.FirstDepartureUTC)/period) + 1
			for cycle := 0; cycle <= maxCycles; cycle++ {
				cycleStart := sched.FirstDepartureUTC.Add(time.Duration(cycle) * period)
				if cycleStart.After(horizonEnd) {
					break
				}
				if cycleStart.Before(now.Add(-24 * time.Hour)) {
					continue
				}

				for _, leg := range ExpandScheduleCycle(sched, cycle) {
					if leg.DepartureUTC.Before(now) || leg.DepartureUTC.After(horizonEnd) {
						continue
					}

					id, _ := uuid.NewV7()
					flightID := id.String()
					currency := sched.DefaultCurrency
					if currency == "" {
						currency = "INR"
					}
					cabinFares, seatAddons := ComputeInitialPricing(s.rng, leg.DistanceKM, sched.AirlineIATA, now, leg.DepartureUTC)
					if len(sched.DefaultCabinFares) > 0 {
						cabinFares = sched.DefaultCabinFares
					}
					if len(sched.DefaultSeatAddons) > 0 {
						seatAddons = sched.DefaultSeatAddons
					}
					cJSON, _ := json.Marshal(cabinFares)
					aJSON, _ := json.Marshal(seatAddons)
					tier := FlexiTier(now, leg.DepartureUTC)
					rivalTarget := 25 + s.rng.IntN(16) // 25%..40%

					tag, err := tx.Exec(ctx, `
						INSERT INTO flights (
							id, flight_number, airline_id, airplane_id,
							origin_airport_id, destination_airport_id,
							scheduled_departure_utc, scheduled_arrival_utc,
							status, currency, cabin_fares, seat_addons,
							base_cabin_fares, base_seat_addons,
							schedule_id, cycle_index, leg_index, is_return,
							total_seats, last_flexi_tier, rival_target_pct
						) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'scheduled',$9,$10::jsonb,$11::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18)
						ON CONFLICT (schedule_id, cycle_index, leg_index, is_return)
						WHERE schedule_id IS NOT NULL DO NOTHING
					`,
						flightID, leg.FlightNumber, sched.AirlineID, sched.AirplaneID,
						leg.OriginID, leg.DestID, leg.DepartureUTC, leg.ArrivalUTC,
						currency, string(cJSON), string(aJSON),
						sched.ID, cycle, leg.LegIndex, leg.IsReturn,
						sched.TotalSeats, tier, rivalTarget,
					)
					if err != nil {
						return err
					}
					if tag.RowsAffected() > 0 {
						createdPayloads = append(createdPayloads, kafka.FlightCreatedPayload{
							ID:                    flightID,
							FlightNumber:          leg.FlightNumber,
							AirlineID:             sched.AirlineID,
							AirplaneID:            sched.AirplaneID,
							CabinLayoutID:         sched.CabinLayoutID,
							OriginAirportID:       leg.OriginID,
							DestinationAirportID:  leg.DestID,
							ScheduledDepartureUTC: leg.DepartureUTC,
							ScheduledArrivalUTC:   leg.ArrivalUTC,
							Status:                "scheduled",
							Currency:              currency,
							CabinFares:            cabinFares,
							SeatAddons:            seatAddons,
						})
					}
				}
			}
		}
		return nil
	}); err != nil {
		return err
	}

	for _, p := range createdPayloads {
		env, err := kafka.NewEnvelope(kafka.EventFlightCreated, p.ID, now, p)
		if err != nil {
			return err
		}
		if err := kafka.PublishJSON(ctx, s.producer, s.cfg.KafkaTopicFlights, p.ID, env); err != nil {
			return err
		}
	}
	if len(createdPayloads) > 0 {
		log.Printf("[scheduler] materialized %d periodic flight legs within %d-day horizon", len(createdPayloads), s.cfg.FlightHorizonDays)
	}
	return nil
}

// SweepFares updates fares for flights that crossed into a higher flexi time tier.
func (s *Scheduler) SweepFares(ctx context.Context) error {
	now := time.Now().UTC()
	type priceUpdate struct {
		flightID string
		currency string
		cabins   map[string]string
		addons   map[string]string
	}
	var updates []priceUpdate

	if err := db.RunTransaction(ctx, s.pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id::text, scheduled_departure_utc, currency,
			       COALESCE(base_cabin_fares, cabin_fares),
			       COALESCE(base_seat_addons, seat_addons),
			       booked_seats, total_seats, last_flexi_tier
			FROM flights
			WHERE status IN ('scheduled','delayed')
			  AND scheduled_departure_utc > NOW()
			  AND scheduled_departure_utc <= NOW() + INTERVAL '7 days'
			LIMIT 100
			FOR UPDATE SKIP LOCKED
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		type rowItem struct {
			id          string
			dep         time.Time
			currency    string
			baseCabins  map[string]string
			baseAddons  map[string]string
			bookedSeats int
			totalSeats  int
			tier        int
		}
		var candidates []rowItem
		for rows.Next() {
			var it rowItem
			var cRaw, aRaw []byte
			if err := rows.Scan(&it.id, &it.dep, &it.currency, &cRaw, &aRaw, &it.bookedSeats, &it.totalSeats, &it.tier); err != nil {
				return err
			}
			_ = json.Unmarshal(cRaw, &it.baseCabins)
			_ = json.Unmarshal(aRaw, &it.baseAddons)
			candidates = append(candidates, it)
		}
		if err := rows.Err(); err != nil {
			return err
		}

		for _, it := range candidates {
			nextTier := FlexiTier(now, it.dep)
			if nextTier <= it.tier {
				continue
			}
			nextCabins, nextAddons := ComputeFlexiFares(it.baseCabins, it.baseAddons, it.bookedSeats, it.totalSeats, now, it.dep, false)
			cJSON, _ := json.Marshal(nextCabins)
			aJSON, _ := json.Marshal(nextAddons)
			if _, err := tx.Exec(ctx, `
				UPDATE flights
				SET cabin_fares = $1::jsonb, seat_addons = $2::jsonb, last_flexi_tier = $3, price_updated_at = NOW(), updated_at = NOW()
				WHERE id = $4
			`, string(cJSON), string(aJSON), nextTier, it.id); err != nil {
				return err
			}
			updates = append(updates, priceUpdate{
				flightID: it.id,
				currency: it.currency,
				cabins:   nextCabins,
				addons:   nextAddons,
			})
		}
		return nil
	}); err != nil {
		return err
	}

	for _, u := range updates {
		env, err := kafka.NewEnvelope(kafka.EventFlightPriceUpdated, u.flightID, now, kafka.FlightPriceUpdatedPayload{
			Currency:   u.currency,
			CabinFares: u.cabins,
			SeatAddons: u.addons,
		})
		if err != nil {
			return err
		}
		if err := kafka.PublishJSON(ctx, s.producer, s.cfg.KafkaTopicPrices, u.flightID, env); err != nil {
			return err
		}
	}
	return nil
}

// SweepStatuses progresses flights to departed/arrived when their scheduled times pass.
func (s *Scheduler) SweepStatuses(ctx context.Context) error {
	now := time.Now().UTC()
	type statusEvent struct {
		flightID string
		payload  kafka.FlightStatusUpdatedPayload
	}
	var events []statusEvent

	if err := db.RunTransaction(ctx, s.pool, func(tx pgx.Tx) error {
		depRows, err := tx.Query(ctx, `
			UPDATE flights
			SET status = 'departed', actual_departure_utc = $1, updated_at = NOW()
			WHERE status IN ('scheduled','delayed') AND scheduled_departure_utc <= $1
			RETURNING id::text
		`, now)
		if err != nil {
			return err
		}
		for depRows.Next() {
			var id string
			if err := depRows.Scan(&id); err != nil {
				depRows.Close()
				return err
			}
			t := now
			events = append(events, statusEvent{
				flightID: id,
				payload:  kafka.FlightStatusUpdatedPayload{Status: "departed", ActualDepartureUTC: &t},
			})
		}
		depRows.Close()

		arrRows, err := tx.Query(ctx, `
			UPDATE flights
			SET status = 'arrived', actual_arrival_utc = $1, updated_at = NOW()
			WHERE status = 'departed' AND scheduled_arrival_utc <= $1
			RETURNING id::text
		`, now)
		if err != nil {
			return err
		}
		for arrRows.Next() {
			var id string
			if err := arrRows.Scan(&id); err != nil {
				arrRows.Close()
				return err
			}
			t := now
			events = append(events, statusEvent{
				flightID: id,
				payload:  kafka.FlightStatusUpdatedPayload{Status: "arrived", ActualArrivalUTC: &t},
			})
		}
		arrRows.Close()
		return nil
	}); err != nil {
		return err
	}

	for _, ev := range events {
		env, err := kafka.NewEnvelope(kafka.EventFlightStatusUpdated, ev.flightID, now, ev.payload)
		if err != nil {
			return err
		}
		if err := kafka.PublishJSON(ctx, s.producer, s.cfg.KafkaTopicFlights, ev.flightID, env); err != nil {
			return err
		}
	}
	return nil
}

// SimulateRivalBookings gradually books 25-40% of seats per flight across separate
// booking.confirmed events to simulate rival platform traffic and trigger flexi pricing.
func (s *Scheduler) SimulateRivalBookings(ctx context.Context) error {
	now := time.Now().UTC()

	type rivalSeatEvent struct {
		flightID         string
		seatDefinitionID string
		seatNumber       string
	}
	type priceUpdate struct {
		flightID string
		currency string
		cabins   map[string]string
		addons   map[string]string
	}

	var seatEvents []rivalSeatEvent
	var priceUpdates []priceUpdate

	if err := db.RunTransaction(ctx, s.pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT f.id::text, f.airplane_id::text, f.scheduled_departure_utc,
			       f.currency, COALESCE(f.base_cabin_fares, f.cabin_fares),
			       COALESCE(f.base_seat_addons, f.seat_addons),
			       f.booked_seats, f.total_seats, f.rival_target_pct
			FROM flights f
			WHERE f.status IN ('scheduled', 'delayed')
			  AND f.scheduled_departure_utc > NOW()
			  AND f.total_seats > 0
			  AND (f.booked_seats * 100) < (f.total_seats * f.rival_target_pct)
			ORDER BY f.scheduled_departure_utc ASC
			LIMIT 12
			FOR UPDATE SKIP LOCKED
		`)
		if err != nil {
			return err
		}

		type cand struct {
			id          string
			airplaneID  string
			dep         time.Time
			currency    string
			baseCabins  map[string]string
			baseAddons  map[string]string
			bookedSeats int
			totalSeats  int
			targetPct   int
		}
		var cands []cand
		for rows.Next() {
			var c cand
			var cRaw, aRaw []byte
			if err := rows.Scan(&c.id, &c.airplaneID, &c.dep, &c.currency, &cRaw, &aRaw, &c.bookedSeats, &c.totalSeats, &c.targetPct); err != nil {
				rows.Close()
				return err
			}
			_ = json.Unmarshal(cRaw, &c.baseCabins)
			_ = json.Unmarshal(aRaw, &c.baseAddons)
			cands = append(cands, c)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		for _, c := range cands {
			targetSeats := (c.totalSeats * c.targetPct) / 100
			remaining := targetSeats - c.bookedSeats
			if remaining <= 0 {
				continue
			}
			batchSize := 1 + s.rng.IntN(4) // 1..4 seats per tick per flight
			if batchSize > remaining {
				batchSize = remaining
			}

			seatRows, err := tx.Query(ctx, `
				SELECT sd.id::text, sd.seat_number
				FROM airplanes a
				JOIN seat_definitions sd ON sd.cabin_layout_id = a.cabin_layout_id
				LEFT JOIN flight_seat_bookings fsb
				  ON fsb.flight_id = $1 AND fsb.seat_definition_id = sd.id
				WHERE a.id = $2
				  AND sd.is_blocked = FALSE
				  AND fsb.seat_definition_id IS NULL
				ORDER BY random()
				LIMIT $3
			`, c.id, c.airplaneID, batchSize)
			if err != nil {
				return err
			}

			var picked []rivalSeatEvent
			for seatRows.Next() {
				var ev rivalSeatEvent
				ev.flightID = c.id
				if err := seatRows.Scan(&ev.seatDefinitionID, &ev.seatNumber); err != nil {
					seatRows.Close()
					return err
				}
				picked = append(picked, ev)
			}
			seatRows.Close()
			if len(picked) == 0 {
				continue
			}

			inserted := 0
			for _, ev := range picked {
				tag, err := tx.Exec(ctx, `
					INSERT INTO flight_seat_bookings (flight_id, seat_definition_id, booked_by)
					VALUES ($1, $2, 'RIVAL_PLATFORM')
					ON CONFLICT DO NOTHING
				`, ev.flightID, ev.seatDefinitionID)
				if err != nil {
					return err
				}
				if tag.RowsAffected() > 0 {
					inserted++
					seatEvents = append(seatEvents, ev)
				}
			}
			if inserted == 0 {
				continue
			}

			newBooked := c.bookedSeats + inserted
			if newBooked > c.totalSeats {
				newBooked = c.totalSeats
			}
			oldMult := LoadFactorMultiplier(c.bookedSeats, c.totalSeats)
			newMult := LoadFactorMultiplier(newBooked, c.totalSeats)

			if newMult > oldMult && len(c.baseCabins) > 0 {
				nextCabins, nextAddons := ComputeFlexiFares(c.baseCabins, c.baseAddons, newBooked, c.totalSeats, now, c.dep, false)
				cJSON, _ := json.Marshal(nextCabins)
				aJSON, _ := json.Marshal(nextAddons)
				if _, err := tx.Exec(ctx, `
					UPDATE flights
					SET booked_seats = $1, cabin_fares = $2::jsonb, seat_addons = $3::jsonb, price_updated_at = NOW(), updated_at = NOW()
					WHERE id = $4
				`, newBooked, string(cJSON), string(aJSON), c.id); err != nil {
					return err
				}
				priceUpdates = append(priceUpdates, priceUpdate{
					flightID: c.id,
					currency: c.currency,
					cabins:   nextCabins,
					addons:   nextAddons,
				})
			} else {
				if _, err := tx.Exec(ctx, `
					UPDATE flights SET booked_seats = $1, updated_at = NOW() WHERE id = $2
				`, newBooked, c.id); err != nil {
					return err
				}
			}
		}
		return nil
	}); err != nil {
		return err
	}

	for _, ev := range seatEvents {
		env, err := kafka.NewEnvelope("booking.confirmed", ev.flightID, now, map[string]any{
			"flightId":         ev.flightID,
			"seatDefinitionId": ev.seatDefinitionID,
			"seatId":           ev.seatDefinitionID,
			"seatNumber":       ev.seatNumber,
			"seatCount":        1,
			"source":           "rival-platform",
		})
		if err != nil {
			return err
		}
		if err := kafka.PublishJSON(ctx, s.producer, s.cfg.KafkaTopicBookings, ev.flightID, env); err != nil {
			return err
		}
	}

	for _, u := range priceUpdates {
		env, err := kafka.NewEnvelope(kafka.EventFlightPriceUpdated, u.flightID, now, kafka.FlightPriceUpdatedPayload{
			Currency:   u.currency,
			CabinFares: u.cabins,
			SeatAddons: u.addons,
		})
		if err != nil {
			return err
		}
		if err := kafka.PublishJSON(ctx, s.producer, s.cfg.KafkaTopicPrices, u.flightID, env); err != nil {
			return err
		}
	}

	return nil
}
