package admin

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"aerolink/data-gen/internal/db"
	"aerolink/data-gen/internal/kafka"
	"aerolink/data-gen/internal/simulator"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ---- Cities ----

func (s *Server) handleListCities(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT id::text, name, timezone, city_code, country_code FROM cities ORDER BY name`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()

	var items []kafka.CityItem
	for rows.Next() {
		var it kafka.CityItem
		if err := rows.Scan(&it.ID, &it.Name, &it.Timezone, &it.CityCode, &it.CountryCode); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleCreateCity(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name        string `json:"name"`
		Timezone    string `json:"timezone"`
		CityCode    string `json:"cityCode"`
		CountryCode string `json:"countryCode"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Name == "" || body.CityCode == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "name and cityCode are required"})
		return
	}
	id, _ := uuid.NewV7()
	item := kafka.CityItem{
		ID: id.String(), Name: body.Name, Timezone: body.Timezone, CityCode: body.CityCode, CountryCode: body.CountryCode,
	}
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(r.Context(),
			`INSERT INTO cities (id, name, timezone, city_code, country_code) VALUES ($1,$2,$3,$4,$5)`,
			item.ID, item.Name, item.Timezone, item.CityCode, item.CountryCode,
		)
		return err
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceCitiesUpserted, "", time.Now().UTC(), []kafka.CityItem{item}); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:cities", env)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"success": true, "data": item})
}

func (s *Server) handleBulkUpsertCities(w http.ResponseWriter, r *http.Request) {
	var inputs []struct {
		Name        string `json:"name"`
		Timezone    string `json:"timezone"`
		CityCode    string `json:"cityCode"`
		CountryCode string `json:"countryCode"`
	}
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of cities is required"})
		return
	}
	items := make([]kafka.CityItem, 0, len(inputs))
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			id, _ := uuid.NewV7()
			var it kafka.CityItem
			if err := tx.QueryRow(r.Context(), `
				INSERT INTO cities (id, name, timezone, city_code, country_code)
				VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (city_code) DO UPDATE
				SET name = EXCLUDED.name, timezone = EXCLUDED.timezone, country_code = EXCLUDED.country_code, updated_at = NOW()
				RETURNING id::text, name, timezone, city_code, country_code
			`, id.String(), in.Name, in.Timezone, in.CityCode, in.CountryCode).Scan(
				&it.ID, &it.Name, &it.Timezone, &it.CityCode, &it.CountryCode,
			); err != nil {
				return err
			}
			items = append(items, it)
		}
		return nil
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceCitiesUpserted, "", time.Now().UTC(), items); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:cities", env)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleDeleteCity(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM cities WHERE id = $1`, id)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "city not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

// ---- Airports ----

func (s *Server) handleListAirports(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, city_id::text, name, timezone, iata_code, latitude, longitude FROM airports ORDER BY iata_code`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()

	var items []kafka.AirportItem
	for rows.Next() {
		var it kafka.AirportItem
		if err := rows.Scan(&it.ID, &it.CityID, &it.Name, &it.Timezone, &it.IataCode, &it.Latitude, &it.Longitude); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleCreateAirport(w http.ResponseWriter, r *http.Request) {
	var body struct {
		CityID    string  `json:"cityId"`
		Name      string  `json:"name"`
		Timezone  string  `json:"timezone"`
		IataCode  string  `json:"iataCode"`
		Latitude  float64 `json:"latitude"`
		Longitude float64 `json:"longitude"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.CityID == "" || body.IataCode == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "cityId and iataCode are required"})
		return
	}
	id, _ := uuid.NewV7()
	item := kafka.AirportItem{
		ID: id.String(), CityID: body.CityID, Name: body.Name, Timezone: body.Timezone,
		IataCode: body.IataCode, Latitude: body.Latitude, Longitude: body.Longitude,
	}
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(r.Context(),
			`INSERT INTO airports (id, city_id, name, timezone, iata_code, latitude, longitude) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
			item.ID, item.CityID, item.Name, item.Timezone, item.IataCode, item.Latitude, item.Longitude,
		)
		return err
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirportsUpserted, "", time.Now().UTC(), []kafka.AirportItem{item}); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:airports", env)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"success": true, "data": item})
}

func (s *Server) handleBulkUpsertAirports(w http.ResponseWriter, r *http.Request) {
	var inputs []struct {
		CityID    string  `json:"cityId"`
		Name      string  `json:"name"`
		Timezone  string  `json:"timezone"`
		IataCode  string  `json:"iataCode"`
		Latitude  float64 `json:"latitude"`
		Longitude float64 `json:"longitude"`
	}
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of airports is required"})
		return
	}
	items := make([]kafka.AirportItem, 0, len(inputs))
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			id, _ := uuid.NewV7()
			var it kafka.AirportItem
			if err := tx.QueryRow(r.Context(), `
				INSERT INTO airports (id, city_id, name, timezone, iata_code, latitude, longitude)
				VALUES ($1,$2,$3,$4,$5,$6,$7)
				ON CONFLICT (iata_code) DO UPDATE
				SET city_id = EXCLUDED.city_id, name = EXCLUDED.name, timezone = EXCLUDED.timezone,
				    latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, updated_at = NOW()
				RETURNING id::text, city_id::text, name, timezone, iata_code, latitude, longitude
			`, id.String(), in.CityID, in.Name, in.Timezone, in.IataCode, in.Latitude, in.Longitude).Scan(
				&it.ID, &it.CityID, &it.Name, &it.Timezone, &it.IataCode, &it.Latitude, &it.Longitude,
			); err != nil {
				return err
			}
			items = append(items, it)
		}
		return nil
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirportsUpserted, "", time.Now().UTC(), items); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:airports", env)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleDeleteAirport(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM airports WHERE id = $1`, id)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "airport not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

// ---- Airlines ----

func (s *Server) handleListAirlines(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT id::text, name, icao_code, iata_code, country_code, status FROM airlines ORDER BY name`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()

	var items []kafka.AirlineItem
	for rows.Next() {
		var it kafka.AirlineItem
		if err := rows.Scan(&it.ID, &it.Name, &it.IcaoCode, &it.IataCode, &it.CountryCode, &it.Status); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleCreateAirline(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name        string  `json:"name"`
		IcaoCode    *string `json:"icaoCode"`
		IataCode    string  `json:"iataCode"`
		CountryCode string  `json:"countryCode"`
		Status      string  `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Name == "" || body.IataCode == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "name and iataCode are required"})
		return
	}
	if body.Status == "" {
		body.Status = "ACTIVE"
	}
	id, _ := uuid.NewV7()
	item := kafka.AirlineItem{
		ID: id.String(), Name: body.Name, IcaoCode: body.IcaoCode, IataCode: body.IataCode, CountryCode: body.CountryCode, Status: body.Status,
	}
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(r.Context(),
			`INSERT INTO airlines (id, name, icao_code, iata_code, country_code, status) VALUES ($1,$2,$3,$4,$5,$6)`,
			item.ID, item.Name, item.IcaoCode, item.IataCode, item.CountryCode, item.Status,
		)
		return err
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirlinesUpserted, "", time.Now().UTC(), []kafka.AirlineItem{item}); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicAirlineConfig, "airline:airlines", env)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"success": true, "data": item})
}

func (s *Server) handleBulkUpsertAirlines(w http.ResponseWriter, r *http.Request) {
	var inputs []struct {
		Name        string  `json:"name"`
		IcaoCode    *string `json:"icaoCode"`
		IataCode    string  `json:"iataCode"`
		CountryCode string  `json:"countryCode"`
		Status      string  `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of airlines is required"})
		return
	}
	items := make([]kafka.AirlineItem, 0, len(inputs))
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			if in.Status == "" {
				in.Status = "ACTIVE"
			}
			id, _ := uuid.NewV7()
			var it kafka.AirlineItem
			if err := tx.QueryRow(r.Context(), `
				INSERT INTO airlines (id, name, icao_code, iata_code, country_code, status)
				VALUES ($1,$2,$3,$4,$5,$6)
				ON CONFLICT (iata_code) DO UPDATE
				SET name = EXCLUDED.name, icao_code = EXCLUDED.icao_code, country_code = EXCLUDED.country_code,
				    status = EXCLUDED.status, updated_at = NOW()
				RETURNING id::text, name, icao_code, iata_code, country_code, status
			`, id.String(), in.Name, in.IcaoCode, in.IataCode, in.CountryCode, in.Status).Scan(
				&it.ID, &it.Name, &it.IcaoCode, &it.IataCode, &it.CountryCode, &it.Status,
			); err != nil {
				return err
			}
			items = append(items, it)
		}
		return nil
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirlinesUpserted, "", time.Now().UTC(), items); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicAirlineConfig, "airline:airlines", env)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleUpdateAirline(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Status *string `json:"status,omitempty"`
		Name   *string `json:"name,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "invalid JSON"})
		return
	}
	var item kafka.AirlineItem
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		return tx.QueryRow(r.Context(),
			`UPDATE airlines
			 SET status = COALESCE($1, status), name = COALESCE($2, name), updated_at = NOW()
			 WHERE id = $3
			 RETURNING id::text, name, icao_code, iata_code, country_code, status`,
			body.Status, body.Name, id,
		).Scan(&item.ID, &item.Name, &item.IcaoCode, &item.IataCode, &item.CountryCode, &item.Status)
	}); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirlinesUpserted, "", time.Now().UTC(), []kafka.AirlineItem{item}); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicAirlineConfig, "airline:airlines", env)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": item})
}

func (s *Server) handleDeleteAirline(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM airlines WHERE id = $1`, id)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "airline not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

// ---- Airplane Models & Airplanes ----

func (s *Server) handleListModels(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT id::text, model_name, manufacturer, max_decks, max_capacity FROM airplane_models ORDER BY model_name`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()
	var items []kafka.AirplaneModelItem
	for rows.Next() {
		var it kafka.AirplaneModelItem
		if err := rows.Scan(&it.ID, &it.ModelName, &it.Manufacturer, &it.MaxDecks, &it.MaxCapacity); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleCreateModel(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ModelName    string `json:"modelName"`
		Manufacturer string `json:"manufacturer"`
		MaxDecks     int    `json:"maxDecks"`
		MaxCapacity  int    `json:"maxCapacity"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.ModelName == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "modelName is required"})
		return
	}
	if body.MaxDecks <= 0 {
		body.MaxDecks = 1
	}
	id, _ := uuid.NewV7()
	item := kafka.AirplaneModelItem{
		ID: id.String(), ModelName: body.ModelName, Manufacturer: body.Manufacturer, MaxDecks: body.MaxDecks, MaxCapacity: body.MaxCapacity,
	}
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(r.Context(),
			`INSERT INTO airplane_models (id, model_name, manufacturer, max_decks, max_capacity) VALUES ($1,$2,$3,$4,$5)`,
			item.ID, item.ModelName, item.Manufacturer, item.MaxDecks, item.MaxCapacity,
		)
		return err
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirplaneModelsUpserted, "", time.Now().UTC(), []kafka.AirplaneModelItem{item}); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:models", env)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"success": true, "data": item})
}

func (s *Server) handleBulkUpsertModels(w http.ResponseWriter, r *http.Request) {
	var inputs []struct {
		ModelName    string `json:"modelName"`
		Manufacturer string `json:"manufacturer"`
		MaxDecks     int    `json:"maxDecks"`
		MaxCapacity  int    `json:"maxCapacity"`
	}
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of airplane models is required"})
		return
	}
	items := make([]kafka.AirplaneModelItem, 0, len(inputs))
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			if in.MaxDecks <= 0 {
				in.MaxDecks = 1
			}
			id, _ := uuid.NewV7()
			var it kafka.AirplaneModelItem
			if err := tx.QueryRow(r.Context(), `
				INSERT INTO airplane_models (id, model_name, manufacturer, max_decks, max_capacity)
				VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (model_name) DO UPDATE
				SET manufacturer = EXCLUDED.manufacturer, max_decks = EXCLUDED.max_decks, max_capacity = EXCLUDED.max_capacity, updated_at = NOW()
				RETURNING id::text, model_name, manufacturer, max_decks, max_capacity
			`, id.String(), in.ModelName, in.Manufacturer, in.MaxDecks, in.MaxCapacity).Scan(
				&it.ID, &it.ModelName, &it.Manufacturer, &it.MaxDecks, &it.MaxCapacity,
			); err != nil {
				return err
			}
			items = append(items, it)
		}
		return nil
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirplaneModelsUpserted, "", time.Now().UTC(), items); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:models", env)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleListAirplanes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, tail_number, airline_id::text, airplane_model_id::text, cabin_layout_id::text, status FROM airplanes ORDER BY tail_number`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()
	var items []kafka.AirplaneItem
	for rows.Next() {
		var it kafka.AirplaneItem
		if err := rows.Scan(&it.ID, &it.TailNumber, &it.AirlineID, &it.AirplaneModelID, &it.CabinLayoutID, &it.Status); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleCreateAirplane(w http.ResponseWriter, r *http.Request) {
	var body struct {
		TailNumber      string `json:"tailNumber"`
		AirlineID       string `json:"airlineId"`
		AirplaneModelID string `json:"airplaneModelId"`
		CabinLayoutID   string `json:"cabinLayoutId"`
		Status          string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.TailNumber == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "tailNumber is required"})
		return
	}
	if body.Status == "" {
		body.Status = "ACTIVE"
	}
	id, _ := uuid.NewV7()
	item := kafka.AirplaneItem{
		ID: id.String(), TailNumber: body.TailNumber, AirlineID: body.AirlineID,
		AirplaneModelID: body.AirplaneModelID, CabinLayoutID: body.CabinLayoutID, Status: body.Status,
	}
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(r.Context(),
			`INSERT INTO airplanes (id, tail_number, airline_id, airplane_model_id, cabin_layout_id, status) VALUES ($1,$2,$3,$4,$5,$6)`,
			item.ID, item.TailNumber, item.AirlineID, item.AirplaneModelID, item.CabinLayoutID, item.Status,
		)
		return err
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirplanesUpserted, "", time.Now().UTC(), []kafka.AirplaneItem{item}); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:airplanes", env)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"success": true, "data": item})
}

func (s *Server) handleBulkUpsertAirplanes(w http.ResponseWriter, r *http.Request) {
	var inputs []struct {
		TailNumber      string `json:"tailNumber"`
		AirlineID       string `json:"airlineId"`
		AirplaneModelID string `json:"airplaneModelId"`
		CabinLayoutID   string `json:"cabinLayoutId"`
		Status          string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of airplanes is required"})
		return
	}
	items := make([]kafka.AirplaneItem, 0, len(inputs))
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			if in.Status == "" {
				in.Status = "ACTIVE"
			}
			id, _ := uuid.NewV7()
			var it kafka.AirplaneItem
			if err := tx.QueryRow(r.Context(), `
				INSERT INTO airplanes (id, tail_number, airline_id, airplane_model_id, cabin_layout_id, status)
				VALUES ($1,$2,$3,$4,$5,$6)
				ON CONFLICT (tail_number) DO UPDATE
				SET airline_id = EXCLUDED.airline_id, airplane_model_id = EXCLUDED.airplane_model_id,
				    cabin_layout_id = EXCLUDED.cabin_layout_id, status = EXCLUDED.status, updated_at = NOW()
				RETURNING id::text, tail_number, airline_id::text, airplane_model_id::text, cabin_layout_id::text, status
			`, id.String(), in.TailNumber, in.AirlineID, in.AirplaneModelID, in.CabinLayoutID, in.Status).Scan(
				&it.ID, &it.TailNumber, &it.AirlineID, &it.AirplaneModelID, &it.CabinLayoutID, &it.Status,
			); err != nil {
				return err
			}
			items = append(items, it)
		}
		return nil
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirplanesUpserted, "", time.Now().UTC(), items); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:airplanes", env)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleUpdateAirplane(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Status string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Status == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "status is required"})
		return
	}
	var item kafka.AirplaneItem
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		return tx.QueryRow(r.Context(),
			`UPDATE airplanes SET status = $1, updated_at = NOW() WHERE id = $2
			 RETURNING id::text, tail_number, airline_id::text, airplane_model_id::text, cabin_layout_id::text, status`,
			body.Status, id,
		).Scan(&item.ID, &item.TailNumber, &item.AirlineID, &item.AirplaneModelID, &item.CabinLayoutID, &item.Status)
	}); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirplanesUpserted, "", time.Now().UTC(), []kafka.AirplaneItem{item}); err == nil {
		_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicReference, "ref:airplanes", env)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": item})
}

func (s *Server) handleDeleteAirplane(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM airplanes WHERE id = $1`, id)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "airplane not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

// ---- Flight Schedules (including Bulk Schedule + Materialize) ----

type scheduleInput struct {
	FlightNumber       string                  `json:"flightNumber"`
	ReturnFlightNumber string                  `json:"returnFlightNumber"`
	AirlineID          string                  `json:"airlineId"`
	AirplaneID         string                  `json:"airplaneId"`
	FirstDepartureUTC  time.Time               `json:"firstDepartureUtc"`
	PeriodHours        int                     `json:"periodHours"`
	HasReturn          bool                    `json:"hasReturn"`
	ReturnAfterHours   int                     `json:"returnAfterHours"`
	DefaultCurrency    string                  `json:"defaultCurrency"`
	DefaultCabinFares  map[string]string       `json:"defaultCabinFares"`
	DefaultSeatAddons  map[string]string       `json:"defaultSeatAddons"`
	Legs               []simulator.ScheduleLeg `json:"legs"`
}

func (s *Server) handleListSchedules(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, flight_number, COALESCE(return_flight_number,''), airline_id::text, airplane_id::text,
		       first_departure_utc, period_hours, has_return, return_after_hours, default_currency, active
		FROM flight_schedules ORDER BY created_at DESC
	`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()

	type rowOut struct {
		ID                 string    `json:"id"`
		FlightNumber       string    `json:"flightNumber"`
		ReturnFlightNumber string    `json:"returnFlightNumber"`
		AirlineID          string    `json:"airlineId"`
		AirplaneID         string    `json:"airplaneId"`
		FirstDepartureUTC  time.Time `json:"firstDepartureUtc"`
		PeriodHours        int       `json:"periodHours"`
		HasReturn          bool      `json:"hasReturn"`
		ReturnAfterHours   int       `json:"returnAfterHours"`
		DefaultCurrency    string    `json:"defaultCurrency"`
		Active             bool      `json:"active"`
	}
	var items []rowOut
	for rows.Next() {
		var it rowOut
		if err := rows.Scan(&it.ID, &it.FlightNumber, &it.ReturnFlightNumber, &it.AirlineID, &it.AirplaneID,
			&it.FirstDepartureUTC, &it.PeriodHours, &it.HasReturn, &it.ReturnAfterHours, &it.DefaultCurrency, &it.Active); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleBulkCreateSchedules(w http.ResponseWriter, r *http.Request) {
	var inputs []scheduleInput
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of schedules is required"})
		return
	}

	createdIDs := make([]string, 0, len(inputs))
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			id, _ := uuid.NewV7()
			sid := id.String()
			if in.DefaultCurrency == "" {
				in.DefaultCurrency = "INR"
			}
			legsJSON, _ := json.Marshal(in.Legs)
			faresJSON, _ := json.Marshal(in.DefaultCabinFares)
			addonsJSON, _ := json.Marshal(in.DefaultSeatAddons)
			if _, err := tx.Exec(r.Context(), `
				INSERT INTO flight_schedules (
					id, flight_number, return_flight_number, airline_id, airplane_id,
					first_departure_utc, period_hours, has_return, return_after_hours,
					default_currency, default_cabin_fares, default_seat_addons, legs
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb)
			`, sid, in.FlightNumber, in.ReturnFlightNumber, in.AirlineID, in.AirplaneID,
				in.FirstDepartureUTC, in.PeriodHours, in.HasReturn, in.ReturnAfterHours,
				in.DefaultCurrency, string(faresJSON), string(addonsJSON), string(legsJSON)); err != nil {
				return err
			}
			createdIDs = append(createdIDs, sid)
		}
		return nil
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}

	// Materialize upcoming flights for the new schedules immediately.
	if err := s.scheduler.MaterializeHorizon(r.Context()); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"success": true, "scheduleIds": createdIDs})
}

func (s *Server) handleCreateSchedule(w http.ResponseWriter, r *http.Request) {
	var in scheduleInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.FlightNumber == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "invalid schedule payload"})
		return
	}
	id, _ := uuid.NewV7()
	sid := id.String()
	if in.DefaultCurrency == "" {
		in.DefaultCurrency = "INR"
	}
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		legsJSON, _ := json.Marshal(in.Legs)
		faresJSON, _ := json.Marshal(in.DefaultCabinFares)
		addonsJSON, _ := json.Marshal(in.DefaultSeatAddons)
		_, err := tx.Exec(r.Context(), `
			INSERT INTO flight_schedules (
				id, flight_number, return_flight_number, airline_id, airplane_id,
				first_departure_utc, period_hours, has_return, return_after_hours,
				default_currency, default_cabin_fares, default_seat_addons, legs
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb)
		`, sid, in.FlightNumber, in.ReturnFlightNumber, in.AirlineID, in.AirplaneID,
			in.FirstDepartureUTC, in.PeriodHours, in.HasReturn, in.ReturnAfterHours,
			in.DefaultCurrency, string(faresJSON), string(addonsJSON), string(legsJSON))
		return err
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	_ = s.scheduler.MaterializeHorizon(r.Context())
	writeJSON(w, http.StatusCreated, map[string]any{"success": true, "id": sid})
}

func (s *Server) handleDeleteSchedule(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM flight_schedules WHERE id = $1`, id)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "schedule not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

func (s *Server) handleMaterializeSchedules(w http.ResponseWriter, r *http.Request) {
	if err := s.scheduler.MaterializeHorizon(r.Context()); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

// ---- Flights ----

func (s *Server) handleListFlights(w http.ResponseWriter, r *http.Request) {
	limit := 50
	if l := r.URL.Query().Get("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 200 {
			limit = parsed
		}
	}
	status := r.URL.Query().Get("status")
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, flight_number, airline_id::text, origin_airport_id::text, destination_airport_id::text,
		       scheduled_departure_utc, scheduled_arrival_utc, status, currency, booked_seats, total_seats
		FROM flights
		WHERE ($1 = '' OR status = $1)
		ORDER BY scheduled_departure_utc ASC
		LIMIT $2
	`, status, limit)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()

	type flightOut struct {
		ID                    string    `json:"id"`
		FlightNumber          string    `json:"flightNumber"`
		AirlineID             string    `json:"airlineId"`
		OriginAirportID       string    `json:"originAirportId"`
		DestinationAirportID  string    `json:"destinationAirportId"`
		ScheduledDepartureUTC time.Time `json:"scheduledDepartureUtc"`
		ScheduledArrivalUTC   time.Time `json:"scheduledArrivalUtc"`
		Status                string    `json:"status"`
		Currency              string    `json:"currency"`
		BookedSeats           int       `json:"bookedSeats"`
		TotalSeats            int       `json:"totalSeats"`
	}
	var items []flightOut
	for rows.Next() {
		var it flightOut
		if err := rows.Scan(&it.ID, &it.FlightNumber, &it.AirlineID, &it.OriginAirportID, &it.DestinationAirportID,
			&it.ScheduledDepartureUTC, &it.ScheduledArrivalUTC, &it.Status, &it.Currency, &it.BookedSeats, &it.TotalSeats); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": items})
}

func (s *Server) handleDeleteFlight(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM flights WHERE id = $1`, id)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if tag.RowsAffected() == 0 {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "flight not found"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}
