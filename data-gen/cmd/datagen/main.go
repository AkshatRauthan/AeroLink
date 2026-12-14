package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"aerolink/data-gen/internal/admin"
	"aerolink/data-gen/internal/config"
	"aerolink/data-gen/internal/db"
	"aerolink/data-gen/internal/kafka"
	"aerolink/data-gen/internal/simulator"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("[datagen] config error: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("[datagen] postgres connection failed: %v", err)
	}
	defer pool.Close()

	if err := db.Migrate(ctx, pool); err != nil {
		log.Fatalf("[datagen] postgres migration failed: %v", err)
	}
	log.Printf("[datagen] postgres connected & migrated")

	producer, err := kafka.NewProducer(cfg.KafkaBrokers, pool)
	if err != nil {
		log.Fatalf("[datagen] kafka init failed: %v", err)
	}
	defer producer.Close()

	if err := producer.Ping(ctx); err != nil {
		log.Printf("[datagen] warning: kafka ping failed at startup (%v) — will retry on produce", err)
	} else {
		log.Printf("[datagen] kafka connected (%v)", cfg.KafkaBrokers)
	}

	rng := simulator.NewRNG(cfg.Seed)
	seeder := simulator.NewSeeder(pool, producer, cfg, rng)
	scheduler := simulator.NewScheduler(pool, producer, cfg, rng)
	replayer := simulator.NewReplayer(pool, producer)
	engine := simulator.NewEngine(pool, producer, cfg, rng, seeder)

	bookingConsumer, err := kafka.NewBookingConsumer(
		cfg.KafkaBrokers,
		cfg.KafkaTopicBookings,
		cfg.KafkaConsumerGroup,
		pool,
		producer,
		cfg.KafkaTopicPrices,
	)
	if err != nil {
		log.Fatalf("[datagen] booking consumer init failed: %v", err)
	}
	defer bookingConsumer.Close()

	addr := fmt.Sprintf("%s:%d", cfg.Host, cfg.Port)
	srv := admin.NewServer(addr, cfg, pool, producer, engine, seeder, scheduler, replayer, rng, cfg.AdminAPIKey)

	go engine.Run(ctx)
	go scheduler.Run(ctx)
	go bookingConsumer.Run(ctx)

	go func() {
		log.Printf("[datagen] admin API listening on http://%s", addr)
		if err := srv.HTTPServer().ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("[datagen] http server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Printf("[datagen] shutting down...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.HTTPServer().Shutdown(shutdownCtx)
	log.Printf("[datagen] stopped cleanly")
}
