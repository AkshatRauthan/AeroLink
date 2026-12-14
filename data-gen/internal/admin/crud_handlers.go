package admin

import (
	"context"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"math"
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
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 500 {
			limit = parsed
		}
	}
	offset := 0
	if o := r.URL.Query().Get("offset"); o != "" {
		if parsed, err := strconv.Atoi(o); err == nil && parsed >= 0 {
			offset = parsed
		}
	}
	q := r.URL.Query().Get("q")
	status := r.URL.Query().Get("status")
	origin := r.URL.Query().Get("origin")
	dest := r.URL.Query().Get("destination")
	airline := r.URL.Query().Get("airline")
	depDate := r.URL.Query().Get("date")

	var total int
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*)
		FROM flights f
		JOIN airlines al ON al.id = f.airline_id
		JOIN airports ao ON ao.id = f.origin_airport_id
		JOIN airports ad ON ad.id = f.destination_airport_id
		WHERE ($1 = '' OR f.status = $1)
		  AND ($2 = '' OR UPPER(ao.iata_code) = UPPER($2))
		  AND ($3 = '' OR UPPER(ad.iata_code) = UPPER($3))
		  AND ($4 = '' OR UPPER(al.iata_code) = UPPER($4))
		  AND ($5 = '' OR DATE(f.scheduled_departure_utc) = $5::date)
		  AND ($6 = '' OR f.flight_number ILIKE '%' || $6 || '%'
		       OR ao.iata_code ILIKE '%' || $6 || '%'
		       OR ad.iata_code ILIKE '%' || $6 || '%'
		       OR al.iata_code ILIKE '%' || $6 || '%'
		       OR al.name ILIKE '%' || $6 || '%')
	`, status, origin, dest, airline, depDate, q).Scan(&total); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}

	rows, err := s.pool.Query(r.Context(), `
		SELECT f.id::text, f.flight_number, f.airline_id::text, al.iata_code, al.name,
		       COALESCE(p.tail_number, ''),
		       f.origin_airport_id::text, ao.iata_code, ao.name, ao.latitude, ao.longitude,
		       f.destination_airport_id::text, ad.iata_code, ad.name, ad.latitude, ad.longitude,
		       f.scheduled_departure_utc, f.scheduled_arrival_utc,
		       f.status, f.currency, f.cabin_fares, f.booked_seats, f.total_seats,
		       f.rival_target_pct, f.last_flexi_tier
		FROM flights f
		JOIN airlines al ON al.id = f.airline_id
		LEFT JOIN airplanes p ON p.id = f.airplane_id
		JOIN airports ao ON ao.id = f.origin_airport_id
		JOIN airports ad ON ad.id = f.destination_airport_id
		WHERE ($1 = '' OR f.status = $1)
		  AND ($2 = '' OR UPPER(ao.iata_code) = UPPER($2))
		  AND ($3 = '' OR UPPER(ad.iata_code) = UPPER($3))
		  AND ($4 = '' OR UPPER(al.iata_code) = UPPER($4))
		  AND ($5 = '' OR DATE(f.scheduled_departure_utc) = $5::date)
		  AND ($6 = '' OR f.flight_number ILIKE '%' || $6 || '%'
		       OR ao.iata_code ILIKE '%' || $6 || '%'
		       OR ad.iata_code ILIKE '%' || $6 || '%'
		       OR al.iata_code ILIKE '%' || $6 || '%'
		       OR al.name ILIKE '%' || $6 || '%')
		ORDER BY f.scheduled_departure_utc ASC
		LIMIT $7 OFFSET $8
	`, status, origin, dest, airline, depDate, q, limit, offset)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}
	defer rows.Close()

	type flightOut struct {
		ID                    string            `json:"id"`
		FlightNumber          string            `json:"flightNumber"`
		AirlineID             string            `json:"airlineId"`
		AirlineIata           string            `json:"airlineIata"`
		AirlineName           string            `json:"airlineName"`
		TailNumber            string            `json:"tailNumber"`
		OriginAirportID       string            `json:"originAirportId"`
		OriginIata            string            `json:"originIata"`
		OriginName            string            `json:"originName"`
		OriginLat             float64           `json:"originLat"`
		OriginLon             float64           `json:"originLon"`
		DestinationAirportID  string            `json:"destinationAirportId"`
		DestinationIata       string            `json:"destinationIata"`
		DestinationName       string            `json:"destinationName"`
		DestinationLat        float64           `json:"destinationLat"`
		DestinationLon        float64           `json:"destinationLon"`
		ScheduledDepartureUTC time.Time         `json:"scheduledDepartureUtc"`
		ScheduledArrivalUTC   time.Time         `json:"scheduledArrivalUtc"`
		Status                string            `json:"status"`
		Currency              string            `json:"currency"`
		CabinFares            map[string]string `json:"cabinFares"`
		BookedSeats           int               `json:"bookedSeats"`
		TotalSeats            int               `json:"totalSeats"`
		RivalTargetPct        int               `json:"rivalTargetPct"`
		LastFlexiTier         int               `json:"lastFlexiTier"`
	}
	items := make([]flightOut, 0)
	for rows.Next() {
		var it flightOut
		var faresRaw []byte
		if err := rows.Scan(
			&it.ID, &it.FlightNumber, &it.AirlineID, &it.AirlineIata, &it.AirlineName, &it.TailNumber,
			&it.OriginAirportID, &it.OriginIata, &it.OriginName, &it.OriginLat, &it.OriginLon,
			&it.DestinationAirportID, &it.DestinationIata, &it.DestinationName, &it.DestinationLat, &it.DestinationLon,
			&it.ScheduledDepartureUTC, &it.ScheduledArrivalUTC,
			&it.Status, &it.Currency, &faresRaw, &it.BookedSeats, &it.TotalSeats,
			&it.RivalTargetPct, &it.LastFlexiTier,
		); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
			return
		}
		_ = json.Unmarshal(faresRaw, &it.CabinFares)
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "total": total, "data": items})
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

func (s *Server) handleTelemetry(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	var counts struct {
		Cities           int `json:"cities"`
		Airports         int `json:"airports"`
		Airlines         int `json:"airlines"`
		AirplaneModels   int `json:"airplaneModels"`
		CabinLayouts     int `json:"cabinLayouts"`
		SeatDefinitions  int `json:"seatDefinitions"`
		Airplanes        int `json:"airplanes"`
		Schedules        int `json:"schedules"`
		Flights          int `json:"flights"`
		RivalBookings    int `json:"rivalBookings"`
		AerolinkBookings int `json:"aerolinkBookings"`
		EmittedEvents    int `json:"emittedEvents"`
	}

	_ = s.pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM cities),
			(SELECT COUNT(*) FROM airports),
			(SELECT COUNT(*) FROM airlines),
			(SELECT COUNT(*) FROM airplane_models),
			(SELECT COUNT(*) FROM cabin_layouts),
			(SELECT COUNT(*) FROM seat_definitions),
			(SELECT COUNT(*) FROM airplanes),
			(SELECT COUNT(*) FROM flight_schedules),
			(SELECT COUNT(*) FROM flights),
			(SELECT COUNT(*) FROM flight_seat_bookings WHERE booked_by = 'RIVAL_PLATFORM'),
			(SELECT COUNT(*) FROM flight_seat_bookings WHERE booked_by = 'AEROLINK'),
			(SELECT COUNT(*) FROM emitted_events)
	`).Scan(
		&counts.Cities, &counts.Airports, &counts.Airlines, &counts.AirplaneModels,
		&counts.CabinLayouts, &counts.SeatDefinitions, &counts.Airplanes,
		&counts.Schedules, &counts.Flights, &counts.RivalBookings,
		&counts.AerolinkBookings, &counts.EmittedEvents,
	)

	flightsByStatus := map[string]int{}
	if rows, err := s.pool.Query(ctx, `SELECT status, COUNT(*) FROM flights GROUP BY status`); err == nil {
		for rows.Next() {
			var st string
			var cnt int
			if rows.Scan(&st, &cnt) == nil {
				flightsByStatus[st] = cnt
			}
		}
		rows.Close()
	}

	var totalBooked, totalCapacity int
	_ = s.pool.QueryRow(ctx, `SELECT COALESCE(SUM(booked_seats),0), COALESCE(SUM(total_seats),0) FROM flights`).Scan(&totalBooked, &totalCapacity)
	avgOccupancyPct := 0.0
	if totalCapacity > 0 {
		avgOccupancyPct = float64(totalBooked) * 100.0 / float64(totalCapacity)
	}

	eventsByType15m := map[string]int{}
	if rows, err := s.pool.Query(ctx, `
		SELECT event_type, COUNT(*)
		FROM emitted_events
		WHERE published_at >= NOW() - INTERVAL '15 minutes'
		GROUP BY event_type
		ORDER BY 2 DESC
	`); err == nil {
		for rows.Next() {
			var et string
			var cnt int
			if rows.Scan(&et, &cnt) == nil {
				eventsByType15m[et] = cnt
			}
		}
		rows.Close()
	}

	type bucket struct {
		Minute string `json:"minute"`
		Count  int    `json:"count"`
	}
	throughputSeries := make([]bucket, 0, 15)
	if rows, err := s.pool.Query(ctx, `
		SELECT to_char(date_trunc('minute', published_at), 'HH24:MI') AS m, COUNT(*)
		FROM emitted_events
		WHERE published_at >= NOW() - INTERVAL '15 minutes'
		GROUP BY 1
		ORDER BY 1 ASC
	`); err == nil {
		for rows.Next() {
			var b bucket
			if rows.Scan(&b.Minute, &b.Count) == nil {
				throughputSeries = append(throughputSeries, b)
			}
		}
		rows.Close()
	}

	type recentEv struct {
		EventID      string    `json:"eventId"`
		EventType    string    `json:"eventType"`
		Topic        string    `json:"topic"`
		PartitionKey string    `json:"partitionKey"`
		PublishedAt  time.Time `json:"publishedAt"`
	}
	recentEvents := make([]recentEv, 0, 25)
	if rows, err := s.pool.Query(ctx, `
		SELECT event_id::text, event_type, topic, partition_key, published_at
		FROM emitted_events
		ORDER BY published_at DESC
		LIMIT 25
	`); err == nil {
		for rows.Next() {
			var ev recentEv
			if rows.Scan(&ev.EventID, &ev.EventType, &ev.Topic, &ev.PartitionKey, &ev.PublishedAt) == nil {
				recentEvents = append(recentEvents, ev)
			}
		}
		rows.Close()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"success":          true,
		"engine":           s.engine.Status(),
		"counts":           counts,
		"flightsByStatus":  flightsByStatus,
		"loadStats": map[string]any{
			"totalBookedSeats":  totalBooked,
			"totalSeatCapacity": totalCapacity,
			"avgOccupancyPct":   avgOccupancyPct,
		},
		"downstream":       s.checkDownstreamFlightService(ctx),
		"eventsByType15m":  eventsByType15m,
		"throughputSeries": throughputSeries,
		"recentEvents":     recentEvents,
	})
}

func (s *Server) checkDownstreamFlightService(ctx context.Context) map[string]any {
	start := time.Now()
	reqCtx, cancel := context.WithTimeout(ctx, 1200*time.Millisecond)
	defer cancel()
	req, _ := http.NewRequestWithContext(reqCtx, http.MethodGet, "http://127.0.0.1:7002/health", nil)
	resp, err := http.DefaultClient.Do(req)
	latMs := time.Since(start).Milliseconds()
	if err != nil {
		return map[string]any{"flightServiceUp": false, "latencyMs": latMs}
	}
	defer resp.Body.Close()
	return map[string]any{
		"flightServiceUp": resp.StatusCode >= 200 && resp.StatusCode < 300,
		"statusCode":      resp.StatusCode,
		"latencyMs":       latMs,
	}
}

func (s *Server) handleGetFlight(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var (
		flightNumber, airlineID, airlineIata, airlineName, tailNumber string
		originID, originIata, originName, destID, destIata, destName  string
		originLat, originLon, destLat, destLon                        float64
		depUTC, arrUTC                                                time.Time
		status, currency                                              string
		faresRaw, baseFaresRaw, addonsRaw                             []byte
		bookedSeats, totalSeats, rivalTargetPct, lastFlexiTier        int
	)
	err := s.pool.QueryRow(r.Context(), `
		SELECT f.flight_number, f.airline_id::text, al.iata_code, al.name, COALESCE(p.tail_number, ''),
		       f.origin_airport_id::text, ao.iata_code, ao.name, ao.latitude, ao.longitude,
		       f.destination_airport_id::text, ad.iata_code, ad.name, ad.latitude, ad.longitude,
		       f.scheduled_departure_utc, f.scheduled_arrival_utc,
		       f.status, f.currency, f.cabin_fares, COALESCE(f.base_cabin_fares, f.cabin_fares), f.seat_addons,
		       f.booked_seats, f.total_seats, f.rival_target_pct, f.last_flexi_tier
		FROM flights f
		JOIN airlines al ON al.id = f.airline_id
		LEFT JOIN airplanes p ON p.id = f.airplane_id
		JOIN airports ao ON ao.id = f.origin_airport_id
		JOIN airports ad ON ad.id = f.destination_airport_id
		WHERE f.id = $1
	`, id).Scan(
		&flightNumber, &airlineID, &airlineIata, &airlineName, &tailNumber,
		&originID, &originIata, &originName, &originLat, &originLon,
		&destID, &destIata, &destName, &destLat, &destLon,
		&depUTC, &arrUTC, &status, &currency, &faresRaw, &baseFaresRaw, &addonsRaw,
		&bookedSeats, &totalSeats, &rivalTargetPct, &lastFlexiTier,
	)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"success": false, "message": "flight not found"})
		return
	}

	var cabinFares, baseCabinFares, seatAddons map[string]string
	_ = json.Unmarshal(faresRaw, &cabinFares)
	_ = json.Unmarshal(baseFaresRaw, &baseCabinFares)
	_ = json.Unmarshal(addonsRaw, &seatAddons)

	now := time.Now().UTC()
	flexiTier := simulator.FlexiTier(now, depUTC)
	flexiTimeMult := simulator.FlexiTimeMultiplier(now, depUTC)
	loadFactorMult := simulator.LoadFactorMultiplier(bookedSeats, totalSeats)
	totalDurSec := arrUTC.Sub(depUTC).Seconds()
	progress := 0.0
	if totalDurSec > 0 && now.After(depUTC) {
		progress = math.Min(1.0, math.Max(0.0, now.Sub(depUTC).Seconds()/totalDurSec))
	}
	distKm, curLat, curLon, brg := greatCircleTelemetry(originLat, originLon, destLat, destLon, progress)

	kmh := 0
	kts := 0
	altFt := 0
	etaMin := 0
	if status == "departed" && totalDurSec > 0 {
		speed := math.Min(960, math.Max(420, distKm/(totalDurSec/3600.0)))
		kmh = int(math.Round(speed))
		kts = int(math.Round(speed / 1.852))
		if progress < 0.12 {
			altFt = int(math.Round((progress / 0.12) * 36000))
		} else if progress > 0.88 {
			altFt = int(math.Round(((1.0 - progress) / 0.12) * 36000))
		} else {
			altFt = 36000 + (len(flightNumber)%4)*1000
		}
		if rem := int(math.Ceil(arrUTC.Sub(now).Minutes())); rem > 0 {
			etaMin = rem
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"data": map[string]any{
			"id":                    id,
			"flightNumber":          flightNumber,
			"airlineId":             airlineID,
			"airlineIata":           airlineIata,
			"airlineName":           airlineName,
			"tailNumber":            tailNumber,
			"originAirportId":       originID,
			"originIata":            originIata,
			"originName":            originName,
			"originLat":             originLat,
			"originLon":             originLon,
			"destinationAirportId":  destID,
			"destinationIata":       destIata,
			"destinationName":       destName,
			"destinationLat":        destLat,
			"destinationLon":        destLon,
			"scheduledDepartureUtc": depUTC,
			"scheduledArrivalUtc":   arrUTC,
			"status":                status,
			"currency":              currency,
			"cabinFares":            cabinFares,
			"baseCabinFares":        baseCabinFares,
			"seatAddons":            seatAddons,
			"flexiTier":             flexiTier,
			"flexiTimeMultiplier":   flexiTimeMult,
			"loadFactorMultiplier":  loadFactorMult,
			"bookedSeats":           bookedSeats,
			"totalSeats":            totalSeats,
			"rivalTargetPct":        rivalTargetPct,
			"lastFlexiTier":         lastFlexiTier,
			"progress":              progress,
			"currentLat":            math.Round(curLat*10000) / 10000,
			"currentLon":            math.Round(curLon*10000) / 10000,
			"headingDeg":            math.Round(brg*10) / 10,
			"compass":               compassDirection(brg),
			"distanceKm":            int(math.Round(distKm)),
			"groundSpeedKts":        kts,
			"groundSpeedKmh":        kmh,
			"altitudeFt":            altFt,
			"etaMinutes":            etaMin,
		},
	})
}

func (s *Server) buildGlobeRadarBytes(ctx context.Context, status, airline string, limit int) ([]byte, string, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT f.id::text, f.flight_number, al.iata_code,
		       ao.iata_code, ao.latitude, ao.longitude,
		       ad.iata_code, ad.latitude, ad.longitude,
		       f.scheduled_departure_utc, f.scheduled_arrival_utc,
		       f.status, f.booked_seats, f.total_seats
		FROM flights f
		JOIN airlines al ON al.id = f.airline_id
		JOIN airports ao ON ao.id = f.origin_airport_id
		JOIN airports ad ON ad.id = f.destination_airport_id
		WHERE f.status IN ('departed', 'boarding', 'scheduled', 'delayed')
		  AND f.scheduled_arrival_utc >= NOW() - INTERVAL '15 minutes'
		  AND f.scheduled_departure_utc <= NOW() + INTERVAL '12 hours'
		  AND ($1 = '' OR f.status = $1)
		  AND ($2 = '' OR UPPER(al.iata_code) = UPPER($2))
		ORDER BY
			CASE f.status
				WHEN 'departed'  THEN 1
				WHEN 'boarding'  THEN 2
				WHEN 'delayed'   THEN 3
				WHEN 'scheduled' THEN 4
				ELSE 5
			END ASC,
			f.scheduled_departure_utc ASC
		LIMIT $3
	`, status, airline, limit)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()

	now := time.Now().UTC()
	type radarBlip struct {
		ID   string  `json:"id"`
		Fn   string  `json:"fn"`
		Al   string  `json:"al"`
		Orig string  `json:"orig"`
		Dest string  `json:"dest"`
		OLat float64 `json:"oLat"`
		OLon float64 `json:"oLon"`
		DLat float64 `json:"dLat"`
		DLon float64 `json:"dLon"`
		CLat float64 `json:"cLat"`
		CLon float64 `json:"cLon"`
		Hdg  float64 `json:"hdg"`
		Cmp  string  `json:"cmp"`
		Prg  float64 `json:"prg"`
		Spd  int     `json:"spd"`
		Kmh  int     `json:"kmh"`
		Alt  int     `json:"alt"`
		Eta  int     `json:"eta"`
		Km   int     `json:"km"`
		St   string  `json:"st"`
		Bk   int     `json:"bk"`
		Tot  int     `json:"tot"`
	}
	items := make([]radarBlip, 0)
	for rows.Next() {
		var (
			it             radarBlip
			depUTC, arrUTC time.Time
		)
		if err := rows.Scan(
			&it.ID, &it.Fn, &it.Al,
			&it.Orig, &it.OLat, &it.OLon,
			&it.Dest, &it.DLat, &it.DLon,
			&depUTC, &arrUTC,
			&it.St, &it.Bk, &it.Tot,
		); err != nil {
			return nil, "", err
		}
		it.OLat = math.Round(it.OLat*1000) / 1000
		it.OLon = math.Round(it.OLon*1000) / 1000
		it.DLat = math.Round(it.DLat*1000) / 1000
		it.DLon = math.Round(it.DLon*1000) / 1000

		totalDurSec := arrUTC.Sub(depUTC).Seconds()
		if totalDurSec > 0 && now.After(depUTC) {
			p := now.Sub(depUTC).Seconds() / totalDurSec
			if p < 0 {
				p = 0
			} else if p > 1 {
				p = 1
			}
			it.Prg = math.Round(p*10000) / 10000
		}

		distKm, curLat, curLon, brg := greatCircleTelemetry(it.OLat, it.OLon, it.DLat, it.DLon, it.Prg)
		it.Km = int(math.Round(distKm))
		it.CLat = math.Round(curLat*1000) / 1000
		it.CLon = math.Round(curLon*1000) / 1000
		it.Hdg = math.Round(brg*10) / 10
		it.Cmp = compassDirection(brg)

		if it.St == "departed" && totalDurSec > 0 {
			kmh := distKm / (totalDurSec / 3600.0)
			if kmh < 420 {
				kmh = 420
			} else if kmh > 960 {
				kmh = 960
			}
			it.Kmh = int(math.Round(kmh))
			it.Spd = int(math.Round(kmh / 1.852))
			if it.Prg < 0.12 {
				it.Alt = int(math.Round((it.Prg / 0.12) * 36000))
			} else if it.Prg > 0.88 {
				it.Alt = int(math.Round(((1.0 - it.Prg) / 0.12) * 36000))
			} else {
				it.Alt = 36000 + (len(it.Fn)%4)*1000
			}
			if remMin := int(math.Ceil(arrUTC.Sub(now).Minutes())); remMin > 0 {
				it.Eta = remMin
			}
		}
		items = append(items, it)
	}

	itemsBytes, err := json.Marshal(items)
	if err != nil {
		return nil, "", err
	}
	h := fnv.New64a()
	_, _ = h.Write(itemsBytes)
	etag := fmt.Sprintf(`W/"%x"`, h.Sum64())
	return itemsBytes, etag, nil
}

func (s *Server) handleGlobeFlights(w http.ResponseWriter, r *http.Request) {
	limit := 200
	if l := r.URL.Query().Get("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 300 {
			limit = parsed
		}
	}
	status := r.URL.Query().Get("status")
	if status == "" && r.URL.Query().Get("inAirOnly") != "false" {
		status = "departed"
	}
	airline := r.URL.Query().Get("airline")

	itemsBytes, etag, err := s.buildGlobeRadarBytes(r.Context(), status, airline, limit)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, max-age=3")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"success":true,"data":`))
	_, _ = w.Write(itemsBytes)
	_, _ = w.Write([]byte(`}`))
}

func (s *Server) handleGlobeStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	limit := 250
	if l := r.URL.Query().Get("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 300 {
			limit = parsed
		}
	}
	status := r.URL.Query().Get("status")
	if status == "" && r.URL.Query().Get("inAirOnly") != "false" {
		status = "departed"
	}
	airline := r.URL.Query().Get("airline")

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	lastEtag := ""
	push := func() bool {
		itemsBytes, etag, err := s.buildGlobeRadarBytes(r.Context(), status, airline, limit)
		if err != nil {
			return false
		}
		if etag == lastEtag {
			_, _ = fmt.Fprint(w, ": heartbeat\n\n")
			flusher.Flush()
			return true
		}
		lastEtag = etag
		_, _ = fmt.Fprintf(w, "event: radar\ndata: %s\n\n", itemsBytes)
		flusher.Flush()
		return true
	}

	if !push() {
		return
	}

	ticker := time.NewTicker(4 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			if !push() {
				return
			}
		}
	}
}

func greatCircleTelemetry(lat1Deg, lon1Deg, lat2Deg, lon2Deg, t float64) (distKm, curLat, curLon, bearingDeg float64) {
	const earthRadiusKm = 6371.0
	rad := math.Pi / 180.0
	lat1 := lat1Deg * rad
	lon1 := lon1Deg * rad
	lat2 := lat2Deg * rad
	lon2 := lon2Deg * rad

	dLat := lat2 - lat1
	dLon := lon2 - lon1
	a := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(lat1)*math.Cos(lat2)*math.Sin(dLon/2)*math.Sin(dLon/2)
	delta := 2 * math.Atan2(math.Sqrt(a), math.Sqrt(math.Max(0, 1-a)))
	distKm = earthRadiusKm * delta

	if delta < 1e-6 || t <= 0 {
		curLat = lat1Deg
		curLon = lon1Deg
	} else if t >= 1 {
		curLat = lat2Deg
		curLon = lon2Deg
	} else {
		sinDelta := math.Sin(delta)
		ca := math.Sin((1-t)*delta) / sinDelta
		cb := math.Sin(t*delta) / sinDelta
		x := ca*math.Cos(lat1)*math.Cos(lon1) + cb*math.Cos(lat2)*math.Cos(lon2)
		y := ca*math.Cos(lat1)*math.Sin(lon1) + cb*math.Cos(lat2)*math.Sin(lon2)
		z := ca*math.Sin(lat1) + cb*math.Sin(lat2)
		curLat = math.Atan2(z, math.Sqrt(x*x+y*y)) / rad
		curLon = math.Atan2(y, x) / rad
	}

	// Instantaneous bearing from current position towards destination
	cLat := curLat * rad
	cLon := curLon * rad
	dl := lon2 - cLon
	yb := math.Sin(dl) * math.Cos(lat2)
	xb := math.Cos(cLat)*math.Sin(lat2) - math.Sin(cLat)*math.Cos(lat2)*math.Cos(dl)
	bearingDeg = math.Mod((math.Atan2(yb, xb)/rad)+360.0, 360.0)
	return
}

func compassDirection(deg float64) string {
	dirs := []string{"N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"}
	idx := int(math.Round(deg/22.5)) % 16
	return dirs[idx]
}
