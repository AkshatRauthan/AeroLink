package admin

import (
	"context"
	"encoding/json"
	"fmt"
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
		CityCode  string  `json:"cityCode"`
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
			cityID := in.CityID
			if cityID == "" && in.CityCode != "" {
				if err := tx.QueryRow(r.Context(), `SELECT id::text FROM cities WHERE city_code = $1`, in.CityCode).Scan(&cityID); err != nil {
					return err
				}
			}
			id, _ := uuid.NewV7()
			var it kafka.AirportItem
			if err := tx.QueryRow(r.Context(), `
				INSERT INTO airports (id, city_id, name, timezone, iata_code, latitude, longitude)
				VALUES ($1,$2,$3,$4,$5,$6,$7)
				ON CONFLICT (iata_code) DO UPDATE
				SET city_id = EXCLUDED.city_id, name = EXCLUDED.name, timezone = EXCLUDED.timezone,
				    latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, updated_at = NOW()
				RETURNING id::text, city_id::text, name, timezone, iata_code, latitude, longitude
			`, id.String(), cityID, in.Name, in.Timezone, in.IataCode, in.Latitude, in.Longitude).Scan(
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
		AirlineIata     string `json:"airlineIata"`
		AirplaneModelID string `json:"airplaneModelId"`
		ModelName       string `json:"modelName"`
		CabinLayoutID   string `json:"cabinLayoutId"`
		CabinLayoutName string `json:"cabinLayoutName"`
		Status          string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of airplanes is required"})
		return
	}
	items := make([]kafka.AirplaneItem, 0, len(inputs))
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			if in.AirlineID == "" && in.AirlineIata != "" {
				if err := tx.QueryRow(r.Context(), `SELECT id::text FROM airlines WHERE iata_code = $1`, in.AirlineIata).Scan(&in.AirlineID); err != nil {
					return fmt.Errorf("airplane %s: unknown airlineIata %q", in.TailNumber, in.AirlineIata)
				}
			}
			if in.AirplaneModelID == "" && in.ModelName != "" {
				if err := tx.QueryRow(r.Context(), `SELECT id::text FROM airplane_models WHERE model_name = $1`, in.ModelName).Scan(&in.AirplaneModelID); err != nil {
					return fmt.Errorf("airplane %s: unknown modelName %q", in.TailNumber, in.ModelName)
				}
			}
			if in.CabinLayoutID == "" && in.CabinLayoutName != "" {
				if err := tx.QueryRow(r.Context(), `SELECT id::text FROM cabin_layouts WHERE name = $1 AND airline_id = $2 LIMIT 1`, in.CabinLayoutName, in.AirlineID).Scan(&in.CabinLayoutID); err != nil {
					return fmt.Errorf("airplane %s: unknown cabinLayoutName %q", in.TailNumber, in.CabinLayoutName)
				}
			}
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

type scheduleLegInput struct {
	OriginAirportID      string `json:"originAirportId"`
	OriginIata           string `json:"originIata"`
	DestinationAirportID string `json:"destinationAirportId"`
	DestinationIata      string `json:"destinationIata"`
	DurationMinutes      int    `json:"durationMinutes"`
	LayoverAfterMinutes  int    `json:"layoverAfterMinutes"`
	DistanceKM           int    `json:"distanceKm"`
}

type scheduleInput struct {
	FlightNumber       string             `json:"flightNumber"`
	ReturnFlightNumber string             `json:"returnFlightNumber"`
	AirlineID          string             `json:"airlineId"`
	AirlineIata        string             `json:"airlineIata"`
	AirplaneID         string             `json:"airplaneId"`
	AirplaneTailNumber string             `json:"airplaneTailNumber"`
	FirstDepartureUTC  time.Time          `json:"firstDepartureUtc"`
	PeriodHours        int                `json:"periodHours"`
	HasReturn          bool               `json:"hasReturn"`
	ReturnAfterHours   int                `json:"returnAfterHours"`
	DefaultCurrency    string             `json:"defaultCurrency"`
	DefaultCabinFares  map[string]string  `json:"defaultCabinFares"`
	DefaultSeatAddons  map[string]string  `json:"defaultSeatAddons"`
	Legs               []scheduleLegInput `json:"legs"`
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

func resolveScheduleLegs(ctx context.Context, tx pgx.Tx, in *scheduleInput) ([]simulator.ScheduleLeg, error) {
	if in.AirlineID == "" && in.AirlineIata != "" {
		if err := tx.QueryRow(ctx, `SELECT id::text FROM airlines WHERE iata_code = $1`, in.AirlineIata).Scan(&in.AirlineID); err != nil {
			return nil, fmt.Errorf("schedule %s: unknown airlineIata %q", in.FlightNumber, in.AirlineIata)
		}
	}
	if in.AirplaneID == "" && in.AirplaneTailNumber != "" {
		if err := tx.QueryRow(ctx, `SELECT id::text FROM airplanes WHERE tail_number = $1`, in.AirplaneTailNumber).Scan(&in.AirplaneID); err != nil {
			return nil, fmt.Errorf("schedule %s: unknown airplaneTailNumber %q", in.FlightNumber, in.AirplaneTailNumber)
		}
	}
	legs := make([]simulator.ScheduleLeg, 0, len(in.Legs))
	for _, l := range in.Legs {
		origID := l.OriginAirportID
		if origID == "" && l.OriginIata != "" {
			if err := tx.QueryRow(ctx, `SELECT id::text FROM airports WHERE iata_code = $1`, l.OriginIata).Scan(&origID); err != nil {
				return nil, fmt.Errorf("schedule %s: unknown originIata %q", in.FlightNumber, l.OriginIata)
			}
		}
		destID := l.DestinationAirportID
		if destID == "" && l.DestinationIata != "" {
			if err := tx.QueryRow(ctx, `SELECT id::text FROM airports WHERE iata_code = $1`, l.DestinationIata).Scan(&destID); err != nil {
				return nil, fmt.Errorf("schedule %s: unknown destinationIata %q", in.FlightNumber, l.DestinationIata)
			}
		}
		legs = append(legs, simulator.ScheduleLeg{
			OriginAirportID:      origID,
			DestinationAirportID: destID,
			DurationMinutes:      l.DurationMinutes,
			LayoverAfterMinutes:  l.LayoverAfterMinutes,
			DistanceKM:           l.DistanceKM,
		})
	}
	return legs, nil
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
			legs, err := resolveScheduleLegs(r.Context(), tx, &in)
			if err != nil {
				return err
			}
			if in.DefaultCurrency == "" {
				in.DefaultCurrency = "INR"
			}
			legsJSON, _ := json.Marshal(legs)
			faresJSON, _ := json.Marshal(in.DefaultCabinFares)
			addonsJSON, _ := json.Marshal(in.DefaultSeatAddons)

			var existingID string
			if err := tx.QueryRow(r.Context(), `SELECT id::text FROM flight_schedules WHERE flight_number = $1 LIMIT 1`, in.FlightNumber).Scan(&existingID); err == nil && existingID != "" {
				if _, err := tx.Exec(r.Context(), `
					UPDATE flight_schedules
					SET return_flight_number = $1, airline_id = $2, airplane_id = $3,
					    first_departure_utc = $4, period_hours = $5, has_return = $6, return_after_hours = $7,
					    default_currency = $8, default_cabin_fares = $9::jsonb, default_seat_addons = $10::jsonb,
					    legs = $11::jsonb, active = TRUE, updated_at = NOW()
					WHERE id = $12
				`, in.ReturnFlightNumber, in.AirlineID, in.AirplaneID,
					in.FirstDepartureUTC, in.PeriodHours, in.HasReturn, in.ReturnAfterHours,
					in.DefaultCurrency, string(faresJSON), string(addonsJSON), string(legsJSON), existingID); err != nil {
					return err
				}
				createdIDs = append(createdIDs, existingID)
				continue
			}

			id, _ := uuid.NewV7()
			sid := id.String()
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
		legs, err := resolveScheduleLegs(r.Context(), tx, &in)
		if err != nil {
			return err
		}
		legsJSON, _ := json.Marshal(legs)
		faresJSON, _ := json.Marshal(in.DefaultCabinFares)
		addonsJSON, _ := json.Marshal(in.DefaultSeatAddons)
		_, err = tx.Exec(r.Context(), `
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

func (s *Server) handleBulkUpsertCabinLayouts(w http.ResponseWriter, r *http.Request) {
	var inputs []struct {
		AirlineIata      string `json:"airlineIata"`
		ModelName        string `json:"modelName"`
		Name             string `json:"name"`
		LayoutVersion    int    `json:"layoutVersion"`
		ExitRows         []int  `json:"exitRows"`
		ExtraLegroomRows []int  `json:"extraLegroomRows"`
		BlockedSeats     []string `json:"blockedSeats"`
		Zones            []struct {
			Name               string   `json:"name"`
			Class              string   `json:"class"`
			Deck               string   `json:"deck"`
			RowStart           int      `json:"rowStart"`
			RowEnd             int      `json:"rowEnd"`
			DisplayOrder       int      `json:"displayOrder"`
			Columns            []string `json:"columns"`
			AislesAfterColumns []string `json:"aislesAfterColumns"`
		} `json:"zones"`
	}
	if err := json.NewDecoder(r.Body).Decode(&inputs); err != nil || len(inputs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "non-empty array of cabin layouts is required"})
		return
	}

	toIntMap := func(vals []int) map[int]bool {
		m := make(map[int]bool, len(vals))
		for _, v := range vals {
			m[v] = true
		}
		return m
	}
	toStrMap := func(vals []string) map[string]bool {
		m := make(map[string]bool, len(vals))
		for _, v := range vals {
			m[v] = true
		}
		return m
	}
	hasStr := func(vals []string, target string) bool {
		for _, v := range vals {
			if v == target {
				return true
			}
		}
		return false
	}

	var created []kafka.CabinLayoutPayload
	if err := db.RunTransaction(r.Context(), s.pool, func(tx pgx.Tx) error {
		for _, in := range inputs {
			var airlineID, modelID string
			if err := tx.QueryRow(r.Context(), `SELECT id::text FROM airlines WHERE iata_code = $1`, in.AirlineIata).Scan(&airlineID); err != nil {
				return fmt.Errorf("cabin_layout %q: unknown airlineIata %q", in.Name, in.AirlineIata)
			}
			if err := tx.QueryRow(r.Context(), `SELECT id::text FROM airplane_models WHERE model_name = $1`, in.ModelName).Scan(&modelID); err != nil {
				return fmt.Errorf("cabin_layout %q: unknown modelName %q", in.Name, in.ModelName)
			}
			var existingID string
			if err := tx.QueryRow(r.Context(), `SELECT id::text FROM cabin_layouts WHERE airline_id = $1 AND airplane_model_id = $2 AND name = $3 LIMIT 1`, airlineID, modelID, in.Name).Scan(&existingID); err == nil && existingID != "" {
				continue
			}

			layoutUUID, _ := uuid.NewV7()
			layoutID := layoutUUID.String()
			exitSet := toIntMap(in.ExitRows)
			extraSet := toIntMap(in.ExtraLegroomRows)
			blockedSet := toStrMap(in.BlockedSeats)

			zones := make([]kafka.CabinZoneItem, 0, len(in.Zones))
			var seats []kafka.SeatDefinitionItem
			for _, z := range in.Zones {
				zoneUUID, _ := uuid.NewV7()
				zoneID := zoneUUID.String()
				zones = append(zones, kafka.CabinZoneItem{
					ID: zoneID, CabinLayoutID: layoutID, Name: z.Name, Class: z.Class, Deck: z.Deck,
					RowStart: z.RowStart, RowEnd: z.RowEnd, DisplayOrder: z.DisplayOrder,
					Columns: z.Columns, AislesAfterColumns: z.AislesAfterColumns,
				})
				for row := z.RowStart; row <= z.RowEnd; row++ {
					for colIdx, col := range z.Columns {
						seatNum := fmt.Sprintf("%d%s", row, col)
						seatType := "MIDDLE"
						if colIdx == 0 || colIdx == len(z.Columns)-1 {
							seatType = "WINDOW"
						} else if hasStr(z.AislesAfterColumns, col) || (colIdx > 0 && hasStr(z.AislesAfterColumns, z.Columns[colIdx-1])) {
							seatType = "AISLE"
						}
						seatUUID, _ := uuid.NewV7()
						seats = append(seats, kafka.SeatDefinitionItem{
							ID: seatUUID.String(), CabinLayoutID: layoutID, CabinZoneID: zoneID,
							SeatNumber: seatNum, ColumnLetter: col, RowNumber: row, ColumnOrder: colIdx + 1,
							SeatType: seatType, IsBlocked: blockedSet[seatNum],
							IsExitRow: exitSet[row], HasExtraLegroom: extraSet[row] || z.Class != "ECONOMY",
						})
					}
				}
			}

			ver := in.LayoutVersion
			if ver <= 0 {
				ver = 1
			}
			if _, err := tx.Exec(r.Context(),
				`INSERT INTO cabin_layouts (id, airplane_model_id, airline_id, name, total_seats, layout_version) VALUES ($1,$2,$3,$4,$5,$6)`,
				layoutID, modelID, airlineID, in.Name, len(seats), ver,
			); err != nil {
				return err
			}
			for _, z := range zones {
				colsJSON, _ := json.Marshal(z.Columns)
				aislesJSON, _ := json.Marshal(z.AislesAfterColumns)
				if _, err := tx.Exec(r.Context(),
					`INSERT INTO cabin_zones (id, cabin_layout_id, name, class, deck, row_start, row_end, display_order, columns, aisles_after_columns)
					 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb)`,
					z.ID, layoutID, z.Name, z.Class, z.Deck, z.RowStart, z.RowEnd, z.DisplayOrder, string(colsJSON), string(aislesJSON),
				); err != nil {
					return err
				}
			}
			for _, sd := range seats {
				if _, err := tx.Exec(r.Context(),
					`INSERT INTO seat_definitions (id, cabin_layout_id, cabin_zone_id, seat_number, column_letter, row_number, column_order, seat_type, is_blocked, is_exit_row, has_extra_legroom)
					 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
					sd.ID, layoutID, sd.CabinZoneID, sd.SeatNumber, sd.ColumnLetter, sd.RowNumber, sd.ColumnOrder, sd.SeatType, sd.IsBlocked, sd.IsExitRow, sd.HasExtraLegroom,
				); err != nil {
					return err
				}
			}
			created = append(created, kafka.CabinLayoutPayload{
				ID: layoutID, AirplaneModelID: modelID, AirlineID: airlineID, Name: in.Name,
				TotalSeats: len(seats), LayoutVersion: ver, Zones: zones, Seats: seats,
			})
		}
		return nil
	}); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": err.Error()})
		return
	}

	for _, layout := range created {
		if env, err := kafka.NewEnvelope(kafka.EventReferenceCabinLayoutCreated, "", time.Now().UTC(), layout); err == nil {
			_ = kafka.PublishJSON(r.Context(), s.producer, s.cfg.KafkaTopicAirlineConfig, layout.ID, env)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "created": len(created), "data": created})
}

func (s *Server) handleSyncSeed(w http.ResponseWriter, r *http.Request) {
	summary, err := s.seeder.SyncFromSeedDir(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	if err := s.scheduler.MaterializeHorizon(r.Context()); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "summary": summary})
}

func (s *Server) handleVerifyFlightSeat(w http.ResponseWriter, r *http.Request) {
	flightID := r.PathValue("id")
	seatDefID := r.URL.Query().Get("seatDefinitionId")

	var (
		status      string
		currency    string
		cabinsRaw   []byte
		addonsRaw   []byte
		bookedSeats int
		totalSeats  int
		airplaneID  string
	)
	if err := s.pool.QueryRow(r.Context(), `
		SELECT status, currency, cabin_fares, seat_addons, booked_seats, total_seats, airplane_id::text
		FROM flights
		WHERE id = $1
	`, flightID).Scan(&status, &currency, &cabinsRaw, &addonsRaw, &bookedSeats, &totalSeats, &airplaneID); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "flight not found"})
		return
	}

	var cabinFares map[string]string
	var seatAddons map[string]string
	_ = json.Unmarshal(cabinsRaw, &cabinFares)
	_ = json.Unmarshal(addonsRaw, &seatAddons)

	resp := map[string]any{
		"flightId":    flightID,
		"status":      status,
		"currency":    currency,
		"cabinFares":  cabinFares,
		"seatAddons":  seatAddons,
		"bookedSeats": bookedSeats,
		"totalSeats":  totalSeats,
	}

	if seatDefID != "" {
		var (
			seatNumber      string
			seatType        string
			isBlocked       bool
			isExitRow       bool
			hasExtraLegroom bool
			cabinClass      string
			bookedBy        *string
		)
		err := s.pool.QueryRow(r.Context(), `
			SELECT sd.seat_number, sd.seat_type, sd.is_blocked, sd.is_exit_row, sd.has_extra_legroom,
			       cz.class, fsb.booked_by
			FROM airplanes a
			JOIN seat_definitions sd ON sd.cabin_layout_id = a.cabin_layout_id
			JOIN cabin_zones cz ON cz.id = sd.cabin_zone_id
			LEFT JOIN flight_seat_bookings fsb
			  ON fsb.flight_id = $1 AND fsb.seat_definition_id = sd.id
			WHERE a.id = $2 AND sd.id = $3
			LIMIT 1
		`, flightID, airplaneID, seatDefID).Scan(
			&seatNumber, &seatType, &isBlocked, &isExitRow, &hasExtraLegroom, &cabinClass, &bookedBy,
		)
		if err != nil {
			writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "seat not found on flight"})
			return
		}
		available := status != "cancelled" && status != "departed" && status != "arrived" && !isBlocked && bookedBy == nil
		resp["seat"] = map[string]any{
			"seatDefinitionId": seatDefID,
			"seatNumber":       seatNumber,
			"seatType":         seatType,
			"isBlocked":        isBlocked,
			"isExitRow":        isExitRow,
			"hasExtraLegroom":  hasExtraLegroom,
			"cabinClass":       cabinClass,
			"available":        available,
			"bookedBy":         bookedBy,
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": resp})
}
