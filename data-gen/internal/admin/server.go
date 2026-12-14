package admin

import (
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"aerolink/data-gen/internal/config"
	"aerolink/data-gen/internal/kafka"
	"aerolink/data-gen/internal/metrics"
	"aerolink/data-gen/internal/simulator"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Server struct {
	httpServer *http.Server
	cfg        *config.Config
	pool       *pgxpool.Pool
	producer   *kafka.Producer
	engine     *simulator.Engine
	seeder     *simulator.Seeder
	scheduler  *simulator.Scheduler
	replayer   *simulator.Replayer
	rng        *simulator.RNG
	adminKey   string
}

func NewServer(
	addr string,
	cfg *config.Config,
	pool *pgxpool.Pool,
	producer *kafka.Producer,
	engine *simulator.Engine,
	seeder *simulator.Seeder,
	scheduler *simulator.Scheduler,
	replayer *simulator.Replayer,
	rng *simulator.RNG,
	adminKey string,
) *Server {
	s := &Server{
		cfg:       cfg,
		pool:      pool,
		producer:  producer,
		engine:    engine,
		seeder:    seeder,
		scheduler: scheduler,
		replayer:  replayer,
		rng:       rng,
		adminKey:  adminKey,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.handleHealth)
	mux.Handle("GET /metrics", metrics.MetricsHandler(pool))
	mux.HandleFunc("POST /admin/scenarios", s.requireAdmin(s.handleScenarios))
	mux.HandleFunc("POST /admin/pause", s.requireAdmin(s.handlePause))
	mux.HandleFunc("POST /admin/resume", s.requireAdmin(s.handleResume))
	mux.HandleFunc("POST /admin/inject-delay", s.requireAdmin(s.handleInject))
	mux.HandleFunc("POST /admin/inject", s.requireAdmin(s.handleInject))
	mux.HandleFunc("POST /admin/replay", s.requireAdmin(s.handleReplay))
	mux.HandleFunc("POST /admin/reset", s.requireAdmin(s.handleReset))

	// CRUD & Bulk Upsert/Schedule endpoints
	mux.HandleFunc("GET /admin/cities", s.requireAdmin(s.handleListCities))
	mux.HandleFunc("POST /admin/cities", s.requireAdmin(s.handleCreateCity))
	mux.HandleFunc("POST /admin/cities/bulk", s.requireAdmin(s.handleBulkUpsertCities))
	mux.HandleFunc("DELETE /admin/cities/{id}", s.requireAdmin(s.handleDeleteCity))

	mux.HandleFunc("GET /admin/airports", s.requireAdmin(s.handleListAirports))
	mux.HandleFunc("POST /admin/airports", s.requireAdmin(s.handleCreateAirport))
	mux.HandleFunc("POST /admin/airports/bulk", s.requireAdmin(s.handleBulkUpsertAirports))
	mux.HandleFunc("DELETE /admin/airports/{id}", s.requireAdmin(s.handleDeleteAirport))

	mux.HandleFunc("GET /admin/airlines", s.requireAdmin(s.handleListAirlines))
	mux.HandleFunc("POST /admin/airlines", s.requireAdmin(s.handleCreateAirline))
	mux.HandleFunc("POST /admin/airlines/bulk", s.requireAdmin(s.handleBulkUpsertAirlines))
	mux.HandleFunc("PATCH /admin/airlines/{id}", s.requireAdmin(s.handleUpdateAirline))
	mux.HandleFunc("DELETE /admin/airlines/{id}", s.requireAdmin(s.handleDeleteAirline))

	mux.HandleFunc("GET /admin/airplane-models", s.requireAdmin(s.handleListModels))
	mux.HandleFunc("POST /admin/airplane-models", s.requireAdmin(s.handleCreateModel))
	mux.HandleFunc("POST /admin/airplane-models/bulk", s.requireAdmin(s.handleBulkUpsertModels))

	mux.HandleFunc("POST /admin/cabin-layouts/bulk", s.requireAdmin(s.handleBulkUpsertCabinLayouts))
	mux.HandleFunc("POST /admin/seed/sync", s.requireAdmin(s.handleSyncSeed))

	mux.HandleFunc("GET /admin/airplanes", s.requireAdmin(s.handleListAirplanes))
	mux.HandleFunc("POST /admin/airplanes", s.requireAdmin(s.handleCreateAirplane))
	mux.HandleFunc("POST /admin/airplanes/bulk", s.requireAdmin(s.handleBulkUpsertAirplanes))
	mux.HandleFunc("PATCH /admin/airplanes/{id}", s.requireAdmin(s.handleUpdateAirplane))
	mux.HandleFunc("DELETE /admin/airplanes/{id}", s.requireAdmin(s.handleDeleteAirplane))

	mux.HandleFunc("GET /admin/schedules", s.requireAdmin(s.handleListSchedules))
	mux.HandleFunc("POST /admin/schedules", s.requireAdmin(s.handleCreateSchedule))
	mux.HandleFunc("POST /admin/schedules/bulk", s.requireAdmin(s.handleBulkCreateSchedules))
	mux.HandleFunc("POST /admin/schedules/materialize", s.requireAdmin(s.handleMaterializeSchedules))
	mux.HandleFunc("DELETE /admin/schedules/{id}", s.requireAdmin(s.handleDeleteSchedule))

	mux.HandleFunc("GET /admin/flights", s.requireAdmin(s.handleListFlights))
	mux.HandleFunc("GET /admin/flights/{id}", s.requireAdmin(s.handleGetFlight))
	mux.HandleFunc("DELETE /admin/flights/{id}", s.requireAdmin(s.handleDeleteFlight))
	mux.HandleFunc("GET /admin/telemetry", s.requireAdmin(s.handleTelemetry))
	mux.HandleFunc("GET /admin/globe/flights", s.requireAdmin(s.handleGlobeFlights))
	mux.HandleFunc("GET /admin/globe/stream", s.requireAdmin(s.handleGlobeStream))

	// Internal verification endpoint called by flight-service before booking
	mux.HandleFunc("GET /internal/flights/{id}/verify", s.handleVerifyFlightSeat)

	s.httpServer = &http.Server{
		Addr:              addr,
		Handler:           metrics.HTTPMiddleware(s.requireAPIKeyForMutations(mux)),
		ReadHeaderTimeout: 5 * time.Second,
	}
	return s
}

func (s *Server) HTTPServer() *http.Server {
	return s.httpServer
}

func (s *Server) hasValidAdminKey(r *http.Request) bool {
	if s.adminKey == "" {
		return false
	}
	key := strings.TrimSpace(r.Header.Get("X-Admin-Key"))
	if key == "" {
		auth := strings.TrimSpace(r.Header.Get("Authorization"))
		if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
			key = strings.TrimSpace(auth[7:])
		}
	}
	if key == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(key), []byte(s.adminKey)) == 1
}

// requireAPIKeyForMutations enforces API key authentication on every mutating HTTP method
// (POST, PUT, PATCH, DELETE) across the entire server, fail-closed.
func (s *Server) requireAPIKeyForMutations(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
			if !s.hasValidAdminKey(r) {
				writeJSON(w, http.StatusUnauthorized, map[string]any{
					"success": false,
					"message": "valid X-Admin-Key or Bearer API key required for updates",
				})
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) requireAdmin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.hasValidAdminKey(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"success": false, "message": "unauthorized"})
			return
		}
		next(w, r)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	pgOK := s.pool.Ping(r.Context()) == nil
	kafkaOK := s.producer.Ping(r.Context()) == nil
	status := http.StatusOK
	if !pgOK || !kafkaOK {
		status = http.StatusServiceUnavailable
	}
	writeJSON(w, status, map[string]any{
		"success":  pgOK && kafkaOK,
		"postgres": pgOK,
		"kafka":    kafkaOK,
		"engine":   s.engine.Status(),
	})
}

func (s *Server) handleScenarios(w http.ResponseWriter, r *http.Request) {
	var req simulator.ScenarioRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "invalid JSON body"})
		return
	}
	if err := s.engine.SetScenario(req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "engine": s.engine.Status()})
}

func (s *Server) handlePause(w http.ResponseWriter, _ *http.Request) {
	s.engine.Pause()
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "engine": s.engine.Status()})
}

func (s *Server) handleResume(w http.ResponseWriter, _ *http.Request) {
	s.engine.Resume()
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "engine": s.engine.Status()})
}

func (s *Server) handleInject(w http.ResponseWriter, r *http.Request) {
	var req simulator.InjectRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "invalid JSON body"})
		return
	}
	if req.Action == "" {
		req.Action = "delay"
	}
	if err := s.engine.InjectEvent(r.Context(), req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "action": req.Action})
}

func (s *Server) handleReplay(w http.ResponseWriter, r *http.Request) {
	var req simulator.ReplayRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "invalid JSON body"})
		return
	}
	res, err := s.replayer.ReplayBetween(r.Context(), req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "replay": res})
}

func (s *Server) handleReset(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Seed *uint64 `json:"seed,omitempty"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if err := simulator.ResetAndReseed(r.Context(), s.pool, s.seeder, s.scheduler, s.rng, body.Seed); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "engine": s.engine.Status()})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
