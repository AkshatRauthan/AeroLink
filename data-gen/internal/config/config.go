package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Host                     string
	Port                     int
	DatabaseURL              string
	KafkaBrokers             []string
	KafkaTopicReference      string
	KafkaTopicAirlineConfig  string
	KafkaTopicFlights        string
	KafkaTopicPrices         string
	KafkaTopicBookings       string
	KafkaConsumerGroup       string
	GenMode                  string
	EventsPerSecond          int
	Seed                     uint64
	SeedDir                  string
	FlightHorizonDays        int
	AdminAPIKey              string
}

func Load() (*Config, error) {
	_ = godotenv.Load()

	cfg := &Config{
		Host:                envString("HOST", "127.0.0.1"),
		Port:                envInt("PORT", 7900),
		DatabaseURL:              os.Getenv("DATABASE_URL"),
		KafkaBrokers:             splitCSV(envString("KAFKA_BROKERS", "localhost:9092")),
		KafkaTopicReference:      envString("KAFKA_TOPIC_REFERENCE", "flight.reference.updated"),
		KafkaTopicAirlineConfig:  envString("KAFKA_TOPIC_AIRLINE_CONFIG", "airline.config.updated"),
		KafkaTopicFlights:        envString("KAFKA_TOPIC_FLIGHTS", "flight.data.generated"),
		KafkaTopicPrices:         envString("KAFKA_TOPIC_PRICES", "price.updated"),
		KafkaTopicBookings:       envString("KAFKA_TOPIC_BOOKINGS", "booking.events"),
		KafkaConsumerGroup:       envString("KAFKA_CONSUMER_GROUP", "datagen-booking-consumer"),
		GenMode:                  strings.ToLower(envString("GEN_MODE", "normal")),
		EventsPerSecond:          envInt("EVENTS_PER_SECOND", 5),
		Seed:                     envUint64("SEED", 42),
		SeedDir:                  envString("SEED_DIR", "./seed"),
		FlightHorizonDays:        envInt("FLIGHT_HORIZON_DAYS", 14),
		AdminAPIKey:              strings.TrimSpace(os.Getenv("ADMIN_API_KEY")),
	}

	if cfg.DatabaseURL == "" {
		return nil, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.AdminAPIKey == "" {
		return nil, fmt.Errorf("ADMIN_API_KEY is required")
	}
	if len(cfg.KafkaBrokers) == 0 {
		return nil, fmt.Errorf("KAFKA_BROKERS must contain at least one broker")
	}
	if cfg.EventsPerSecond < 1 {
		cfg.EventsPerSecond = 1
	}
	switch cfg.GenMode {
	case "seed", "normal", "burst", "chaos":
	default:
		return nil, fmt.Errorf("invalid GEN_MODE %q (expected seed|normal|burst|chaos)", cfg.GenMode)
	}

	return cfg, nil
}

func envString(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			return parsed
		}
	}
	return fallback
}

func envUint64(key string, fallback uint64) uint64 {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if parsed, err := strconv.ParseUint(v, 10, 64); err == nil {
			return parsed
		}
	}
	return fallback
}

func splitCSV(v string) []string {
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}
