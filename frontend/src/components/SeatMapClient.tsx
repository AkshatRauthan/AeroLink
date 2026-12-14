'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Check, Clock, Lock, Plane, RotateCcw, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type {
  CabinClass,
  CabinZone,
  EnrichedSeat,
  FlightRecord,
  FlightSeatsResponse,
} from '@/lib/types';

export function SeatMapClient({
  flightId,
  initialFlight,
  initialSeatData,
  initialError,
}: {
  flightId: string;
  initialFlight: FlightRecord | null;
  initialSeatData: FlightSeatsResponse | null;
  initialError: string;
}) {
  const router = useRouter();
  const { user } = useAuth();

  const [flight] = useState<FlightRecord | null>(initialFlight);
  const [seatData, setSeatData] = useState<FlightSeatsResponse | null>(initialSeatData);
  const [error, setError] = useState(initialError);
  const [holding, setHolding] = useState(false);

  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(null);

  const [availableOnly, setAvailableOnly] = useState(false);
  const [extraLegroomOnly, setExtraLegroomOnly] = useState(false);
  const [exitRowOnly, setExitRowOnly] = useState(false);
  const [seatTypeFilter, setSeatTypeFilter] = useState<'ALL' | 'WINDOW' | 'MIDDLE' | 'AISLE'>('ALL');
  const [cabinFilter, setCabinFilter] = useState<'ALL' | CabinClass>('ALL');

  const seatsByZone = useMemo(() => {
    const map = new Map<string, Map<number, Map<string, EnrichedSeat>>>();
    for (const s of seatData?.seats ?? []) {
      const zoneId = s.cabinZoneId || 'default';
      if (!map.has(zoneId)) map.set(zoneId, new Map());
      const rows = map.get(zoneId)!;
      const rowNo = s.rowNumber ?? 0;
      if (!rows.has(rowNo)) rows.set(rowNo, new Map());
      if (s.columnLetter) rows.get(rowNo)!.set(s.columnLetter, s);
    }
    return map;
  }, [seatData]);

  const selectedSeat = useMemo(
    () => seatData?.seats.find((s) => s.seatDefinitionId === selectedSeatId) ?? null,
    [seatData, selectedSeatId],
  );

  function matchesFilters(seat: EnrichedSeat): boolean {
    if (availableOnly && (seat.status !== 'available' || seat.isBlocked)) return false;
    if (extraLegroomOnly && !seat.hasExtraLegroom) return false;
    if (exitRowOnly && !seat.isExitRow) return false;
    if (seatTypeFilter !== 'ALL' && seat.seatType !== seatTypeFilter) return false;
    if (cabinFilter !== 'ALL' && seat.cabinClass !== cabinFilter) return false;
    return true;
  }

  const matchingCount = useMemo(
    () => (seatData?.seats ?? []).filter(matchesFilters).length,
    [seatData, availableOnly, extraLegroomOnly, exitRowOnly, seatTypeFilter, cabinFilter],
  );

  function computeSeatFare(seat: EnrichedSeat | null) {
    if (!seat || !seatData?.fare) return { base: 0, addons: 0, total: 0, currency: 'INR' };
    const cabin = seat.cabinClass || 'ECONOMY';
    const base = seatData.fare.cabinFares[cabin] ?? seatData.fare.cabinFares.ECONOMY ?? 0;
    const seatAddons = seatData.fare.seatAddons || {};
    let addons = 0;
    if (seat.seatType && seatAddons[seat.seatType]) addons += seatAddons[seat.seatType];
    if (seat.hasExtraLegroom && seatAddons.EXTRA_LEGROOM) addons += seatAddons.EXTRA_LEGROOM;
    if (seat.isExitRow && seatAddons.EXIT_ROW) addons += seatAddons.EXIT_ROW;
    return {
      base,
      addons,
      total: base + addons,
      currency: seatData.fare.currency || 'INR',
    };
  }

  const fareBreakdown = computeSeatFare(selectedSeat);

  function resetFilters() {
    setAvailableOnly(false);
    setExtraLegroomOnly(false);
    setExitRowOnly(false);
    setSeatTypeFilter('ALL');
    setCabinFilter('ALL');
  }

  async function handleBookSeat() {
    if (!selectedSeat) return;
    if (!user) {
      router.push(`/auth?next=${encodeURIComponent(`/flights/${flightId}/seats`)}`);
      return;
    }
    setHolding(true);
    setError('');
    try {
      const booking = await api.bookings.create({
        flightId,
        seatDefinitionId: selectedSeat.seatDefinitionId,
        seatNo: selectedSeat.seatNumber || '1A',
        cabinClass: selectedSeat.cabinClass || 'ECONOMY',
      });
      router.push(`/checkout/${booking.id}?flightId=${flightId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to lock selected seat';
      setError(`${msg} — Seat map refreshed.`);
      setSelectedSeatId(null);
      try {
        const refreshed = await api.flights.seats(flightId);
        setSeatData(refreshed);
      } catch {
        // ignore refresh failure
      }
    } finally {
      setHolding(false);
    }
  }

  if (error && !seatData) {
    return (
      <div className="stack-md">
        <p className="notice notice--error">{error}</p>
        <Link href="/" className="btn btn--sm">
          Back to search
        </Link>
      </div>
    );
  }

  const zones: CabinZone[] = seatData?.zones ?? [];

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">
            Choose your seat {flight ? `— ${flight.flightNumber}` : ''}
          </h1>
          <p className="page-sub">
            {seatData?.layout
              ? `${seatData.layout.name} (${seatData.layout.totalSeats} seats) · ${matchingCount} matching filters`
              : `${matchingCount} matching seats`}
          </p>
        </div>
        <button type="button" className="btn btn--sm" onClick={resetFilters}>
          <RotateCcw size={14} aria-hidden="true" />
          <span>Reset filters</span>
        </button>
      </div>

      <div className="filter-bar" role="region" aria-label="Seat filters">
        <button
          type="button"
          className={availableOnly ? 'chip is-selected' : 'chip'}
          onClick={() => setAvailableOnly((v) => !v)}
        >
          Available only
        </button>
        <button
          type="button"
          className={extraLegroomOnly ? 'chip is-selected' : 'chip'}
          onClick={() => setExtraLegroomOnly((v) => !v)}
        >
          Extra legroom
        </button>
        <button
          type="button"
          className={exitRowOnly ? 'chip is-selected' : 'chip'}
          onClick={() => setExitRowOnly((v) => !v)}
        >
          Exit row
        </button>
        {(['ALL', 'WINDOW', 'AISLE', 'MIDDLE'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={seatTypeFilter === t ? 'chip is-selected' : 'chip'}
            onClick={() => setSeatTypeFilter(t)}
          >
            {t === 'ALL' ? 'All positions' : t.toLowerCase()}
          </button>
        ))}
        {(['ALL', 'FIRST', 'BUSINESS', 'PREMIUM_ECONOMY', 'ECONOMY'] as const).map((c) => (
          <button
            key={c}
            type="button"
            className={cabinFilter === c ? 'chip is-selected' : 'chip'}
            onClick={() => setCabinFilter(c)}
          >
            {c === 'ALL' ? 'All cabins' : c.replace('_', ' ')}
          </button>
        ))}
      </div>

      <div className="seat-legend">
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--avail" /> Available
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--selected" />
          <Check size={13} aria-hidden="true" /> Selected
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--held" />
          <Clock size={13} aria-hidden="true" /> Held
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--booked" />
          <Lock size={13} aria-hidden="true" /> Booked / Blocked
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--extra" /> Extra legroom
        </span>
      </div>

      {error && (
        <p className="notice notice--error">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      <div className="seat-workspace">
        <div className="aircraft-fuselage">
          <div className="cockpit-nose" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
            <Plane size={16} aria-hidden="true" />
            <span>Front of aircraft · Cockpit</span>
          </div>

          {zones.map((zone) => {
            const rowMap = seatsByZone.get(zone.id);
            const aisleSet = new Set(zone.aislesAfterColumns || []);
            const rows: number[] = [];
            for (let r = zone.rowStart; r <= zone.rowEnd; r++) rows.push(r);

            return (
              <section key={zone.id} className="zone-block">
                <div className="zone-header">
                  <span>
                    {zone.name} ({zone.class.replace('_', ' ')})
                  </span>
                  <span>
                    {zone.deck} deck · Rows {zone.rowStart}–{zone.rowEnd}
                  </span>
                </div>

                <div className="seat-rows">
                  <div className="seat-row" aria-hidden="true">
                    <span className="row-label" />
                    {zone.columns.map((col) => (
                      <span key={col} style={{ display: 'contents' }}>
                        <span className="row-label" style={{ width: 48, textAlign: 'center' }}>
                          {col}
                        </span>
                        {aisleSet.has(col) && <span className="aisle-gap" />}
                      </span>
                    ))}
                  </div>

                  {rows.map((rowNo) => {
                    const cols = rowMap?.get(rowNo);
                    const rowSeats = Array.from(cols?.values() ?? []);
                    const hasExitInRow = rowSeats.some((s) => s.isExitRow);

                    return (
                      <div key={rowNo} className="seat-row">
                        <span className="row-label">{rowNo}</span>
                        {zone.columns.map((col) => {
                          const seat = cols?.get(col);
                          if (!seat) {
                            return (
                              <span key={col} style={{ display: 'contents' }}>
                                <span className="seat-spacer" />
                                {aisleSet.has(col) && <span className="aisle-gap" />}
                              </span>
                            );
                          }

                          const unavailable = seat.status !== 'available' || seat.isBlocked;
                          const isSelected = seat.seatDefinitionId === selectedSeatId;
                          const isDimmed = !matchesFilters(seat);
                          const seatFare = computeSeatFare(seat);
                          const classes = [
                            'seat-btn',
                            seat.hasExtraLegroom ? 'is-extra' : '',
                            seat.isExitRow ? 'is-exit' : '',
                            isSelected ? 'is-selected' : '',
                            seat.status === 'held' ? 'is-held' : '',
                            seat.status === 'booked' ? 'is-booked' : '',
                            seat.isBlocked ? 'is-blocked' : '',
                            isDimmed ? 'is-dimmed' : '',
                          ]
                            .filter(Boolean)
                            .join(' ');

                          return (
                            <span key={col} style={{ display: 'contents' }}>
                              <button
                                type="button"
                                className={classes}
                                disabled={unavailable}
                                aria-pressed={isSelected}
                                title={`${seat.seatNumber} · ${seat.cabinClass} · ${seat.seatType} · ${seatFare.currency} ${seatFare.total}${seat.hasExtraLegroom ? ' · Extra legroom' : ''}${seat.isExitRow ? ' · Exit row' : ''} · ${seat.isBlocked ? 'blocked' : seat.status}`}
                                onClick={() => setSelectedSeatId(seat.seatDefinitionId)}
                              >
                                <span>{seat.seatNumber}</span>
                                {isSelected && <Check size={10} aria-hidden="true" />}
                                {!isSelected && seat.status === 'held' && (
                                  <Clock size={10} aria-hidden="true" />
                                )}
                                {!isSelected && (seat.status === 'booked' || seat.isBlocked) && (
                                  <Lock size={10} aria-hidden="true" />
                                )}
                                {!isSelected && !unavailable && seat.isExitRow && <span>EX</span>}
                              </button>
                              {aisleSet.has(col) && <span className="aisle-gap" />}
                            </span>
                          );
                        })}
                        {hasExitInRow && <span className="exit-tag">Exit</span>}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        <motion.aside
          className="plate sticky-summary stack-md"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          <h2>Seat selection</h2>
          {!selectedSeat ? (
            <p style={{ color: 'var(--ink-on-dark-muted)' }}>
              Tap any available seat on the aircraft map to preview legroom tags, exit status, and
              exact fare.
            </p>
          ) : (
            <div className="stack-sm">
              <div className="row-between">
                <span>Seat</span>
                <span className="figure">{selectedSeat.seatNumber}</span>
              </div>
              <div className="row-between">
                <span>Cabin</span>
                <span>{selectedSeat.cabinClass?.replace('_', ' ')}</span>
              </div>
              <div className="row-between">
                <span>Position</span>
                <span>{selectedSeat.seatType}</span>
              </div>
              <div className="row-between">
                <span>Features</span>
                <span>
                  {[
                    selectedSeat.hasExtraLegroom ? 'Extra legroom' : null,
                    selectedSeat.isExitRow ? 'Exit row' : null,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'Standard'}
                </span>
              </div>
              <hr style={{ borderColor: 'rgba(255,255,255,0.14)' }} />
              <div className="row-between">
                <span>Base cabin fare</span>
                <span className="tabular">
                  {fareBreakdown.currency} {fareBreakdown.base.toLocaleString()}
                </span>
              </div>
              <div className="row-between">
                <span>Seat add-ons</span>
                <span className="tabular">
                  {fareBreakdown.currency} {fareBreakdown.addons.toLocaleString()}
                </span>
              </div>
              <div className="row-between">
                <strong>Estimated total</strong>
                <span className="figure">
                  {fareBreakdown.currency} {fareBreakdown.total.toLocaleString()}
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn btn--yellow"
            disabled={!selectedSeat || holding}
            onClick={handleBookSeat}
          >
            {holding
              ? 'Locking seat...'
              : user
                ? 'Proceed to checkout'
                : 'Sign in to hold seat'}
          </button>
        </motion.aside>
      </div>
    </div>
  );
}
