package simulator

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"aerolink/data-gen/internal/config"
	"aerolink/data-gen/internal/db"
	"aerolink/data-gen/internal/kafka"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type EngineStatus struct {
	Mode            string `json:"mode"`
	EventsPerSecond int    `json:"eventsPerSecond"`
	Paused          bool   `json:"paused"`
	Seed            uint64 `json:"seed"`
	BurstRemainingS int    `json:"burstRemainingSeconds,omitempty"`
}

type ScenarioRequest struct {
	Mode          string  `json:"mode"`
	Rate          *int    `json:"rate,omitempty"`
	BurstDuration *int    `json:"burstDurationSeconds,omitempty"`
	Seed          *uint64 `json:"seed,omitempty"`
}

type InjectRequest struct {
	FlightID     string `json:"flightId,omitempty"`
	Action       string `json:"action"` // delay | cancel | price_surge | duplicate
	DelayMinutes int    `json:"delayMinutes,omitempty"`
	Reason       string `json:"reason,omitempty"`
}

type Engine struct {
	pool     *pgxpool.Pool
	producer *kafka.Producer
	cfg      *config.Config
	rng      *RNG

	mu           sync.RWMutex
	mode         string
	prevMode     string
	rate         int
	prevRate     int
	paused       bool
	burstUntil   time.Time
	seeder       *Seeder
}

func NewEngine(pool *pgxpool.Pool, producer *kafka.Producer, cfg *config.Config, rng *RNG, seeder *Seeder) *Engine {
	return &Engine{
		pool:     pool,
		producer: producer,
		cfg:      cfg,
		rng:      rng,
		mode:     cfg.GenMode,
		prevMode: "normal",
		rate:     cfg.EventsPerSecond,
		prevRate: cfg.EventsPerSecond,
		seeder:   seeder,
	}
}

func (e *Engine) Status() EngineStatus {
	e.mu.RLock()
	defer e.mu.RUnlock()
	rem := 0
	if e.mode == "burst" && !e.burstUntil.IsZero() {
		if d := time.Until(e.burstUntil).Seconds(); d > 0 {
			rem = int(d)
		}
	}
	return EngineStatus{
		Mode:            e.mode,
		EventsPerSecond: e.rate,
		Paused:          e.paused,
		Seed:            e.rng.Seed(),
		BurstRemainingS: rem,
	}
}

func (e *Engine) Pause() {
	e.mu.Lock()
	e.paused = true
	e.mu.Unlock()
}

func (e *Engine) Resume() {
	e.mu.Lock()
	e.paused = false
	e.mu.Unlock()
}

func (e *Engine) SetScenario(req ScenarioRequest) error {
	switch req.Mode {
	case "seed", "normal", "burst", "chaos":
	default:
		return fmt.Errorf("invalid mode %q", req.Mode)
	}

	e.mu.Lock()
	defer e.mu.Unlock()

	if req.Seed != nil {
		e.rng.Reseed(*req.Seed)
	}

	if req.Mode == "burst" {
		if e.mode != "burst" {
			e.prevMode = e.mode
			e.prevRate = e.rate
		}
		burstRate := 60
		if req.Rate != nil && *req.Rate > 0 {
			burstRate = *req.Rate
		}
		dur := 45 * time.Second
		if req.BurstDuration != nil && *req.BurstDuration > 0 {
			dur = time.Duration(*req.BurstDuration) * time.Second
		}
		e.mode = "burst"
		e.rate = burstRate
		e.burstUntil = time.Now().Add(dur)
		return nil
	}

	e.mode = req.Mode
	e.burstUntil = time.Time{}
	if req.Rate != nil && *req.Rate > 0 {
		e.rate = *req.Rate
	}
	return nil
}

func (e *Engine) Run(ctx context.Context) {
	if err := e.seeder.Run(ctx); err != nil {
		log.Printf("[engine] initial seed error: %v", err)
	}

	for {
		e.mu.Lock()
		if e.mode == "burst" && !e.burstUntil.IsZero() && time.Now().After(e.burstUntil) {
			log.Printf("[engine] burst finished, reverting to mode=%s rate=%d", e.prevMode, e.prevRate)
			e.mode = e.prevMode
			e.rate = e.prevRate
			e.burstUntil = time.Time{}
		}
		mode := e.mode
		rate := e.rate
		paused := e.paused
		e.mu.Unlock()

		interval := time.Second / time.Duration(max(1, rate))
		if interval < 5*time.Millisecond {
			interval = 5 * time.Millisecond
		}

		select {
		case <-ctx.Done():
			return
		case <-time.After(interval):
			if paused || mode == "seed" {
				continue
			}
			if err := e.step(ctx, mode); err != nil {
				log.Printf("[engine] step error (mode=%s): %v", mode, err)
			}
		}
	}
}

func (e *Engine) step(ctx context.Context, mode string) error {
	if mode == "chaos" && e.rng.Float64() < 0.30 {
		return e.emitChaosEvent(ctx)
	}

	roll := e.rng.IntN(100)
	switch {
	case roll < 70:
		return e.emitRandomPriceUpdate(ctx, false, false)
	case roll < 90:
		if e.rng.IntN(2) == 0 {
			return e.emitRandomStatusUpdate(ctx, false, "")
		}
		return e.emitRandomScheduleUpdate(ctx)
	case roll < 98:
		return e.emitNewFlight(ctx)
	default:
		return e.emitRandomStatusUpdate(ctx, true, "operational disruption")
	}
}

func (e *Engine) InjectEvent(ctx context.Context, req InjectRequest) error {
	switch req.Action {
	case "duplicate":
		return e.replayDuplicate(ctx)
	case "price_surge":
		if req.FlightID != "" {
			return e.emitPriceUpdateForFlight(ctx, req.FlightID, true, false)
		}
		return e.emitRandomPriceUpdate(ctx, true, false)
	case "delay":
		delayMin := req.DelayMinutes
		if delayMin <= 0 {
			delayMin = 45
		}
		reason := req.Reason
		if reason == "" {
			reason = "air traffic control delay"
		}
		if req.FlightID != "" {
			return e.delayFlight(ctx, req.FlightID, delayMin, reason)
		}
		return e.emitRandomStatusUpdate(ctx, true, reason)
	case "cancel":
		reason := req.Reason
		if reason == "" {
			reason = "weather cancellation"
		}
		if req.FlightID != "" {
			return e.cancelFlight(ctx, req.FlightID, reason)
		}
		return e.emitRandomStatusUpdate(ctx, true, reason)
	default:
		return fmt.Errorf("unsupported action %q", req.Action)
	}
}

func (e *Engine) emitRandomPriceUpdate(ctx context.Context, surge bool, stale bool) error {
	var flightID string
	err := e.pool.QueryRow(ctx,
		`SELECT id::text FROM flights WHERE status IN ('scheduled','delayed') ORDER BY RANDOM() LIMIT 1`,
	).Scan(&flightID)
	if err != nil {
		return err
	}
	return e.emitPriceUpdateForFlight(ctx, flightID, surge, stale)
}

func (e *Engine) emitPriceUpdateForFlight(ctx context.Context, flightID string, surge bool, stale bool) error {
	now := time.Now().UTC()
	var currency string
	var nextCabins, nextAddons map[string]string

	if err := db.RunTransaction(ctx, e.pool, func(tx pgx.Tx) error {
		var dep time.Time
		var cabinsRaw, addonsRaw []byte
		if err := tx.QueryRow(ctx,
			`SELECT scheduled_departure_utc, currency, cabin_fares, seat_addons FROM flights WHERE id = $1 FOR UPDATE`,
			flightID,
		).Scan(&dep, &currency, &cabinsRaw, &addonsRaw); err != nil {
			return err
		}

		var cabins, addons map[string]string
		_ = json.Unmarshal(cabinsRaw, &cabins)
		_ = json.Unmarshal(addonsRaw, &addons)

		nextCabins, nextAddons = ComputeFlexiFareTick(e.rng, cabins, addons, now, dep, surge)
		if stale {
			return nil
		}

		cJSON, _ := json.Marshal(nextCabins)
		aJSON, _ := json.Marshal(nextAddons)
		_, err := tx.Exec(ctx,
			`UPDATE flights SET cabin_fares = $1::jsonb, seat_addons = $2::jsonb, price_updated_at = NOW(), updated_at = NOW() WHERE id = $3`,
			string(cJSON), string(aJSON), flightID,
		)
		return err
	}); err != nil {
		return err
	}

	occurredAt := now
	if stale {
		occurredAt = now.Add(-time.Duration(5+e.rng.IntN(25)) * time.Minute)
	}

	env, err := kafka.NewEnvelope(kafka.EventFlightPriceUpdated, flightID, occurredAt, kafka.FlightPriceUpdatedPayload{
		Currency:   currency,
		CabinFares: nextCabins,
		SeatAddons: nextAddons,
	})
	if err != nil {
		return err
	}
	return kafka.PublishJSON(ctx, e.producer, e.cfg.KafkaTopicPrices, flightID, env)
}

func (e *Engine) emitRandomScheduleUpdate(ctx context.Context) error {
	var flightID string
	var newDep, newArr time.Time

	if err := db.RunTransaction(ctx, e.pool, func(tx pgx.Tx) error {
		var dep, arr time.Time
		if err := tx.QueryRow(ctx,
			`SELECT id::text, scheduled_departure_utc, scheduled_arrival_utc
			 FROM flights WHERE status IN ('scheduled','delayed') ORDER BY RANDOM() LIMIT 1 FOR UPDATE`,
		).Scan(&flightID, &dep, &arr); err != nil {
			return err
		}

		shift := time.Duration(10+e.rng.IntN(35)) * time.Minute
		newDep = dep.Add(shift)
		newArr = arr.Add(shift)

		_, err := tx.Exec(ctx,
			`UPDATE flights SET scheduled_departure_utc = $1, scheduled_arrival_utc = $2, updated_at = NOW() WHERE id = $3`,
			newDep, newArr, flightID,
		)
		return err
	}); err != nil {
		return err
	}

	env, err := kafka.NewEnvelope(kafka.EventFlightScheduleUpdated, flightID, time.Now().UTC(), kafka.FlightScheduleUpdatedPayload{
		ScheduledDepartureUTC: newDep,
		ScheduledArrivalUTC:   newArr,
	})
	if err != nil {
		return err
	}
	return kafka.PublishJSON(ctx, e.producer, e.cfg.KafkaTopicFlights, flightID, env)
}

func (e *Engine) emitRandomStatusUpdate(ctx context.Context, severe bool, reason string) error {
	now := time.Now().UTC()
	var flightID, next string
	var delayMap map[string]any
	var actualDep, actualArr *time.Time
	var changed bool

	if err := db.RunTransaction(ctx, e.pool, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx,
			`SELECT id::text, status FROM flights WHERE status IN ('scheduled','delayed','departed') ORDER BY RANDOM() LIMIT 1 FOR UPDATE`,
		).Scan(&flightID, &status); err != nil {
			return err
		}

		next = NextValidStatus(e.rng, status, severe)
		if next == status {
			return nil
		}
		changed = true

		switch next {
		case "cancelled":
			if reason == "" {
				reason = "operational cancellation"
			}
			delayMap = map[string]any{"reason": reason}
			delayJSON, _ := json.Marshal(delayMap)
			_, err := tx.Exec(ctx,
				`UPDATE flights SET status = 'cancelled', delay_reason = $1::jsonb, updated_at = NOW() WHERE id = $2`,
				string(delayJSON), flightID,
			)
			return err
		case "delayed":
			if reason == "" {
				reason = "late incoming aircraft"
			}
			delayMap = map[string]any{"reason": reason, "delayMinutes": 20 + e.rng.IntN(70)}
			delayJSON, _ := json.Marshal(delayMap)
			_, err := tx.Exec(ctx,
				`UPDATE flights SET status = 'delayed', delay_reason = $1::jsonb, updated_at = NOW() WHERE id = $2`,
				string(delayJSON), flightID,
			)
			return err
		case "departed":
			actualDep = &now
			_, err := tx.Exec(ctx,
				`UPDATE flights SET status = 'departed', actual_departure_utc = $1, updated_at = NOW() WHERE id = $2`,
				now, flightID,
			)
			return err
		case "arrived":
			actualArr = &now
			_, err := tx.Exec(ctx,
				`UPDATE flights SET status = 'arrived', actual_arrival_utc = $1, updated_at = NOW() WHERE id = $2`,
				now, flightID,
			)
			return err
		}
		return nil
	}); err != nil {
		return err
	}

	if !changed {
		return nil
	}

	env, err := kafka.NewEnvelope(kafka.EventFlightStatusUpdated, flightID, now, kafka.FlightStatusUpdatedPayload{
		Status:             next,
		DelayReason:        delayMap,
		ActualDepartureUTC: actualDep,
		ActualArrivalUTC:   actualArr,
	})
	if err != nil {
		return err
	}
	return kafka.PublishJSON(ctx, e.producer, e.cfg.KafkaTopicFlights, flightID, env)
}

func (e *Engine) delayFlight(ctx context.Context, flightID string, delayMin int, reason string) error {
	delayMap := map[string]any{"reason": reason, "delayMinutes": delayMin}
	delayJSON, _ := json.Marshal(delayMap)

	if err := db.RunTransaction(ctx, e.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`UPDATE flights SET status = 'delayed', delay_reason = $1::jsonb, updated_at = NOW() WHERE id = $2 AND status IN ('scheduled','delayed')`,
			string(delayJSON), flightID,
		)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return fmt.Errorf("flight %s not found or cannot be delayed in current status", flightID)
		}
		return nil
	}); err != nil {
		return err
	}

	env, err := kafka.NewEnvelope(kafka.EventFlightStatusUpdated, flightID, time.Now().UTC(), kafka.FlightStatusUpdatedPayload{
		Status:      "delayed",
		DelayReason: delayMap,
	})
	if err != nil {
		return err
	}
	return kafka.PublishJSON(ctx, e.producer, e.cfg.KafkaTopicFlights, flightID, env)
}

func (e *Engine) cancelFlight(ctx context.Context, flightID string, reason string) error {
	delayMap := map[string]any{"reason": reason}
	delayJSON, _ := json.Marshal(delayMap)

	if err := db.RunTransaction(ctx, e.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`UPDATE flights SET status = 'cancelled', delay_reason = $1::jsonb, updated_at = NOW() WHERE id = $2 AND status IN ('scheduled','delayed')`,
			string(delayJSON), flightID,
		)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return fmt.Errorf("flight %s not found or cannot be cancelled in current status", flightID)
		}
		return nil
	}); err != nil {
		return err
	}

	env, err := kafka.NewEnvelope(kafka.EventFlightStatusUpdated, flightID, time.Now().UTC(), kafka.FlightStatusUpdatedPayload{
		Status:      "cancelled",
		DelayReason: delayMap,
	})
	if err != nil {
		return err
	}
	return kafka.PublishJSON(ctx, e.producer, e.cfg.KafkaTopicFlights, flightID, env)
}

func (e *Engine) emitNewFlight(ctx context.Context) error {
	now := time.Now().UTC()
	var payload kafka.FlightCreatedPayload

	if err := db.RunTransaction(ctx, e.pool, func(tx pgx.Tx) error {
		var planeID, airlineID, layoutID, airlineIATA string
		if err := tx.QueryRow(ctx,
			`SELECT p.id::text, p.airline_id::text, p.cabin_layout_id::text, al.iata_code
			 FROM airplanes p JOIN airlines al ON al.id = p.airline_id
			 WHERE p.status = 'ACTIVE' ORDER BY RANDOM() LIMIT 1`,
		).Scan(&planeID, &airlineID, &layoutID, &airlineIATA); err != nil {
			return err
		}

		var origID, destID string
		var distKM, durMin int
		if err := tx.QueryRow(ctx,
			`SELECT origin_airport_id::text, destination_airport_id::text, distance_km, typical_duration_min
			 FROM routes ORDER BY RANDOM() LIMIT 1`,
		).Scan(&origID, &destID, &distKM, &durMin); err != nil {
			return err
		}

		dep := now.Add(time.Duration(12+e.rng.IntN(24*14)) * time.Hour).Truncate(time.Minute)
		arr := dep.Add(time.Duration(durMin) * time.Minute)
		cabinFares, seatAddons := ComputeInitialPricing(e.rng, distKM, airlineIATA, now, dep)

		id, _ := uuid.NewV7()
		flightID := id.String()
		flightNum := fmt.Sprintf("%s-%d", airlineIATA, 100+e.rng.IntN(899))

		cJSON, _ := json.Marshal(cabinFares)
		aJSON, _ := json.Marshal(seatAddons)
		if _, err := tx.Exec(ctx,
			`INSERT INTO flights (id, flight_number, airline_id, airplane_id, origin_airport_id, destination_airport_id, scheduled_departure_utc, scheduled_arrival_utc, status, currency, cabin_fares, seat_addons)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'scheduled','INR',$9::jsonb,$10::jsonb)`,
			flightID, flightNum, airlineID, planeID, origID, destID, dep, arr, string(cJSON), string(aJSON),
		); err != nil {
			return err
		}

		payload = kafka.FlightCreatedPayload{
			ID:                    flightID,
			FlightNumber:          flightNum,
			AirlineID:             airlineID,
			AirplaneID:            planeID,
			CabinLayoutID:         layoutID,
			OriginAirportID:       origID,
			DestinationAirportID:  destID,
			ScheduledDepartureUTC: dep,
			ScheduledArrivalUTC:   arr,
			Status:                "scheduled",
			Currency:              "INR",
			CabinFares:            cabinFares,
			SeatAddons:            seatAddons,
		}
		return nil
	}); err != nil {
		return err
	}

	env, err := kafka.NewEnvelope(kafka.EventFlightCreated, payload.ID, now, payload)
	if err != nil {
		return err
	}
	return kafka.PublishJSON(ctx, e.producer, e.cfg.KafkaTopicFlights, payload.ID, env)
}

func (e *Engine) emitChaosEvent(ctx context.Context) error {
	if e.rng.IntN(2) == 0 {
		return e.replayDuplicate(ctx)
	}
	return e.emitRandomPriceUpdate(ctx, false, true)
}

func (e *Engine) replayDuplicate(ctx context.Context) error {
	var eventID, eventType, topic, partKey string
	var payload []byte
	var occurredAt time.Time
	err := e.pool.QueryRow(ctx,
		`SELECT event_id::text, event_type, topic, partition_key, payload, occurred_at
		 FROM emitted_events ORDER BY RANDOM() LIMIT 1`,
	).Scan(&eventID, &eventType, &topic, &partKey, &payload, &occurredAt)
	if err != nil {
		return err
	}
	return e.producer.Publish(ctx, topic, partKey, eventID, eventType, occurredAt, payload)
}

// NextValidStatus enforces monotonic flight lifecycle transitions.
func NextValidStatus(rng *RNG, current string, severe bool) string {
	switch current {
	case "scheduled":
		if severe {
			if rng.IntN(3) == 0 {
				return "cancelled"
			}
			return "delayed"
		}
		if rng.IntN(4) == 0 {
			return "delayed"
		}
		return "departed"
	case "delayed":
		if severe && rng.IntN(2) == 0 {
			return "cancelled"
		}
		return "departed"
	case "departed":
		return "arrived"
	default:
		return current
	}
}
