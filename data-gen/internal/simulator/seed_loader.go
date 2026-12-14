package simulator

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"aerolink/data-gen/internal/kafka"
)

type jsonCity struct {
	Name        string `json:"name"`
	Timezone    string `json:"timezone"`
	CityCode    string `json:"cityCode"`
	CountryCode string `json:"countryCode"`
}

type jsonAirport struct {
	CityCode  string  `json:"cityCode"`
	Name      string  `json:"name"`
	Timezone  string  `json:"timezone"`
	IataCode  string  `json:"iataCode"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

type jsonAirline struct {
	Name        string  `json:"name"`
	IcaoCode    *string `json:"icaoCode"`
	IataCode    string  `json:"iataCode"`
	CountryCode string  `json:"countryCode"`
	Status      string  `json:"status"`
}

type jsonAirplaneModel struct {
	ModelName    string `json:"modelName"`
	Manufacturer string `json:"manufacturer"`
	MaxDecks     int    `json:"maxDecks"`
	MaxCapacity  int    `json:"maxCapacity"`
}

type jsonCabinZone struct {
	Name               string   `json:"name"`
	Class              string   `json:"class"`
	Deck               string   `json:"deck"`
	RowStart           int      `json:"rowStart"`
	RowEnd             int      `json:"rowEnd"`
	DisplayOrder       int      `json:"displayOrder"`
	Columns            []string `json:"columns"`
	AislesAfterColumns []string `json:"aislesAfterColumns"`
}

type jsonCabinLayout struct {
	AirlineIata      string          `json:"airlineIata"`
	ModelName        string          `json:"modelName"`
	Name             string          `json:"name"`
	LayoutVersion    int             `json:"layoutVersion"`
	ExitRows         []int           `json:"exitRows"`
	ExtraLegroomRows []int           `json:"extraLegroomRows"`
	BlockedSeats     []string        `json:"blockedSeats"`
	Zones            []jsonCabinZone `json:"zones"`
}

type jsonAirplane struct {
	TailNumber      string `json:"tailNumber"`
	AirlineIata     string `json:"airlineIata"`
	ModelName       string `json:"modelName"`
	CabinLayoutName string `json:"cabinLayoutName"`
	Status          string `json:"status"`
}

type jsonScheduleLeg struct {
	OriginIata          string `json:"originIata"`
	DestinationIata     string `json:"destinationIata"`
	DurationMinutes     int    `json:"durationMinutes"`
	LayoverAfterMinutes int    `json:"layoverAfterMinutes"`
	DistanceKM          int    `json:"distanceKm"`
}

type jsonFlightSchedule struct {
	FlightNumber       string            `json:"flightNumber"`
	ReturnFlightNumber string            `json:"returnFlightNumber"`
	AirlineIata        string            `json:"airlineIata"`
	AirplaneTailNumber string            `json:"airplaneTailNumber"`
	FirstDepartureUTC  time.Time         `json:"firstDepartureUtc"`
	PeriodHours        int               `json:"periodHours"`
	HasReturn          bool              `json:"hasReturn"`
	ReturnAfterHours   int               `json:"returnAfterHours"`
	DefaultCurrency    string            `json:"defaultCurrency"`
	DefaultCabinFares  map[string]string `json:"defaultCabinFares"`
	DefaultSeatAddons  map[string]string `json:"defaultSeatAddons"`
	Legs               []jsonScheduleLeg `json:"legs"`
}

type loadedSeedData struct {
	cities    []kafka.CityItem
	airports  []kafka.AirportItem
	airlines  []kafka.AirlineItem
	models    []kafka.AirplaneModelItem
	layouts   []kafka.CabinLayoutPayload
	airplanes []kafka.AirplaneItem
	schedules []FlightSchedule
}

func readJSONFile[T any](path string) ([]T, bool, error) {
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	var out []T
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, false, fmt.Errorf("parse %s: %w", path, err)
	}
	return out, true, nil
}

func loadSeedFromDir(dir string, rng *RNG) (*loadedSeedData, bool, error) {
	if dir == "" {
		return nil, false, nil
	}
	jCities, ok, err := readJSONFile[jsonCity](filepath.Join(dir, "cities.json"))
	if err != nil || !ok || len(jCities) == 0 {
		return nil, false, err
	}

	cityByCode := make(map[string]string, len(jCities))
	cities := make([]kafka.CityItem, 0, len(jCities))
	for _, c := range jCities {
		id := rng.DeterministicUUID()
		cityByCode[c.CityCode] = id
		cities = append(cities, kafka.CityItem{
			ID: id, Name: c.Name, Timezone: c.Timezone, CityCode: c.CityCode, CountryCode: c.CountryCode,
		})
	}

	jAirports, _, err := readJSONFile[jsonAirport](filepath.Join(dir, "airports.json"))
	if err != nil {
		return nil, false, err
	}
	airportByIATA := make(map[string]string, len(jAirports))
	airports := make([]kafka.AirportItem, 0, len(jAirports))
	for _, a := range jAirports {
		cityID, exists := cityByCode[a.CityCode]
		if !exists {
			return nil, false, fmt.Errorf("airport %s references unknown cityCode %q", a.IataCode, a.CityCode)
		}
		id := rng.DeterministicUUID()
		airportByIATA[a.IataCode] = id
		airports = append(airports, kafka.AirportItem{
			ID: id, CityID: cityID, Name: a.Name, Timezone: a.Timezone, IataCode: a.IataCode, Latitude: a.Latitude, Longitude: a.Longitude,
		})
	}

	jAirlines, _, err := readJSONFile[jsonAirline](filepath.Join(dir, "airlines.json"))
	if err != nil {
		return nil, false, err
	}
	airlineByIATA := make(map[string]kafka.AirlineItem, len(jAirlines))
	airlines := make([]kafka.AirlineItem, 0, len(jAirlines))
	for _, al := range jAirlines {
		status := al.Status
		if status == "" {
			status = "ACTIVE"
		}
		item := kafka.AirlineItem{
			ID: rng.DeterministicUUID(), Name: al.Name, IcaoCode: al.IcaoCode, IataCode: al.IataCode, CountryCode: al.CountryCode, Status: status,
		}
		airlineByIATA[al.IataCode] = item
		airlines = append(airlines, item)
	}

	jModels, _, err := readJSONFile[jsonAirplaneModel](filepath.Join(dir, "airplane_models.json"))
	if err != nil {
		return nil, false, err
	}
	modelByName := make(map[string]string, len(jModels))
	models := make([]kafka.AirplaneModelItem, 0, len(jModels))
	for _, m := range jModels {
		id := rng.DeterministicUUID()
		modelByName[m.ModelName] = id
		models = append(models, kafka.AirplaneModelItem{
			ID: id, ModelName: m.ModelName, Manufacturer: m.Manufacturer, MaxDecks: m.MaxDecks, MaxCapacity: m.MaxCapacity,
		})
	}

	jLayouts, _, err := readJSONFile[jsonCabinLayout](filepath.Join(dir, "cabin_layouts.json"))
	if err != nil {
		return nil, false, err
	}
	layoutByName := make(map[string]string, len(jLayouts))
	layouts := make([]kafka.CabinLayoutPayload, 0, len(jLayouts))
	for _, l := range jLayouts {
		airline, ok := airlineByIATA[l.AirlineIata]
		if !ok {
			return nil, false, fmt.Errorf("cabin_layout %q references unknown airlineIata %q", l.Name, l.AirlineIata)
		}
		modelID, ok := modelByName[l.ModelName]
		if !ok {
			return nil, false, fmt.Errorf("cabin_layout %q references unknown modelName %q", l.Name, l.ModelName)
		}
		layoutID := rng.DeterministicUUID()
		layoutByName[l.Name] = layoutID

		exitSet := toIntSet(l.ExitRows)
		extraSet := toIntSet(l.ExtraLegroomRows)
		blockedSet := toStringSet(l.BlockedSeats)

		zones := make([]kafka.CabinZoneItem, 0, len(l.Zones))
		var seats []kafka.SeatDefinitionItem
		for _, z := range l.Zones {
			zoneID := rng.DeterministicUUID()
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
					} else if contains(z.AislesAfterColumns, col) || (colIdx > 0 && contains(z.AislesAfterColumns, z.Columns[colIdx-1])) {
						seatType = "AISLE"
					}
					seats = append(seats, kafka.SeatDefinitionItem{
						ID: rng.DeterministicUUID(), CabinLayoutID: layoutID, CabinZoneID: zoneID,
						SeatNumber: seatNum, ColumnLetter: col, RowNumber: row, ColumnOrder: colIdx + 1,
						SeatType: seatType, IsBlocked: blockedSet[seatNum],
						IsExitRow: exitSet[row], HasExtraLegroom: extraSet[row] || z.Class != "ECONOMY",
					})
				}
			}
		}

		ver := l.LayoutVersion
		if ver <= 0 {
			ver = 1
		}
		layouts = append(layouts, kafka.CabinLayoutPayload{
			ID: layoutID, AirplaneModelID: modelID, AirlineID: airline.ID, Name: l.Name,
			TotalSeats: len(seats), LayoutVersion: ver, Zones: zones, Seats: seats,
		})
	}

	jAirplanes, _, err := readJSONFile[jsonAirplane](filepath.Join(dir, "airplanes.json"))
	if err != nil {
		return nil, false, err
	}
	planeByTail := make(map[string]kafka.AirplaneItem, len(jAirplanes))
	airplanes := make([]kafka.AirplaneItem, 0, len(jAirplanes))
	for _, p := range jAirplanes {
		airline, ok := airlineByIATA[p.AirlineIata]
		if !ok {
			return nil, false, fmt.Errorf("airplane %s references unknown airlineIata %q", p.TailNumber, p.AirlineIata)
		}
		modelID, ok := modelByName[p.ModelName]
		if !ok {
			return nil, false, fmt.Errorf("airplane %s references unknown modelName %q", p.TailNumber, p.ModelName)
		}
		layoutID, ok := layoutByName[p.CabinLayoutName]
		if !ok {
			return nil, false, fmt.Errorf("airplane %s references unknown cabinLayoutName %q", p.TailNumber, p.CabinLayoutName)
		}
		status := p.Status
		if status == "" {
			status = "ACTIVE"
		}
		item := kafka.AirplaneItem{
			ID: rng.DeterministicUUID(), TailNumber: p.TailNumber, AirlineID: airline.ID,
			AirplaneModelID: modelID, CabinLayoutID: layoutID, Status: status,
		}
		planeByTail[p.TailNumber] = item
		airplanes = append(airplanes, item)
	}

	jSchedules, _, err := readJSONFile[jsonFlightSchedule](filepath.Join(dir, "flight_schedules.json"))
	if err != nil {
		return nil, false, err
	}
	schedules := make([]FlightSchedule, 0, len(jSchedules))
	for _, sc := range jSchedules {
		airline, ok := airlineByIATA[sc.AirlineIata]
		if !ok {
			return nil, false, fmt.Errorf("schedule %s references unknown airlineIata %q", sc.FlightNumber, sc.AirlineIata)
		}
		plane, ok := planeByTail[sc.AirplaneTailNumber]
		if !ok {
			return nil, false, fmt.Errorf("schedule %s references unknown airplaneTailNumber %q", sc.FlightNumber, sc.AirplaneTailNumber)
		}
		legs := make([]ScheduleLeg, 0, len(sc.Legs))
		for _, jl := range sc.Legs {
			origID, ok := airportByIATA[jl.OriginIata]
			if !ok {
				return nil, false, fmt.Errorf("schedule %s leg references unknown originIata %q", sc.FlightNumber, jl.OriginIata)
			}
			destID, ok := airportByIATA[jl.DestinationIata]
			if !ok {
				return nil, false, fmt.Errorf("schedule %s leg references unknown destinationIata %q", sc.FlightNumber, jl.DestinationIata)
			}
			legs = append(legs, ScheduleLeg{
				OriginAirportID: origID, DestinationAirportID: destID,
				DurationMinutes: jl.DurationMinutes, LayoverAfterMinutes: jl.LayoverAfterMinutes, DistanceKM: jl.DistanceKM,
			})
		}
		currency := sc.DefaultCurrency
		if currency == "" {
			currency = "INR"
		}
		schedules = append(schedules, FlightSchedule{
			ID: rng.DeterministicUUID(), FlightNumber: sc.FlightNumber, ReturnFlightNumber: sc.ReturnFlightNumber,
			AirlineID: airline.ID, AirlineIATA: airline.IataCode, AirplaneID: plane.ID,
			FirstDepartureUTC: sc.FirstDepartureUTC, PeriodHours: sc.PeriodHours,
			HasReturn: sc.HasReturn, ReturnAfterHours: sc.ReturnAfterHours,
			DefaultCurrency: currency, DefaultCabinFares: sc.DefaultCabinFares, DefaultSeatAddons: sc.DefaultSeatAddons,
			Legs: legs,
		})
	}

	return &loadedSeedData{
		cities: cities, airports: airports, airlines: airlines, models: models,
		layouts: layouts, airplanes: airplanes, schedules: schedules,
	}, true, nil
}

func toIntSet(items []int) map[int]bool {
	m := make(map[int]bool, len(items))
	for _, v := range items {
		m[v] = true
	}
	return m
}

func toStringSet(items []string) map[string]bool {
	m := make(map[string]bool, len(items))
	for _, v := range items {
		m[v] = true
	}
	return m
}
