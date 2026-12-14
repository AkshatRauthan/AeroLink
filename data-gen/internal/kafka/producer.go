package kafka

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"aerolink/data-gen/internal/metrics"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/twmb/franz-go/pkg/kgo"
)

type Producer struct {
	client *kgo.Client
	pool   *pgxpool.Pool
}

func NewProducer(brokers []string, pool *pgxpool.Pool) (*Producer, error) {
	client, err := kgo.NewClient(
		kgo.SeedBrokers(brokers...),
		kgo.AllowAutoTopicCreation(),
		kgo.ProducerBatchCompression(kgo.GzipCompression()),
	)
	if err != nil {
		return nil, fmt.Errorf("create kafka client: %w", err)
	}
	return &Producer{client: client, pool: pool}, nil
}

func (p *Producer) Ping(ctx context.Context) error {
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return p.client.Ping(pingCtx)
}

func (p *Producer) Close() {
	p.client.Close()
}

func (p *Producer) Publish(ctx context.Context, topic, partitionKey string, eventID, eventType string, occurredAt time.Time, payloadBytes []byte) error {
	rec := &kgo.Record{
		Topic: topic,
		Key:   []byte(partitionKey),
		Value: payloadBytes,
	}

	if err := p.client.ProduceSync(ctx, rec).FirstErr(); err != nil {
		metrics.RecordKafkaEvent(topic, eventType, "error")
		return fmt.Errorf("produce to %s (key=%s): %w", topic, partitionKey, err)
	}
	metrics.RecordKafkaEvent(topic, eventType, "success")

	if p.pool != nil {
		_, _ = p.pool.Exec(
			ctx,
			`INSERT INTO emitted_events (event_id, event_type, topic, partition_key, payload, occurred_at)
			 VALUES ($1, $2, $3, $4, $5::jsonb, $6)
			 ON CONFLICT (event_id) DO NOTHING`,
			eventID, eventType, topic, partitionKey, string(payloadBytes), occurredAt,
		)
	}

	return nil
}

func PublishJSON[T any](ctx context.Context, p *Producer, topic, partitionKey string, env EventEnvelope[T]) error {
	raw, err := json.Marshal(env)
	if err != nil {
		return fmt.Errorf("marshal %s: %w", env.EventType, err)
	}
	return p.Publish(ctx, topic, partitionKey, env.EventID, env.EventType, env.OccurredAt, raw)
}
