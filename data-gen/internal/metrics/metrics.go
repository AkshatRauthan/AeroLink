package metrics

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

var (
	httpRequestsTotal = promauto.NewCounterVec(
		prometheus.CounterOpts{
			Name: "aerolink_datagen_http_requests_total",
			Help: "Total HTTP requests served by AeroLink data-gen",
		},
		[]string{"method", "route", "status_code"},
	)

	httpRequestDuration = promauto.NewHistogramVec(
		prometheus.HistogramOpts{
			Name:    "aerolink_datagen_http_request_duration_seconds",
			Help:    "HTTP request latency in seconds for AeroLink data-gen",
			Buckets: prometheus.DefBuckets,
		},
		[]string{"method", "route", "status_code"},
	)

	kafkaEventsTotal = promauto.NewCounterVec(
		prometheus.CounterOpts{
			Name: "aerolink_datagen_kafka_events_total",
			Help: "Total Kafka events emitted by AeroLink data-gen",
		},
		[]string{"topic", "event_type", "status"},
	)

	activeFlightsGauge = promauto.NewGauge(
		prometheus.GaugeOpts{
			Name: "aerolink_datagen_active_flights",
			Help: "Current number of flights tracked by data-gen",
		},
	)

	seatsBookedGauge = promauto.NewGaugeVec(
		prometheus.GaugeOpts{
			Name: "aerolink_datagen_seats_booked",
			Help: "Current booked seat count in data-gen by platform source",
		},
		[]string{"source"},
	)

	emittedEventsGauge = promauto.NewGauge(
		prometheus.GaugeOpts{
			Name: "aerolink_datagen_emitted_events_stored",
			Help: "Total rows persisted in emitted_events audit log",
		},
	)
)

// RecordKafkaEvent increments Kafka emission telemetry.
func RecordKafkaEvent(topic, eventType, status string) {
	kafkaEventsTotal.WithLabelValues(topic, eventType, status).Inc()
}

// MetricsHandler refreshes live DB snapshot gauges and delegates to promhttp.Handler().
func MetricsHandler(pool *pgxpool.Pool) http.Handler {
	promHandler := promhttp.Handler()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if pool != nil {
			ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
			defer cancel()

			var totalFlights int64
			if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM flights`).Scan(&totalFlights); err == nil {
				activeFlightsGauge.Set(float64(totalFlights))
			}

			var aerolinkSeats, rivalSeats int64
			if err := pool.QueryRow(ctx, `
				SELECT
					COALESCE(SUM(CASE WHEN booked_by = 'AEROLINK' THEN 1 ELSE 0 END), 0),
					COALESCE(SUM(CASE WHEN booked_by = 'RIVAL' THEN 1 ELSE 0 END), 0)
				FROM flight_seat_bookings
			`).Scan(&aerolinkSeats, &rivalSeats); err == nil {
				seatsBookedGauge.WithLabelValues("AEROLINK").Set(float64(aerolinkSeats))
				seatsBookedGauge.WithLabelValues("RIVAL").Set(float64(rivalSeats))
			}

			var emitted int64
			if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM emitted_events`).Scan(&emitted); err == nil {
				emittedEventsGauge.Set(float64(emitted))
			}
		}
		promHandler.ServeHTTP(w, r)
	})
}

type statusResponseWriter struct {
	http.ResponseWriter
	status int
}

func (rw *statusResponseWriter) WriteHeader(code int) {
	rw.status = code
	rw.ResponseWriter.WriteHeader(code)
}

func (rw *statusResponseWriter) Flush() {
	if f, ok := rw.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func normalizePath(path string) string {
	switch {
	case strings.HasPrefix(path, "/internal/flights/"):
		return "/internal/flights/:id/verify"
	case strings.HasPrefix(path, "/admin/flights/"):
		return "/admin/flights/:id"
	case strings.HasPrefix(path, "/admin/cities/"):
		return "/admin/cities/:id"
	case strings.HasPrefix(path, "/admin/airports/"):
		return "/admin/airports/:id"
	case strings.HasPrefix(path, "/admin/airlines/"):
		return "/admin/airlines/:id"
	case strings.HasPrefix(path, "/admin/airplanes/"):
		return "/admin/airplanes/:id"
	case strings.HasPrefix(path, "/admin/schedules/"):
		return "/admin/schedules/:id"
	default:
		return path
	}
}

// HTTPMiddleware records HTTP request counts and duration distributions for data-gen.
func HTTPMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/metrics" {
			next.ServeHTTP(w, r)
			return
		}

		start := time.Now()
		rw := &statusResponseWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rw, r)

		route := normalizePath(r.URL.Path)
		status := strconv.Itoa(rw.status)
		httpRequestsTotal.WithLabelValues(r.Method, route, status).Inc()
		httpRequestDuration.WithLabelValues(r.Method, route, status).Observe(time.Since(start).Seconds())
	})
}
