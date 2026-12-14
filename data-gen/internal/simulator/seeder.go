package simulator

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"time"

	"aerolink/data-gen/internal/config"
	"aerolink/data-gen/internal/db"
	"aerolink/data-gen/internal/kafka"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type seedAirportTemplate struct {
	CityName    string
	CityCode    string
	CountryCode string
	Timezone    string
	AirportName string
	IATA        string
	Lat         float64
	Lon         float64
}

var curatedAirports = []seedAirportTemplate{
	{"Mumbai", "BOM", "IN", "Asia/Kolkata", "Chhatrapati Shivaji Maharaj Intl", "BOM", 19.0896, 72.8656},
	{"Delhi", "DEL", "IN", "Asia/Kolkata", "Indira Gandhi Intl", "DEL", 28.5562, 77.1000},
	{"Bengaluru", "BLR", "IN", "Asia/Kolkata", "Kempegowda Intl", "BLR", 13.1986, 77.7066},
	{"Hyderabad", "HYD", "IN", "Asia/Kolkata", "Rajiv Gandhi Intl", "HYD", 17.2403, 78.4294},
	{"Chennai", "MAA", "IN", "Asia/Kolkata", "Chennai Intl", "MAA", 12.9941, 80.1709},
	{"Kolkata", "CCU", "IN", "Asia/Kolkata", "Netaji Subhas Chandra Bose Intl", "CCU", 22.6547, 88.4467},
	{"Pune", "PNQ", "IN", "Asia/Kolkata", "Pune Airport", "PNQ", 18.5821, 73.9197},
	{"Ahmedabad", "AMD", "IN", "Asia/Kolkata", "Sardar Vallabhbhai Patel Intl", "AMD", 23.0772, 72.6347},
	{"Goa", "GOI", "IN", "Asia/Kolkata", "Manohar Intl", "GOX", 15.7305, 73.8682},
	{"Kochi", "COK", "IN", "Asia/Kolkata", "Cochin Intl", "COK", 10.1520, 76.4019},
	{"Jaipur", "JAI", "IN", "Asia/Kolkata", "Jaipur Intl", "JAI", 26.8242, 75.8122},
	{"Lucknow", "LKO", "IN", "Asia/Kolkata", "Chaudhary Charan Singh Intl", "LKO", 26.7606, 80.8893},
	{"Dubai", "DXB", "AE", "Asia/Dubai", "Dubai Intl", "DXB", 25.2532, 55.3657},
	{"Singapore", "SIN", "SG", "Asia/Singapore", "Changi Airport", "SIN", 1.3644, 103.9915},
	{"London", "LON", "GB", "Europe/London", "Heathrow Airport", "LHR", 51.4700, -0.4543},
	{"Frankfurt", "FRA", "DE", "Europe/Berlin", "Frankfurt Airport", "FRA", 50.0379, 8.5622},
	{"Tokyo", "TYO", "JP", "Asia/Tokyo", "Haneda Airport", "HND", 35.5494, 139.7798},
	{"New York", "NYC", "US", "America/New_York", "John F. Kennedy Intl", "JFK", 40.6413, -73.7781},
}

type seedAirlineTemplate struct {
	Name        string
	ICAO        string
	IATA        string
	CountryCode string
}

var curatedAirlines = []seedAirlineTemplate{
	{"IndiGo", "IGO", "6E", "IN"},
	{"Air India", "AIC", "AI", "IN"},
	{"Akasa Air", "AKJ", "QP", "IN"},
	{"SpiceJet", "SEJ", "SG", "IN"},
	{"Emirates", "UAE", "EK", "AE"},
	{"Singapore Airlines", "SIA", "SQ", "SG"},
	{"Lufthansa", "DLH", "LH", "DE"},
}

type seedModelTemplate struct {
	ModelName    string
	Manufacturer string
	MaxDecks     int
	MaxCapacity  int
	Rows         int
	Cols         []string
	AislesAfter  []string
}

var curatedModels = []seedModelTemplate{
	{"Airbus A320neo", "Airbus", 1, 180, 30, []string{"A", "B", "C", "D", "E", "F"}, []string{"C"}},
	{"Boeing 737 MAX 8", "Boeing", 1, 189, 31, []string{"A", "B", "C", "D", "E", "F"}, []string{"C"}},
	{"Boeing 787-9", "Boeing", 1, 290, 36, []string{"A", "B", "C", "D", "E", "F", "G", "H", "J"}, []string{"C", "F"}},
}

type Seeder struct {
	pool     *pgxpool.Pool
	producer *kafka.Producer
	cfg      *config.Config
	rng      *RNG
}

func NewSeeder(pool *pgxpool.Pool, producer *kafka.Producer, cfg *config.Config, rng *RNG) *Seeder {
	return &Seeder{pool: pool, producer: producer, cfg: cfg, rng: rng}
}

func (s *Seeder) Run(ctx context.Context) error {
	var existingFlights int
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM flights`).Scan(&existingFlights); err != nil {
		return fmt.Errorf("check existing flights: %w", err)
	}
	if existingFlights > 0 {
		log.Printf("[seeder] database already contains %d flights; skipping initial seed", existingFlights)
		return nil
	}

	var (
		cities    []kafka.CityItem
		airports  []kafka.AirportItem
		airlines  []kafka.AirlineItem
		models    []kafka.AirplaneModelItem
		layouts   []kafka.CabinLayoutPayload
		airplanes []kafka.AirplaneItem
		schedules []FlightSchedule
	)

	loaded, usedJSON, err := loadSeedFromDir(s.cfg.SeedDir, s.rng)
	if err != nil {
		return fmt.Errorf("load seed json from %s: %w", s.cfg.SeedDir, err)
	}
	if usedJSON {
		log.Printf("[seeder] loaded pre-seed JSON files from %s (seed=%d)", s.cfg.SeedDir, s.rng.Seed())
		cities = loaded.cities
		airports = loaded.airports
		airlines = loaded.airlines
		models = loaded.models
		layouts = loaded.layouts
		airplanes = loaded.airplanes
		schedules = loaded.schedules
	} else {
		log.Printf("[seeder] seeding %d airports and full route network (seed=%d)...",
			len(curatedAirports), s.rng.Seed())
		cities, airports = s.buildCitiesAndAirports()
		airlines = s.buildAirlines()
		models = s.buildModels()
		layouts = s.buildCabinLayouts(airlines, models)
		airplanes = s.buildAirplanes(airlines, models, layouts)
		schedules = s.buildSchedules(airports, airlines, airplanes)
	}

	routes := s.buildRoutes(airports)
	flights := s.buildFlights(airlines, airplanes, layouts, routes)

	if err := s.persistAll(ctx, cities, airports, airlines, models, layouts, airplanes, routes, schedules, flights); err != nil {
		return err
	}

	if err := s.publishAll(ctx, cities, airports, airlines, models, layouts, airplanes, flights); err != nil {
		return err
	}

	log.Printf("[seeder] completed: %d cities, %d airports, %d airlines, %d layouts, %d airplanes, %d flights",
		len(cities), len(airports), len(airlines), len(layouts), len(airplanes), len(flights))
	return nil
}

func (s *Seeder) buildCitiesAndAirports() ([]kafka.CityItem, []kafka.AirportItem) {
	cities := make([]kafka.CityItem, 0, len(curatedAirports))
	airports := make([]kafka.AirportItem, 0, len(curatedAirports))

	for _, tpl := range curatedAirports {
		cityID := s.rng.DeterministicUUID()
		airportID := s.rng.DeterministicUUID()
		cities = append(cities, kafka.CityItem{
			ID:          cityID,
			Name:        tpl.CityName,
			Timezone:    tpl.Timezone,
			CityCode:    tpl.CityCode,
			CountryCode: tpl.CountryCode,
		})
		airports = append(airports, kafka.AirportItem{
			ID:        airportID,
			CityID:    cityID,
			Name:      tpl.AirportName,
			Timezone:  tpl.Timezone,
			IataCode:  tpl.IATA,
			Latitude:  math.Round(tpl.Lat*10000) / 10000,
			Longitude: math.Round(tpl.Lon*10000) / 10000,
		})
	}
	return cities, airports
}

func (s *Seeder) buildAirlines() []kafka.AirlineItem {
	out := make([]kafka.AirlineItem, 0, len(curatedAirlines))
	for _, a := range curatedAirlines {
		icao := a.ICAO
		out = append(out, kafka.AirlineItem{
			ID:          s.rng.DeterministicUUID(),
			Name:        a.Name,
			IcaoCode:    &icao,
			IataCode:    a.IATA,
			CountryCode: a.CountryCode,
			Status:      "ACTIVE",
		})
	}
	return out
}

func (s *Seeder) buildModels() []kafka.AirplaneModelItem {
	out := make([]kafka.AirplaneModelItem, 0, len(curatedModels))
	for _, m := range curatedModels {
		out = append(out, kafka.AirplaneModelItem{
			ID:           s.rng.DeterministicUUID(),
			ModelName:    m.ModelName,
			Manufacturer: m.Manufacturer,
			MaxDecks:     m.MaxDecks,
			MaxCapacity:  m.MaxCapacity,
		})
	}
	return out
}

func (s *Seeder) buildCabinLayouts(airlines []kafka.AirlineItem, models []kafka.AirplaneModelItem) []kafka.CabinLayoutPayload {
	layouts := make([]kafka.CabinLayoutPayload, 0, len(airlines)*len(models))
	for _, airline := range airlines {
		for mIdx, model := range models {
			tpl := curatedModels[mIdx]
			layoutID := s.rng.DeterministicUUID()
			zones := []kafka.CabinZoneItem{
				{
					ID:                 s.rng.DeterministicUUID(),
					CabinLayoutID:      layoutID,
					Name:               "Business",
					Class:              "BUSINESS",
					Deck:               "MAIN",
					RowStart:           1,
					RowEnd:             3,
					DisplayOrder:       1,
					Columns:            tpl.Cols,
					AislesAfterColumns: tpl.AislesAfter,
				},
				{
					ID:                 s.rng.DeterministicUUID(),
					CabinLayoutID:      layoutID,
					Name:               "Premium Economy",
					Class:              "PREMIUM_ECONOMY",
					Deck:               "MAIN",
					RowStart:           4,
					RowEnd:             8,
					DisplayOrder:       2,
					Columns:            tpl.Cols,
					AislesAfterColumns: tpl.AislesAfter,
				},
				{
					ID:                 s.rng.DeterministicUUID(),
					CabinLayoutID:      layoutID,
					Name:               "Economy",
					Class:              "ECONOMY",
					Deck:               "MAIN",
					RowStart:           9,
					RowEnd:             tpl.Rows,
					DisplayOrder:       3,
					Columns:            tpl.Cols,
					AislesAfterColumns: tpl.AislesAfter,
				},
			}

			seats := make([]kafka.SeatDefinitionItem, 0, tpl.Rows*len(tpl.Cols))
			for _, z := range zones {
				for row := z.RowStart; row <= z.RowEnd; row++ {
					for colIdx, col := range z.Columns {
						seatType := "MIDDLE"
						if colIdx == 0 || colIdx == len(z.Columns)-1 {
							seatType = "WINDOW"
						} else if contains(z.AislesAfterColumns, col) || (colIdx > 0 && contains(z.AislesAfterColumns, z.Columns[colIdx-1])) {
							seatType = "AISLE"
						}
						isExit := row == 12 || row == 13
						seats = append(seats, kafka.SeatDefinitionItem{
							ID:              s.rng.DeterministicUUID(),
							CabinLayoutID:   layoutID,
							CabinZoneID:     z.ID,
							SeatNumber:      fmt.Sprintf("%d%s", row, col),
							ColumnLetter:    col,
							RowNumber:       row,
							ColumnOrder:     colIdx + 1,
							SeatType:        seatType,
							IsBlocked:       row == tpl.Rows && colIdx == len(z.Columns)-1,
							IsExitRow:       isExit,
							HasExtraLegroom: isExit || z.Class != "ECONOMY",
						})
					}
				}
			}

			layouts = append(layouts, kafka.CabinLayoutPayload{
				ID:              layoutID,
				AirplaneModelID: model.ID,
				AirlineID:       airline.ID,
				Name:            fmt.Sprintf("%s %s Standard", airline.IataCode, model.ModelName),
				TotalSeats:      len(seats),
				LayoutVersion:   1,
				Zones:           zones,
				Seats:           seats,
			})
		}
	}
	return layouts
}

func (s *Seeder) buildAirplanes(airlines []kafka.AirlineItem, models []kafka.AirplaneModelItem, layouts []kafka.CabinLayoutPayload) []kafka.AirplaneItem {
	airplanes := make([]kafka.AirplaneItem, 0, len(layouts)*2)
	seq := 100
	for _, layout := range layouts {
		for k := 0; k < 2; k++ {
			seq++
			airplanes = append(airplanes, kafka.AirplaneItem{
				ID:              s.rng.DeterministicUUID(),
				TailNumber:      fmt.Sprintf("VT-AL%d", seq),
				AirlineID:       layout.AirlineID,
				AirplaneModelID: layout.AirplaneModelID,
				CabinLayoutID:   layout.ID,
				Status:          "ACTIVE",
			})
		}
	}
	return airplanes
}

type routeItem struct {
	ID            string
	OriginID      string
	DestinationID string
	DistanceKM    int
	DurationMin   int
}

func (s *Seeder) buildRoutes(airports []kafka.AirportItem) []routeItem {
	routes := make([]routeItem, 0, len(airports)*(len(airports)-1))
	for _, orig := range airports {
		for _, dest := range airports {
			if orig.ID == dest.ID {
				continue
			}
			dist := 350 + s.rng.IntN(4200)
			dur := int(float64(dist)/12.5) + 35
			routes = append(routes, routeItem{
				ID:            s.rng.DeterministicUUID(),
				OriginID:      orig.ID,
				DestinationID: dest.ID,
				DistanceKM:    dist,
				DurationMin:   dur,
			})
		}
	}
	return routes
}

func (s *Seeder) buildFlights(
	airlines []kafka.AirlineItem,
	airplanes []kafka.AirplaneItem,
	layouts []kafka.CabinLayoutPayload,
	routes []routeItem,
) []kafka.FlightCreatedPayload {
	airlineByID := make(map[string]kafka.AirlineItem, len(airlines))
	for _, a := range airlines {
		airlineByID[a.ID] = a
	}

	now := time.Now().UTC()
	horizonHours := max(24, s.cfg.FlightHorizonDays*24)
	flights := make([]kafka.FlightCreatedPayload, 0, len(routes))

	for _, route := range routes {
		plane := Pick(s.rng, airplanes)
		airline := airlineByID[plane.AirlineID]

		depOffsetHours := 2 + s.rng.IntN(horizonHours)
		dep := now.Add(time.Duration(depOffsetHours) * time.Hour).Truncate(time.Minute)
		arr := dep.Add(time.Duration(route.DurationMin) * time.Minute)

		cabinFares, seatAddons := ComputeInitialPricing(s.rng, route.DistanceKM, airline.IataCode, now, dep)

		flights = append(flights, kafka.FlightCreatedPayload{
			ID:                    s.rng.DeterministicUUID(),
			FlightNumber:          fmt.Sprintf("%s-%d", airline.IataCode, 100+s.rng.IntN(899)),
			AirlineID:             airline.ID,
			AirplaneID:            plane.ID,
			CabinLayoutID:         plane.CabinLayoutID,
			OriginAirportID:       route.OriginID,
			DestinationAirportID:  route.DestinationID,
			ScheduledDepartureUTC: dep,
			ScheduledArrivalUTC:   arr,
			Status:                "scheduled",
			Currency:              "INR",
			CabinFares:            cabinFares,
			SeatAddons:            seatAddons,
		})
	}
	return flights
}

func (s *Seeder) buildSchedules(
	airports []kafka.AirportItem,
	airlines []kafka.AirlineItem,
	airplanes []kafka.AirplaneItem,
) []FlightSchedule {
	if len(airports) < 4 || len(airplanes) == 0 {
		return nil
	}
	airlineByID := make(map[string]kafka.AirlineItem, len(airlines))
	for _, a := range airlines {
		airlineByID[a.ID] = a
	}

	now := time.Now().UTC().Truncate(time.Hour).Add(2 * time.Hour)
	count := min(5, len(airplanes))
	schedules := make([]FlightSchedule, 0, count)

	for i := 0; i < count; i++ {
		plane := airplanes[i*2%len(airplanes)]
		airline := airlineByID[plane.AirlineID]

		// Build a 3-leg multi-destination route (e.g. A -> B -> C -> D) with return trip.
		legCount := 3
		if len(airports) < 4 {
			legCount = 2
		}
		legs := make([]ScheduleLeg, 0, legCount)
		for l := 0; l < legCount; l++ {
			orig := airports[(i+l)%len(airports)]
			dest := airports[(i+l+1)%len(airports)]
			dur := 110 + l*150
			layover := 90
			if l == legCount-1 {
				layover = 0
			}
			legs = append(legs, ScheduleLeg{
				OriginAirportID:      orig.ID,
				DestinationAirportID: dest.ID,
				DurationMinutes:      dur,
				LayoverAfterMinutes:  layover,
				DistanceKM:           900 + l*1600,
			})
		}

		num := 300 + i
		defaultFares, defaultAddons := ComputeInitialPricing(s.rng, 1800, airline.IataCode, now, now.Add(72*time.Hour))
		schedules = append(schedules, FlightSchedule{
			ID:                 s.rng.DeterministicUUID(),
			FlightNumber:       fmt.Sprintf("%s-%d", airline.IataCode, num),
			ReturnFlightNumber: fmt.Sprintf("%s-%dR", airline.IataCode, num),
			AirlineID:          airline.ID,
			AirlineIATA:        airline.IataCode,
			AirplaneID:         plane.ID,
			FirstDepartureUTC:  now.Add(time.Duration(i*4) * time.Hour),
			PeriodHours:        72,
			HasReturn:          true,
			ReturnAfterHours:   10,
			DefaultCurrency:    "INR",
			DefaultCabinFares:  defaultFares,
			DefaultSeatAddons:  defaultAddons,
			Legs:               legs,
		})
	}
	return schedules
}

func (s *Seeder) persistAll(
	ctx context.Context,
	cities []kafka.CityItem,
	airports []kafka.AirportItem,
	airlines []kafka.AirlineItem,
	models []kafka.AirplaneModelItem,
	layouts []kafka.CabinLayoutPayload,
	airplanes []kafka.AirplaneItem,
	routes []routeItem,
	schedules []FlightSchedule,
	flights []kafka.FlightCreatedPayload,
) error {
	return db.RunTransaction(ctx, s.pool, func(tx pgx.Tx) error {

	for _, c := range cities {
		if _, err := tx.Exec(ctx,
			`INSERT INTO cities (id, name, timezone, city_code, country_code) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
			c.ID, c.Name, c.Timezone, c.CityCode, c.CountryCode,
		); err != nil {
			return err
		}
	}
	for _, a := range airports {
		if _, err := tx.Exec(ctx,
			`INSERT INTO airports (id, city_id, name, timezone, iata_code, latitude, longitude) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
			a.ID, a.CityID, a.Name, a.Timezone, a.IataCode, a.Latitude, a.Longitude,
		); err != nil {
			return err
		}
	}
	for _, al := range airlines {
		if _, err := tx.Exec(ctx,
			`INSERT INTO airlines (id, name, icao_code, iata_code, country_code, status) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
			al.ID, al.Name, al.IcaoCode, al.IataCode, al.CountryCode, al.Status,
		); err != nil {
			return err
		}
	}
	for _, m := range models {
		if _, err := tx.Exec(ctx,
			`INSERT INTO airplane_models (id, model_name, manufacturer, max_decks, max_capacity) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
			m.ID, m.ModelName, m.Manufacturer, m.MaxDecks, m.MaxCapacity,
		); err != nil {
			return err
		}
	}
	for _, l := range layouts {
		if _, err := tx.Exec(ctx,
			`INSERT INTO cabin_layouts (id, airplane_model_id, airline_id, name, total_seats, layout_version) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
			l.ID, l.AirplaneModelID, l.AirlineID, l.Name, l.TotalSeats, l.LayoutVersion,
		); err != nil {
			return err
		}
		for _, z := range l.Zones {
			colsJSON, _ := json.Marshal(z.Columns)
			aislesJSON, _ := json.Marshal(z.AislesAfterColumns)
			if _, err := tx.Exec(ctx,
				`INSERT INTO cabin_zones (id, cabin_layout_id, name, class, deck, row_start, row_end, display_order, columns, aisles_after_columns)
				 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb) ON CONFLICT DO NOTHING`,
				z.ID, z.CabinLayoutID, z.Name, z.Class, z.Deck, z.RowStart, z.RowEnd, z.DisplayOrder, string(colsJSON), string(aislesJSON),
			); err != nil {
				return err
			}
		}
		for _, seat := range l.Seats {
			if _, err := tx.Exec(ctx,
				`INSERT INTO seat_definitions (id, cabin_layout_id, cabin_zone_id, seat_number, column_letter, row_number, column_order, seat_type, is_blocked, is_exit_row, has_extra_legroom)
				 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
				seat.ID, seat.CabinLayoutID, seat.CabinZoneID, seat.SeatNumber, seat.ColumnLetter, seat.RowNumber, seat.ColumnOrder, seat.SeatType, seat.IsBlocked, seat.IsExitRow, seat.HasExtraLegroom,
			); err != nil {
				return err
			}
		}
	}
	for _, p := range airplanes {
		if _, err := tx.Exec(ctx,
			`INSERT INTO airplanes (id, tail_number, airline_id, airplane_model_id, cabin_layout_id, status) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
			p.ID, p.TailNumber, p.AirlineID, p.AirplaneModelID, p.CabinLayoutID, p.Status,
		); err != nil {
			return err
		}
	}
	for _, r := range routes {
		if _, err := tx.Exec(ctx,
			`INSERT INTO routes (id, origin_airport_id, destination_airport_id, distance_km, typical_duration_min) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
			r.ID, r.OriginID, r.DestinationID, r.DistanceKM, r.DurationMin,
		); err != nil {
			return err
		}
	}
	for _, sc := range schedules {
		legsJSON, _ := json.Marshal(sc.Legs)
		faresJSON, _ := json.Marshal(sc.DefaultCabinFares)
		addonsJSON, _ := json.Marshal(sc.DefaultSeatAddons)
		if _, err := tx.Exec(ctx,
			`INSERT INTO flight_schedules (id, flight_number, return_flight_number, airline_id, airplane_id, first_departure_utc, period_hours, has_return, return_after_hours, default_currency, default_cabin_fares, default_seat_addons, legs)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb) ON CONFLICT DO NOTHING`,
			sc.ID, sc.FlightNumber, sc.ReturnFlightNumber, sc.AirlineID, sc.AirplaneID,
			sc.FirstDepartureUTC, sc.PeriodHours, sc.HasReturn, sc.ReturnAfterHours,
			sc.DefaultCurrency, string(faresJSON), string(addonsJSON), string(legsJSON),
		); err != nil {
			return err
		}
	}
	for _, f := range flights {
		faresJSON, _ := json.Marshal(f.CabinFares)
		addonsJSON, _ := json.Marshal(f.SeatAddons)
		if _, err := tx.Exec(ctx,
			`INSERT INTO flights (id, flight_number, airline_id, airplane_id, origin_airport_id, destination_airport_id, scheduled_departure_utc, scheduled_arrival_utc, status, currency, cabin_fares, seat_addons)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb) ON CONFLICT DO NOTHING`,
			f.ID, f.FlightNumber, f.AirlineID, f.AirplaneID, f.OriginAirportID, f.DestinationAirportID,
			f.ScheduledDepartureUTC, f.ScheduledArrivalUTC, f.Status, f.Currency, string(faresJSON), string(addonsJSON),
		); err != nil {
			return err
		}
	}

	return nil
	})
}

func (s *Seeder) publishAll(
	ctx context.Context,
	cities []kafka.CityItem,
	airports []kafka.AirportItem,
	airlines []kafka.AirlineItem,
	models []kafka.AirplaneModelItem,
	layouts []kafka.CabinLayoutPayload,
	airplanes []kafka.AirplaneItem,
	flights []kafka.FlightCreatedPayload,
) error {
	now := time.Now().UTC()
	refTopic := s.cfg.KafkaTopicReference
	airlineTopic := s.cfg.KafkaTopicAirlineConfig
	flightTopic := s.cfg.KafkaTopicFlights

	// Secondary geography & aircraft catalogue -> flight.reference.updated
	if env, err := kafka.NewEnvelope(kafka.EventReferenceCitiesUpserted, "", now, cities); err == nil {
		if err := kafka.PublishJSON(ctx, s.producer, refTopic, "ref:cities", env); err != nil {
			return err
		}
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirportsUpserted, "", now, airports); err == nil {
		if err := kafka.PublishJSON(ctx, s.producer, refTopic, "ref:airports", env); err != nil {
			return err
		}
	}
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirplaneModelsUpserted, "", now, models); err == nil {
		if err := kafka.PublishJSON(ctx, s.producer, refTopic, "ref:models", env); err != nil {
			return err
		}
	}

	// Airline-specific configs (airlines + cabin/seat layouts) -> airline.config.updated
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirlinesUpserted, "", now, airlines); err == nil {
		if err := kafka.PublishJSON(ctx, s.producer, airlineTopic, "airline:airlines", env); err != nil {
			return err
		}
	}
	for _, layout := range layouts {
		env, err := kafka.NewEnvelope(kafka.EventReferenceCabinLayoutCreated, "", now, layout)
		if err != nil {
			return err
		}
		if err := kafka.PublishJSON(ctx, s.producer, airlineTopic, layout.ID, env); err != nil {
			return err
		}
	}

	// Cross-topic barrier: let flight-service commit cabin_layouts before airplanes arrive.
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(1500 * time.Millisecond):
	}

	// Airplanes -> flight.reference.updated (emitted after models & layouts)
	if env, err := kafka.NewEnvelope(kafka.EventReferenceAirplanesUpserted, "", now, airplanes); err == nil {
		if err := kafka.PublishJSON(ctx, s.producer, refTopic, "ref:airplanes", env); err != nil {
			return err
		}
	}

	// Cross-topic barrier: let flight-service commit airplanes before flights arrive.
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(1000 * time.Millisecond):
	}

	// Flights -> flight.data.generated
	for _, f := range flights {
		env, err := kafka.NewEnvelope(kafka.EventFlightCreated, f.ID, now, f)
		if err != nil {
			return err
		}
		if err := kafka.PublishJSON(ctx, s.producer, flightTopic, f.ID, env); err != nil {
			return err
		}
	}
	return nil
}

func contains(items []string, target string) bool {
	for _, it := range items {
		if it == target {
			return true
		}
	}
	return false
}

// SyncFromSeedDir idempotently upserts/appends all 7 JSON seed files from SEED_DIR
// without truncating existing data, and publishes updates to Kafka in topological order.
func (s *Seeder) SyncFromSeedDir(ctx context.Context) (map[string]int, error) {
	loaded, usedJSON, err := loadSeedFromDir(s.cfg.SeedDir, s.rng)
	if err != nil {
		return nil, err
	}
	if !usedJSON {
		return nil, fmt.Errorf("no seed JSON files found in %s", s.cfg.SeedDir)
	}

	// Build reverse lookup maps from loaded deterministic IDs to natural keys
	cityCodeBySeedID := make(map[string]string, len(loaded.cities))
	for _, c := range loaded.cities {
		cityCodeBySeedID[c.ID] = c.CityCode
	}
	airportIATABySeedID := make(map[string]string, len(loaded.airports))
	for _, a := range loaded.airports {
		airportIATABySeedID[a.ID] = a.IataCode
	}
	airlineIATABySeedID := make(map[string]string, len(loaded.airlines))
	for _, al := range loaded.airlines {
		airlineIATABySeedID[al.ID] = al.IataCode
	}
	modelNameBySeedID := make(map[string]string, len(loaded.models))
	for _, m := range loaded.models {
		modelNameBySeedID[m.ID] = m.ModelName
	}
	layoutNameBySeedID := make(map[string]string, len(loaded.layouts))
	for _, l := range loaded.layouts {
		layoutNameBySeedID[l.ID] = l.Name
	}
	tailBySeedID := make(map[string]string, len(loaded.airplanes))
	for _, p := range loaded.airplanes {
		tailBySeedID[p.ID] = p.TailNumber
	}

	var (
		outCities    = make([]kafka.CityItem, 0, len(loaded.cities))
		outAirports  = make([]kafka.AirportItem, 0, len(loaded.airports))
		outAirlines  = make([]kafka.AirlineItem, 0, len(loaded.airlines))
		outModels    = make([]kafka.AirplaneModelItem, 0, len(loaded.models))
		outLayouts   = make([]kafka.CabinLayoutPayload, 0, len(loaded.layouts))
		outAirplanes = make([]kafka.AirplaneItem, 0, len(loaded.airplanes))
		schedAdded   = 0
	)

	if err := db.RunTransaction(ctx, s.pool, func(tx pgx.Tx) error {
		cityIDMap := make(map[string]string, len(loaded.cities))
		for _, c := range loaded.cities {
			var actual kafka.CityItem
			if err := tx.QueryRow(ctx, `
				INSERT INTO cities (id, name, timezone, city_code, country_code)
				VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (city_code) DO UPDATE
				SET name = EXCLUDED.name, timezone = EXCLUDED.timezone, country_code = EXCLUDED.country_code, updated_at = NOW()
				RETURNING id::text, name, timezone, city_code, country_code
			`, c.ID, c.Name, c.Timezone, c.CityCode, c.CountryCode).Scan(
				&actual.ID, &actual.Name, &actual.Timezone, &actual.CityCode, &actual.CountryCode,
			); err != nil {
				return err
			}
			cityIDMap[c.CityCode] = actual.ID
			outCities = append(outCities, actual)
		}

		airportIDMap := make(map[string]string, len(loaded.airports))
		for _, a := range loaded.airports {
			cid := cityIDMap[cityCodeBySeedID[a.CityID]]
			var actual kafka.AirportItem
			if err := tx.QueryRow(ctx, `
				INSERT INTO airports (id, city_id, name, timezone, iata_code, latitude, longitude)
				VALUES ($1,$2,$3,$4,$5,$6,$7)
				ON CONFLICT (iata_code) DO UPDATE
				SET city_id = EXCLUDED.city_id, name = EXCLUDED.name, timezone = EXCLUDED.timezone,
				    latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, updated_at = NOW()
				RETURNING id::text, city_id::text, name, timezone, iata_code, latitude, longitude
			`, a.ID, cid, a.Name, a.Timezone, a.IataCode, a.Latitude, a.Longitude).Scan(
				&actual.ID, &actual.CityID, &actual.Name, &actual.Timezone, &actual.IataCode, &actual.Latitude, &actual.Longitude,
			); err != nil {
				return err
			}
			airportIDMap[a.IataCode] = actual.ID
			outAirports = append(outAirports, actual)
		}

		airlineIDMap := make(map[string]string, len(loaded.airlines))
		for _, al := range loaded.airlines {
			var actual kafka.AirlineItem
			if err := tx.QueryRow(ctx, `
				INSERT INTO airlines (id, name, icao_code, iata_code, country_code, status)
				VALUES ($1,$2,$3,$4,$5,$6)
				ON CONFLICT (iata_code) DO UPDATE
				SET name = EXCLUDED.name, icao_code = EXCLUDED.icao_code, country_code = EXCLUDED.country_code,
				    status = EXCLUDED.status, updated_at = NOW()
				RETURNING id::text, name, icao_code, iata_code, country_code, status
			`, al.ID, al.Name, al.IcaoCode, al.IataCode, al.CountryCode, al.Status).Scan(
				&actual.ID, &actual.Name, &actual.IcaoCode, &actual.IataCode, &actual.CountryCode, &actual.Status,
			); err != nil {
				return err
			}
			airlineIDMap[al.IataCode] = actual.ID
			outAirlines = append(outAirlines, actual)
		}

		modelIDMap := make(map[string]string, len(loaded.models))
		for _, m := range loaded.models {
			var actual kafka.AirplaneModelItem
			if err := tx.QueryRow(ctx, `
				INSERT INTO airplane_models (id, model_name, manufacturer, max_decks, max_capacity)
				VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (model_name) DO UPDATE
				SET manufacturer = EXCLUDED.manufacturer, max_decks = EXCLUDED.max_decks,
				    max_capacity = EXCLUDED.max_capacity, updated_at = NOW()
				RETURNING id::text, model_name, manufacturer, max_decks, max_capacity
			`, m.ID, m.ModelName, m.Manufacturer, m.MaxDecks, m.MaxCapacity).Scan(
				&actual.ID, &actual.ModelName, &actual.Manufacturer, &actual.MaxDecks, &actual.MaxCapacity,
			); err != nil {
				return err
			}
			modelIDMap[m.ModelName] = actual.ID
			outModels = append(outModels, actual)
		}

		layoutIDMap := make(map[string]string, len(loaded.layouts))
		for _, l := range loaded.layouts {
			aid := airlineIDMap[airlineIATABySeedID[l.AirlineID]]
			mid := modelIDMap[modelNameBySeedID[l.AirplaneModelID]]
			var existingID string
			err := tx.QueryRow(ctx,
				`SELECT id::text FROM cabin_layouts WHERE airline_id = $1 AND airplane_model_id = $2 AND name = $3 LIMIT 1`,
				aid, mid, l.Name,
			).Scan(&existingID)
			if err == nil && existingID != "" {
				layoutIDMap[l.Name] = existingID
				continue
			}

			if _, err := tx.Exec(ctx,
				`INSERT INTO cabin_layouts (id, airplane_model_id, airline_id, name, total_seats, layout_version) VALUES ($1,$2,$3,$4,$5,$6)`,
				l.ID, mid, aid, l.Name, l.TotalSeats, l.LayoutVersion,
			); err != nil {
				return err
			}
			for _, z := range l.Zones {
				colsJSON, _ := json.Marshal(z.Columns)
				aislesJSON, _ := json.Marshal(z.AislesAfterColumns)
				if _, err := tx.Exec(ctx,
					`INSERT INTO cabin_zones (id, cabin_layout_id, name, class, deck, row_start, row_end, display_order, columns, aisles_after_columns)
					 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb)`,
					z.ID, l.ID, z.Name, z.Class, z.Deck, z.RowStart, z.RowEnd, z.DisplayOrder, string(colsJSON), string(aislesJSON),
				); err != nil {
					return err
				}
			}
			for _, sd := range l.Seats {
				if _, err := tx.Exec(ctx,
					`INSERT INTO seat_definitions (id, cabin_layout_id, cabin_zone_id, seat_number, column_letter, row_number, column_order, seat_type, is_blocked, is_exit_row, has_extra_legroom)
					 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
					sd.ID, l.ID, sd.CabinZoneID, sd.SeatNumber, sd.ColumnLetter, sd.RowNumber, sd.ColumnOrder, sd.SeatType, sd.IsBlocked, sd.IsExitRow, sd.HasExtraLegroom,
				); err != nil {
					return err
				}
			}
			l.AirlineID = aid
			l.AirplaneModelID = mid
			layoutIDMap[l.Name] = l.ID
			outLayouts = append(outLayouts, l)
		}

		airplaneIDMap := make(map[string]string, len(loaded.airplanes))
		for _, p := range loaded.airplanes {
			aid := airlineIDMap[airlineIATABySeedID[p.AirlineID]]
			mid := modelIDMap[modelNameBySeedID[p.AirplaneModelID]]
			lid := layoutIDMap[layoutNameBySeedID[p.CabinLayoutID]]
			var actual kafka.AirplaneItem
			if err := tx.QueryRow(ctx, `
				INSERT INTO airplanes (id, tail_number, airline_id, airplane_model_id, cabin_layout_id, status)
				VALUES ($1,$2,$3,$4,$5,$6)
				ON CONFLICT (tail_number) DO UPDATE
				SET airline_id = EXCLUDED.airline_id, airplane_model_id = EXCLUDED.airplane_model_id,
				    cabin_layout_id = EXCLUDED.cabin_layout_id, status = EXCLUDED.status, updated_at = NOW()
				RETURNING id::text, tail_number, airline_id::text, airplane_model_id::text, cabin_layout_id::text, status
			`, p.ID, p.TailNumber, aid, mid, lid, p.Status).Scan(
				&actual.ID, &actual.TailNumber, &actual.AirlineID, &actual.AirplaneModelID, &actual.CabinLayoutID, &actual.Status,
			); err != nil {
				return err
			}
			airplaneIDMap[p.TailNumber] = actual.ID
			outAirplanes = append(outAirplanes, actual)
		}

		for _, sc := range loaded.schedules {
			var existingID string
			if err := tx.QueryRow(ctx, `SELECT id::text FROM flight_schedules WHERE flight_number = $1 LIMIT 1`, sc.FlightNumber).Scan(&existingID); err == nil {
				continue
			}
			aid := airlineIDMap[airlineIATABySeedID[sc.AirlineID]]
			pid := airplaneIDMap[tailBySeedID[sc.AirplaneID]]
			remappedLegs := make([]ScheduleLeg, 0, len(sc.Legs))
			for _, leg := range sc.Legs {
				remappedLegs = append(remappedLegs, ScheduleLeg{
					OriginAirportID:      airportIDMap[airportIATABySeedID[leg.OriginAirportID]],
					DestinationAirportID: airportIDMap[airportIATABySeedID[leg.DestinationAirportID]],
					DurationMinutes:      leg.DurationMinutes,
					LayoverAfterMinutes:  leg.LayoverAfterMinutes,
					DistanceKM:           leg.DistanceKM,
				})
			}
			legsJSON, _ := json.Marshal(remappedLegs)
			faresJSON, _ := json.Marshal(sc.DefaultCabinFares)
			addonsJSON, _ := json.Marshal(sc.DefaultSeatAddons)
			if _, err := tx.Exec(ctx, `
				INSERT INTO flight_schedules (
					id, flight_number, return_flight_number, airline_id, airplane_id,
					first_departure_utc, period_hours, has_return, return_after_hours,
					default_currency, default_cabin_fares, default_seat_addons, legs
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb)
			`, sc.ID, sc.FlightNumber, sc.ReturnFlightNumber, aid, pid,
				sc.FirstDepartureUTC, sc.PeriodHours, sc.HasReturn, sc.ReturnAfterHours,
				sc.DefaultCurrency, string(faresJSON), string(addonsJSON), string(legsJSON)); err != nil {
				return err
			}
			schedAdded++
		}
		return nil
	}); err != nil {
		return nil, err
	}

	if err := s.publishAll(ctx, outCities, outAirports, outAirlines, outModels, outLayouts, outAirplanes, nil); err != nil {
		return nil, err
	}

	return map[string]int{
		"cities":            len(outCities),
		"airports":          len(outAirports),
		"airlines":          len(outAirlines),
		"airplaneModels":    len(outModels),
		"cabinLayoutsAdded": len(outLayouts),
		"airplanes":         len(outAirplanes),
		"schedulesAdded":    schedAdded,
	}, nil
}
