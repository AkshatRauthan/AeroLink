package simulator

import (
	"context"
	"fmt"
	"time"

	"aerolink/data-gen/internal/db"
	"aerolink/data-gen/internal/kafka"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ReplayRequest struct {
	From   time.Time `json:"from"`
	To     time.Time `json:"to"`
	DryRun bool      `json:"dryRun,omitempty"`
}

type ReplayResult struct {
	TotalReplayed int            `json:"totalReplayed"`
	ByEventType   map[string]int `json:"byEventType"`
	DryRun        bool           `json:"dryRun"`
}

type Replayer struct {
	pool     *pgxpool.Pool
	producer *kafka.Producer
}

func NewReplayer(pool *pgxpool.Pool, producer *kafka.Producer) *Replayer {
	return &Replayer{pool: pool, producer: producer}
}

// ReplayBetween replays all events emitted between [from, to] in strict topological
// dependency order so downstream consumers never violate foreign-key constraints.
func (r *Replayer) ReplayBetween(ctx context.Context, req ReplayRequest) (ReplayResult, error) {
	if req.To.Before(req.From) {
		return ReplayResult{}, fmt.Errorf("'to' timestamp must be >= 'from'")
	}

	rows, err := r.pool.Query(ctx, `
		SELECT event_id::text, event_type, topic, partition_key, payload, occurred_at
		FROM emitted_events
		WHERE published_at >= $1 AND published_at <= $2
		ORDER BY
			CASE event_type
				WHEN 'reference.cities.upserted'          THEN 1
				WHEN 'reference.airports.upserted'        THEN 2
				WHEN 'reference.airplane_models.upserted' THEN 3
				WHEN 'reference.airlines.upserted'        THEN 4
				WHEN 'reference.cabin_layout.created'     THEN 5
				WHEN 'reference.airplanes.upserted'       THEN 6
				WHEN 'flight.created'                     THEN 7
				WHEN 'flight.schedule.updated'            THEN 8
				WHEN 'flight.status.updated'              THEN 9
				WHEN 'flight.price.updated'               THEN 10
				ELSE 99
			END ASC,
			occurred_at ASC
	`, req.From.UTC(), req.To.UTC())
	if err != nil {
		return ReplayResult{}, fmt.Errorf("query emitted_events: %w", err)
	}
	defer rows.Close()

	type replayItem struct {
		eventID    string
		eventType  string
		topic      string
		partKey    string
		payload    []byte
		occurredAt time.Time
	}

	var items []replayItem
	counts := make(map[string]int)
	for rows.Next() {
		var it replayItem
		if err := rows.Scan(&it.eventID, &it.eventType, &it.topic, &it.partKey, &it.payload, &it.occurredAt); err != nil {
			return ReplayResult{}, err
		}
		items = append(items, it)
		counts[it.eventType]++
	}
	if err := rows.Err(); err != nil {
		return ReplayResult{}, err
	}

	if !req.DryRun {
		prevStage := ""
		for _, it := range items {
			stage := ""
			switch it.eventType {
			case "reference.airplanes.upserted":
				stage = "airplanes"
			case "flight.created":
				stage = "flights"
			}
			// Cross-topic barrier: wait briefly before publishing child entities on a different topic
			// so downstream consumers commit parent rows (cabin_layouts -> airplanes -> flights).
			if stage != "" && stage != prevStage {
				select {
				case <-ctx.Done():
					return ReplayResult{}, ctx.Err()
				case <-time.After(1200 * time.Millisecond):
				}
				prevStage = stage
			}
			if err := r.producer.Publish(ctx, it.topic, it.partKey, it.eventID, it.eventType, it.occurredAt, it.payload); err != nil {
				return ReplayResult{}, err
			}
		}
	}

	return ReplayResult{
		TotalReplayed: len(items),
		ByEventType:   counts,
		DryRun:        req.DryRun,
	}, nil
}

// ResetAndReseed truncates all simulation tables and runs a fresh deterministic seed.
func ResetAndReseed(ctx context.Context, pool *pgxpool.Pool, seeder *Seeder, scheduler *Scheduler, rng *RNG, seed *uint64) error {
	if seed != nil {
		rng.Reseed(*seed)
	}

	if err := db.RunTransaction(ctx, pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			TRUNCATE TABLE
				emitted_events,
				processed_booking_events,
				flights,
				flight_schedules,
				routes,
				airplanes,
				seat_definitions,
				cabin_zones,
				cabin_layouts,
				airplane_models,
				airlines,
				airports,
				cities
			CASCADE
		`)
		return err
	}); err != nil {
		return fmt.Errorf("truncate tables: %w", err)
	}

	if err := seeder.Run(ctx); err != nil {
		return err
	}
	return scheduler.MaterializeHorizon(ctx)
}
