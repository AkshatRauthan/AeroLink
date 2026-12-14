package simulator

import (
	"math"
	"strconv"
	"time"
)

// AirlineBaseMultiplier gives each airline its own pricing profile so fares vary across carriers.
func AirlineBaseMultiplier(iata string) float64 {
	switch iata {
	case "6E", "QP", "SG":
		return 0.88
	case "AI", "UK":
		return 1.05
	case "EK", "SQ", "LH":
		return 1.28
	default:
		return 1.0
	}
}

// FlexiTier returns a discrete tier (0..4) as departure approaches.
func FlexiTier(now, departure time.Time) int {
	hours := departure.Sub(now).Hours()
	switch {
	case hours <= 6:
		return 4
	case hours <= 24:
		return 3
	case hours <= 72:
		return 2
	case hours <= 168:
		return 1
	default:
		return 0
	}
}

// FlexiTimeMultiplier increases fares as departure approaches (classic airline flexi-fare curve).
func FlexiTimeMultiplier(now, departure time.Time) float64 {
	switch FlexiTier(now, departure) {
	case 4:
		return 1.75
	case 3:
		return 1.50
	case 2:
		return 1.30
	case 1:
		return 1.15
	default:
		return 1.00
	}
}

// LoadFactorMultiplier increases fares as seats fill up (demand-based flexi pricing).
func LoadFactorMultiplier(booked, total int) float64 {
	if total <= 0 {
		return 1.0
	}
	ratio := float64(booked) / float64(total)
	switch {
	case ratio >= 0.90:
		return 1.40
	case ratio >= 0.75:
		return 1.25
	case ratio >= 0.50:
		return 1.14
	case ratio >= 0.25:
		return 1.06
	default:
		return 1.00
	}
}

// ComputeFlexiFares computes deterministic flexi-pricing fares from a flight's base fares
// using both time-to-departure tier and seat load-factor tier.
func ComputeFlexiFares(
	baseCabinFares map[string]string,
	baseSeatAddons map[string]string,
	bookedSeats, totalSeats int,
	now, departure time.Time,
	surge bool,
) (map[string]string, map[string]string) {
	mult := FlexiTimeMultiplier(now, departure) * LoadFactorMultiplier(bookedSeats, totalSeats)
	if surge {
		mult *= 1.18
	}

	nextCabins := make(map[string]string, len(baseCabinFares))
	for k, v := range baseCabinFares {
		parsed, err := strconv.ParseFloat(v, 64)
		if err != nil || parsed <= 0 {
			parsed = 5000
		}
		updated := math.Max(1500, math.Round(parsed*mult/10)*10)
		nextCabins[k] = FormatINR(updated)
	}

	addonMult := 1.0 + (LoadFactorMultiplier(bookedSeats, totalSeats)-1.0)*0.5
	nextAddons := make(map[string]string, len(baseSeatAddons))
	for k, v := range baseSeatAddons {
		parsed, err := strconv.ParseFloat(v, 64)
		if err != nil {
			nextAddons[k] = v
			continue
		}
		if parsed == 0 {
			nextAddons[k] = "0.00"
			continue
		}
		updated := math.Max(100, math.Round(parsed*addonMult/10)*10)
		nextAddons[k] = FormatINR(updated)
	}
	return nextCabins, nextAddons
}

func ComputeInitialPricing(
	rng *RNG,
	distanceKM int,
	airlineIATA string,
	now, departure time.Time,
) (cabinFares map[string]string, seatAddons map[string]string) {
	base := float64(2200+distanceKM*3) * AirlineBaseMultiplier(airlineIATA) * FlexiTimeMultiplier(now, departure)
	jitter := 0.92 + rng.Float64()*0.18
	econ := math.Round(base*jitter/10) * 10

	cabinFares = map[string]string{
		"ECONOMY":         FormatINR(econ),
		"PREMIUM_ECONOMY": FormatINR(math.Round(econ*1.55/10) * 10),
		"BUSINESS":        FormatINR(math.Round(econ*3.10/10) * 10),
		"FIRST":           FormatINR(math.Round(econ*5.20/10) * 10),
	}

	seatAddons = map[string]string{
		"WINDOW":        FormatINR(math.Round((250+rng.Float64()*200)/10) * 10),
		"AISLE":         FormatINR(math.Round((200+rng.Float64()*150)/10) * 10),
		"MIDDLE":        "0.00",
		"EXIT_ROW":      FormatINR(math.Round((650+rng.Float64()*350)/10) * 10),
		"EXTRA_LEGROOM": FormatINR(math.Round((450+rng.Float64()*300)/10) * 10),
	}

	return cabinFares, seatAddons
}

// ComputeFlexiFareTick adjusts existing per-flight cabin fares & seat addons dynamically.
func ComputeFlexiFareTick(
	rng *RNG,
	currentCabinFares map[string]string,
	currentSeatAddons map[string]string,
	now, departure time.Time,
	surge bool,
) (map[string]string, map[string]string) {
	timeMult := FlexiTimeMultiplier(now, departure)
	// Bias slightly upward as departure approaches; surge forces a +12%..+25% jump.
	delta := 0.97 + rng.Float64()*0.08
	if timeMult >= 1.30 {
		delta += 0.03
	}
	if surge {
		delta = 1.12 + rng.Float64()*0.13
	}

	nextCabins := make(map[string]string, len(currentCabinFares))
	for k, v := range currentCabinFares {
		parsed, err := strconv.ParseFloat(v, 64)
		if err != nil || parsed <= 0 {
			parsed = 5000
		}
		updated := math.Max(1500, math.Round(parsed*delta/10)*10)
		nextCabins[k] = FormatINR(updated)
	}

	nextAddons := make(map[string]string, len(currentSeatAddons))
	for k, v := range currentSeatAddons {
		parsed, err := strconv.ParseFloat(v, 64)
		if err != nil {
			nextAddons[k] = v
			continue
		}
		if parsed == 0 {
			nextAddons[k] = "0.00"
			continue
		}
		addonDelta := 0.98 + rng.Float64()*0.06
		if surge {
			addonDelta = 1.10
		}
		nextAddons[k] = FormatINR(math.Round(parsed*addonDelta/10) * 10)
	}

	return nextCabins, nextAddons
}
