package simulator

import (
	"testing"
	"time"
)

func TestDeterministicRNGAndPricing(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	dep := now.Add(48 * time.Hour)

	r1 := NewRNG(42)
	r2 := NewRNG(42)

	if u1, u2 := r1.DeterministicUUID(), r2.DeterministicUUID(); u1 != u2 {
		t.Fatalf("expected identical UUIDs for same seed, got %s vs %s", u1, u2)
	}

	c1, a1 := ComputeInitialPricing(r1, 1150, "AI", now, dep)
	c2, a2 := ComputeInitialPricing(r2, 1150, "AI", now, dep)
	for k, v := range c1 {
		if c2[k] != v {
			t.Fatalf("cabin fare mismatch for %s: %s vs %s", k, v, c2[k])
		}
	}
	for k, v := range a1 {
		if a2[k] != v {
			t.Fatalf("seat addon mismatch for %s: %s vs %s", k, v, a2[k])
		}
	}
}

func TestFlexiTimeMultiplierIncreasesNearDeparture(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	far := FlexiTimeMultiplier(now, now.Add(10*24*time.Hour))
	mid := FlexiTimeMultiplier(now, now.Add(48*time.Hour))
	near := FlexiTimeMultiplier(now, now.Add(4*time.Hour))

	if !(far < mid && mid < near) {
		t.Fatalf("expected flexi multiplier to increase near departure: far=%v mid=%v near=%v", far, mid, near)
	}
}

func TestNextValidStatusTransitions(t *testing.T) {
	rng := NewRNG(99)
	if got := NextValidStatus(rng, "cancelled", true); got != "cancelled" {
		t.Fatalf("cancelled flight should stay cancelled, got %s", got)
	}
	if got := NextValidStatus(rng, "arrived", true); got != "arrived" {
		t.Fatalf("arrived flight should stay arrived, got %s", got)
	}
	if got := NextValidStatus(rng, "departed", false); got != "arrived" {
		t.Fatalf("departed flight should transition to arrived, got %s", got)
	}
}

func TestExpandScheduleCycleMultiLegWithReturn(t *testing.T) {
	start := time.Date(2026, 12, 10, 6, 0, 0, 0, time.UTC)
	sched := FlightSchedule{
		FlightNumber:       "AI-303",
		ReturnFlightNumber: "AI-304",
		FirstDepartureUTC:  start,
		PeriodHours:        72,
		HasReturn:          true,
		ReturnAfterHours:   10,
		Legs: []ScheduleLeg{
			{OriginAirportID: "DEL", DestinationAirportID: "BOM", DurationMinutes: 120, LayoverAfterMinutes: 360, DistanceKM: 1150},
			{OriginAirportID: "BOM", DestinationAirportID: "SIN", DurationMinutes: 330, LayoverAfterMinutes: 600, DistanceKM: 3900},
			{OriginAirportID: "SIN", DestinationAirportID: "JFK", DurationMinutes: 1080, LayoverAfterMinutes: 0, DistanceKM: 15300},
		},
	}

	legs := ExpandScheduleCycle(sched, 0)
	if len(legs) != 6 {
		t.Fatalf("expected 6 legs (3 outbound + 3 return), got %d", len(legs))
	}

	// Outbound: DEL->BOM, BOM->SIN, SIN->JFK
	if legs[0].OriginID != "DEL" || legs[0].DestID != "BOM" || legs[0].IsReturn {
		t.Fatalf("unexpected leg 0: %+v", legs[0])
	}
	if legs[2].OriginID != "SIN" || legs[2].DestID != "JFK" || legs[2].IsReturn {
		t.Fatalf("unexpected leg 2: %+v", legs[2])
	}

	// Return starts 10h after leg 2 arrival: JFK->SIN, SIN->BOM, BOM->DEL
	expectedReturnStart := legs[2].ArrivalUTC.Add(10 * time.Hour)
	if !legs[3].DepartureUTC.Equal(expectedReturnStart) || legs[3].OriginID != "JFK" || legs[3].DestID != "SIN" || !legs[3].IsReturn || legs[3].FlightNumber != "AI-304" {
		t.Fatalf("unexpected return leg 3: %+v (expected dep %v)", legs[3], expectedReturnStart)
	}
	if legs[5].OriginID != "BOM" || legs[5].DestID != "DEL" || !legs[5].IsReturn {
		t.Fatalf("unexpected final return leg 5: %+v", legs[5])
	}

	// Next cycle starts 72h later
	cycle1 := ExpandScheduleCycle(sched, 1)
	if !cycle1[0].DepartureUTC.Equal(start.Add(72 * time.Hour)) {
		t.Fatalf("expected cycle 1 start at +72h, got %v", cycle1[0].DepartureUTC)
	}
}
