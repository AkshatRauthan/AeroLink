'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  Clock,
  Coffee,
  DoorOpen,
  Lock,
  Minus,
  Plane,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { BookingJourneyBar } from '@/components/BookingJourneyBar';
import type {
  CabinClass,
  CabinZone,
  EnrichedSeat,
  FlightFare,
  FlightRecord,
  FlightSeatsResponse,
} from '@/lib/types';

function formatMoney(amount: number, currency = 'INR'): string {
  return `${currency} ${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function titleCaseLabel(raw: string): string {
  return raw
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function SeatMapClient({
  flightId,
  initialFlight,
  initialSeatData,
  initialPassengers = 1,
  initialError,
}: {
  flightId: string;
  initialFlight: FlightRecord | null;
  initialSeatData: FlightSeatsResponse | null;
  initialPassengers?: number;
  initialError: string;
}) {
  const router = useRouter();
  const { user } = useAuth();

  const [flight] = useState<FlightRecord | null>(initialFlight);
  const [seatData, setSeatData] = useState<FlightSeatsResponse | null>(initialSeatData);
  const [error, setError] = useState(initialError);
  const [holding, setHolding] = useState(false);

  const [targetTickets, setTargetTickets] = useState(
    Math.min(6, Math.max(1, initialPassengers)),
  );
  const [activePassengerIdx, setActivePassengerIdx] = useState(0);
  // Array of seatDefinitionId (or null for unassigned slot) per passenger
  const [assignedSeatIds, setAssignedSeatIds] = useState<(string | null)[]>(() =>
    Array.from({ length: Math.min(6, Math.max(1, initialPassengers)) }, () => null),
  );

  const [verifyingLive, setVerifyingLive] = useState(false);
  const [liveVerifiedAt, setLiveVerifiedAt] = useState<string | null>(null);
  const [liveNotice, setLiveNotice] = useState('');
  const [showFilters, setShowFilters] = useState(false);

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

  const selectedSeatIds = useMemo(
    () => assignedSeatIds.filter((id): id is string => Boolean(id)),
    [assignedSeatIds],
  );

  const selectedSeats = useMemo(
    () =>
      selectedSeatIds
        .map((id) => seatData?.seats.find((s) => s.seatDefinitionId === id))
        .filter((s): s is EnrichedSeat => Boolean(s)),
    [seatData, selectedSeatIds],
  );

  const activeSeat = useMemo(() => {
    const id = assignedSeatIds[activePassengerIdx] ?? selectedSeatIds[0] ?? null;
    if (!id) return null;
    return seatData?.seats.find((s) => s.seatDefinitionId === id) ?? null;
  }, [assignedSeatIds, activePassengerIdx, selectedSeatIds, seatData]);

  const wingMeta = useMemo(() => {
    const allRows = (seatData?.seats ?? [])
      .map((s) => s.rowNumber ?? 0)
      .filter((r) => r > 0);
    const minRow = allRows.length ? Math.min(...allRows) : 1;
    const maxRow = allRows.length ? Math.max(...allRows) : 20;
    const exitRows = new Set(
      (seatData?.seats ?? [])
        .filter((s) => s.isExitRow && (s.rowNumber ?? 0) > 0)
        .map((s) => s.rowNumber!),
    );
    const sortedExit = Array.from(exitRows).sort((a, b) => a - b);
    const midStart = Math.max(minRow + 2, Math.floor(minRow + (maxRow - minRow) * 0.4));
    const wingStart = sortedExit.length > 0 ? sortedExit[0] : midStart;
    const wingEnd =
      sortedExit.length > 1
        ? sortedExit[sortedExit.length - 1]
        : Math.min(maxRow - 1, wingStart + 4);
    return { minRow, maxRow, exitRows, wingStart, wingEnd };
  }, [seatData]);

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

  function computeSeatFare(seat: EnrichedSeat, fareOverride?: FlightFare | null) {
    const fare = fareOverride ?? seatData?.fare;
    if (!fare) return { base: 0, addons: 0, total: 0, currency: 'INR' };
    const cabin = seat.cabinClass || 'ECONOMY';
    const base = Number(fare.cabinFares[cabin] ?? fare.cabinFares.ECONOMY ?? 0) || 0;
    const seatAddons = fare.seatAddons || {};
    let addons = 0;
    if (seat.seatType && seatAddons[seat.seatType] != null) {
      addons += Number(seatAddons[seat.seatType]) || 0;
    }
    if (seat.isExitRow && seatAddons.EXIT_ROW != null) {
      addons += Number(seatAddons.EXIT_ROW) || 0;
    } else if (seat.hasExtraLegroom && seatAddons.EXTRA_LEGROOM != null) {
      addons += Number(seatAddons.EXTRA_LEGROOM) || 0;
    }
    return {
      base,
      addons,
      total: Number((base + addons).toFixed(2)),
      currency: fare.currency || 'INR',
    };
  }

  const summary = useMemo(() => {
    const currency = seatData?.fare?.currency || 'INR';
    let baseSum = 0;
    let addonsSum = 0;
    const items = selectedSeats.map((seat) => {
      const f = computeSeatFare(seat);
      baseSum += f.base;
      addonsSum += f.addons;
      return { seat, ...f };
    });
    return {
      items,
      baseSum: Number(baseSum.toFixed(2)),
      addonsSum: Number(addonsSum.toFixed(2)),
      total: Number((baseSum + addonsSum).toFixed(2)),
      currency,
    };
  }, [selectedSeats, seatData]);

  function handleTicketCountChange(nextCount: number) {
    const clamped = Math.min(6, Math.max(1, nextCount));
    setTargetTickets(clamped);
    setAssignedSeatIds((prev) => {
      const next = prev.slice(0, clamped);
      while (next.length < clamped) next.push(null);
      return next;
    });
    setActivePassengerIdx((idx) => Math.min(idx, clamped - 1));
  }

  function toggleSeat(seat: EnrichedSeat) {
    if (seat.status !== 'available' || seat.isBlocked) return;
    setError('');
    setLiveNotice('');
    setLiveVerifiedAt(null);

    const id = seat.seatDefinitionId;
    setAssignedSeatIds((prev) => {
      const existingIdx = prev.indexOf(id);
      if (existingIdx !== -1) {
        const next = [...prev];
        next[existingIdx] = null;
        setActivePassengerIdx(existingIdx);
        return next;
      }

      const next = [...prev];
      next[activePassengerIdx] = id;

      // Advance focus to next empty passenger slot if one exists
      const nextEmpty = next.findIndex((slot, i) => i > activePassengerIdx && slot === null);
      if (nextEmpty !== -1) {
        setActivePassengerIdx(nextEmpty);
      } else {
        const anyEmpty = next.findIndex((slot) => slot === null);
        if (anyEmpty !== -1) setActivePassengerIdx(anyEmpty);
      }
      return next;
    });
  }

  async function handleVerifyLivePrice() {
    if (selectedSeats.length === 0) return;
    setVerifyingLive(true);
    setError('');
    setLiveNotice('');
    try {
      const results = await Promise.allSettled(
        selectedSeats.map((s) => api.flights.verifySeat(flightId, s.seatDefinitionId)),
      );

      let latestFare: FlightFare | null = null;
      const unavailableIds = new Set<string>();
      const unavailableLabels: string[] = [];

      results.forEach((res, idx) => {
        const seat = selectedSeats[idx];
        if (res.status === 'fulfilled') {
          latestFare = res.value.fare;
        } else {
          unavailableIds.add(seat.seatDefinitionId);
          unavailableLabels.push(seat.seatNumber || seat.seatDefinitionId.slice(0, 6));
        }
      });

      if (latestFare) {
        setSeatData((prev) => (prev ? { ...prev, fare: latestFare } : prev));
      }

      if (unavailableIds.size > 0) {
        const refreshed = await api.flights.seats(flightId).catch(() => null);
        if (refreshed) {
          setSeatData(refreshed);
          setAssignedSeatIds((prev) =>
            prev.map((id) =>
              id &&
              !unavailableIds.has(id) &&
              refreshed.seats.some(
                (s) => s.seatDefinitionId === id && s.status === 'available' && !s.isBlocked,
              )
                ? id
                : null,
            ),
          );
        }
        setError(
          `Seat(s) ${unavailableLabels.join(', ')} just became unavailable on upstream inventory. Map refreshed.`,
        );
      } else {
        const now = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setLiveVerifiedAt(now);
        setLiveNotice(
          `Live flexi pricing & availability verified from data-gen for ${selectedSeats.length} seat(s).`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify live seat prices');
    } finally {
      setVerifyingLive(false);
    }
  }

  async function handleHoldSeats() {
    if (selectedSeats.length === 0) return;
    if (!user) {
      router.push(
        `/auth?next=${encodeURIComponent(`/flights/${flightId}/seats?passengers=${targetTickets}`)}`,
      );
      return;
    }

    setHolding(true);
    setError('');
    try {
      const booking = await api.bookings.create({
        flightId,
        seats: selectedSeats.map((s) => ({
          seatDefinitionId: s.seatDefinitionId,
          seatNo: s.seatNumber || `${s.rowNumber}${s.columnLetter}`,
          cabinClass: s.cabinClass || 'ECONOMY',
        })),
      });
      router.push(`/checkout/${booking.id}?flightId=${flightId}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to lock seats';
      setError(message);
      if (
        message.toLowerCase().includes('already') ||
        message.toLowerCase().includes('not available') ||
        message.toLowerCase().includes('conflict')
      ) {
        try {
          const refreshed = await api.flights.seats(flightId);
          setSeatData(refreshed);
          setAssignedSeatIds((prev) =>
            prev.map((id) =>
              id &&
              refreshed.seats.some(
                (s) => s.seatDefinitionId === id && s.status === 'available' && !s.isBlocked,
              )
                ? id
                : null,
            ),
          );
        } catch {
          // ignore refresh error
        }
      }
    } finally {
      setHolding(false);
    }
  }

  if (!seatData) {
    return (
      <div className="panel stack-md">
        <p className="notice notice--error">{error || 'Seat map could not be loaded.'}</p>
        <Link href="/" className="btn btn--sm">
          Back to search
        </Link>
      </div>
    );
  }

  const zones: CabinZone[] = [...(seatData.zones || [])].sort(
    (a, b) => a.displayOrder - b.displayOrder,
  );

  const anyFilterActive =
    availableOnly ||
    extraLegroomOnly ||
    exitRowOnly ||
    seatTypeFilter !== 'ALL' ||
    cabinFilter !== 'ALL';

  const activeSeatFare = activeSeat ? computeSeatFare(activeSeat) : null;
  const extraLegroomAddon = Number(seatData.fare?.seatAddons?.EXTRA_LEGROOM ?? 0);

  return (
    <div className="stack-lg">
      <BookingJourneyBar current="seats" backHref="/" />

      {/* Stitch Top Sub-Header Strip */}
      <div className="stitch-subhead">
        <div className="stitch-flight-pill">
          <Plane size={15} />
          <strong>{flight ? `Flight ${flight.flightNumber}` : 'Aircraft Cabin'}</strong>
          <span>•</span>
          <span>{seatData.layout?.name || 'Cabin Map'}</span>
          <span>•</span>
          <span>{matchingCount} matching</span>
        </div>

        <div className="row-wrap" style={{ gap: 10 }}>
          <div className="ticket-stepper" aria-label="Number of travelers">
            <span className="muted-sm" style={{ fontWeight: 600 }}>
              Travelers
            </span>
            <button
              type="button"
              className="search-stepper-btn"
              onClick={() => handleTicketCountChange(targetTickets - 1)}
              disabled={targetTickets <= 1}
              aria-label="Decrease travelers"
            >
              <Minus size={13} />
            </button>
            <input
              type="number"
              min={1}
              max={6}
              inputMode="numeric"
              className="search-stepper-input mono"
              aria-label="Number of travelers"
              value={targetTickets}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === '') {
                  handleTicketCountChange(1);
                  return;
                }
                const n = parseInt(raw, 10);
                if (!Number.isNaN(n)) handleTicketCountChange(n);
              }}
            />
            <button
              type="button"
              className="search-stepper-btn"
              onClick={() => handleTicketCountChange(targetTickets + 1)}
              disabled={targetTickets >= 6}
              aria-label="Increase travelers"
            >
              <Plus size={13} />
            </button>
          </div>

          <button
            type="button"
            className={`btn btn--sm ${showFilters || anyFilterActive ? 'btn--primary' : ''}`}
            onClick={() => setShowFilters((v) => !v)}
          >
            <SlidersHorizontal size={14} />
            <span>Filters{anyFilterActive ? ' (active)' : ''}</span>
          </button>
        </div>
      </div>

      {showFilters && (
        <section className="stitch-card stitch-filter-panel">
          <div className="stitch-filter-group">
            <span className="stitch-filter-label">Features</span>
            <div className="row-wrap" style={{ gap: 6 }}>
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
            </div>
          </div>

          <div className="stitch-filter-group">
            <span className="stitch-filter-label">Position</span>
            <div className="stitch-segmented" role="group" aria-label="Seat position">
              {(['ALL', 'WINDOW', 'MIDDLE', 'AISLE'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`stitch-seg-btn ${seatTypeFilter === t ? 'is-active' : ''}`}
                  onClick={() => setSeatTypeFilter(t)}
                >
                  {t === 'ALL' ? 'Any' : titleCaseLabel(t)}
                </button>
              ))}
            </div>
          </div>

          {zones.length > 1 && (
            <div className="stitch-filter-group">
              <span className="stitch-filter-label">Cabin</span>
              <div className="stitch-segmented" role="group" aria-label="Cabin class">
                {(['ALL', ...Array.from(new Set(zones.map((z) => z.class)))] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`stitch-seg-btn ${cabinFilter === c ? 'is-active' : ''}`}
                    onClick={() => setCabinFilter(c)}
                  >
                    {c === 'ALL' ? 'All' : titleCaseLabel(c)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="stitch-filter-actions">
            <span className="muted-sm mono">{matchingCount} matching</span>
            {anyFilterActive && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  setAvailableOnly(false);
                  setExtraLegroomOnly(false);
                  setExitRowOnly(false);
                  setSeatTypeFilter('ALL');
                  setCabinFilter('ALL');
                }}
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </section>
      )}

      {error && (
        <p className="notice notice--error">
          <ShieldAlert size={16} />
          <span>{error}</span>
        </p>
      )}
      {liveNotice && (
        <p className="notice notice--success">
          <Sparkles size={16} />
          <span>
            {liveNotice} {liveVerifiedAt ? `(${liveVerifiedAt})` : ''}
          </span>
        </p>
      )}

      {/* Main Stitch 2-Column Workspace (65% Fuselage / 35% Sticky Cards) */}
      <div className="stitch-workspace">
        {/* Left: Clean Rounded Fuselage Container */}
        <section className="stitch-fuselage-wrap">
          <div className="stitch-fuselage cockpit-curve tail-curve">
            {/* Subtle Cockpit Nose Indicator */}
            <div className="stitch-cockpit-head" aria-hidden="true">
              <div className="stitch-cockpit-bar" />
              <span>FLIGHT DECK</span>
            </div>

            {/* Front Galley & Lavatories */}
            <div className="stitch-galley-bar">
              <span>WC · Lavatory</span>
              <span className="stitch-galley-center">
                <Coffee size={14} /> Front Galley
              </span>
              <span>WC · Lavatory</span>
            </div>

            {/* Cabin Zones */}
            <div className="stack-lg">
              {zones.map((zone, zoneIdx) => {
                const rowMap = seatsByZone.get(zone.id) ?? new Map<number, Map<string, EnrichedSeat>>();
                const rowNumbers: number[] = [];
                for (let r = zone.rowStart; r <= zone.rowEnd; r++) rowNumbers.push(r);

                const firstAisleCol = zone.aislesAfterColumns[0];
                const isTwoBlock = zone.aislesAfterColumns.length === 1;
                const configLabel = (() => {
                  if (zone.aislesAfterColumns.length === 0) return `${zone.columns.length}`;
                  const parts: number[] = [];
                  let count = 0;
                  for (const c of zone.columns) {
                    count++;
                    if (zone.aislesAfterColumns.includes(c)) {
                      parts.push(count);
                      count = 0;
                    }
                  }
                  if (count > 0) parts.push(count);
                  return parts.join('-');
                })();

                return (
                  <div
                    key={zone.id}
                    className={zoneIdx > 0 ? 'stitch-zone-divider' : ''}
                  >
                    <div className="stitch-zone-head">
                      <strong>{zone.name}</strong>
                      <span>
                        {configLabel} Configuration • Rows {zone.rowStart}–{zone.rowEnd}
                      </span>
                    </div>

                    <div className="stitch-seat-grid">
                      {/* Column Headers */}
                      <div className="stitch-seat-row stitch-seat-row--headers">
                        {!isTwoBlock && <span className="stitch-row-num" />}
                        {zone.columns.map((col) => {
                          const hasAisle = zone.aislesAfterColumns.includes(col);
                          return (
                            <span key={col} style={{ display: 'inline-flex', alignItems: 'center' }}>
                              <span className="stitch-col-header">{col}</span>
                              {hasAisle && (
                                <span
                                  className={
                                    isTwoBlock && col === firstAisleCol
                                      ? 'stitch-aisle-center'
                                      : 'stitch-aisle-gap'
                                  }
                                />
                              )}
                            </span>
                          );
                        })}
                      </div>

                      {/* Seat Rows with Wing Flaps & Exit Banners */}
                      <div className="stitch-rows-body">
                        {rowNumbers.map((r) => {
                          const cols = rowMap.get(r);
                          const isExit = wingMeta.exitRows.has(r);
                          const isWingStart = r === wingMeta.wingStart;
                          const isWingRow = r >= wingMeta.wingStart && r <= wingMeta.wingEnd;

                          return (
                            <div key={r} className="stitch-row-block">
                              {isExit && (
                                <div className="stitch-exit-row-banner">
                                  <span>
                                    <DoorOpen size={11} /> EXIT
                                  </span>
                                  <span>
                                    EXIT <DoorOpen size={11} />
                                  </span>
                                </div>
                              )}

                              <div
                                className={`stitch-seat-row ${isWingRow ? 'has-wing-marker' : ''}`}
                              >
                                {isWingStart && (
                                  <>
                                    <div className="stitch-wing-tab stitch-wing-tab--left" aria-hidden="true">
                                      <span>WING</span>
                                    </div>
                                    <div className="stitch-wing-tab stitch-wing-tab--right" aria-hidden="true">
                                      <span>WING</span>
                                    </div>
                                  </>
                                )}

                                {!isTwoBlock && <span className="stitch-row-num">{r}</span>}

                                {zone.columns.map((col) => {
                                  const seat = cols?.get(col);
                                  const hasAisle = zone.aislesAfterColumns.includes(col);
                                  const showCenterRowNum = isTwoBlock && col === firstAisleCol;

                                  if (!seat) {
                                    return (
                                      <span
                                        key={col}
                                        style={{ display: 'inline-flex', alignItems: 'center' }}
                                      >
                                        <span className="stitch-seat is-occupied" aria-hidden="true">
                                          <X size={13} />
                                        </span>
                                        {hasAisle &&
                                          (showCenterRowNum ? (
                                            <span className="stitch-aisle-center">{r}</span>
                                          ) : (
                                            <span className="stitch-aisle-gap" />
                                          ))}
                                      </span>
                                    );
                                  }

                                  const isAvailable = seat.status === 'available' && !seat.isBlocked;
                                  const isSelected = selectedSeatIds.includes(seat.seatDefinitionId);
                                  const isMatch = matchesFilters(seat);
                                  const fareInfo = computeSeatFare(seat);

                                  const classes = ['stitch-seat'];
                                  if (!isAvailable) classes.push('is-occupied');
                                  else if (isSelected) classes.push('is-selected');
                                  else if (seat.hasExtraLegroom || seat.isExitRow)
                                    classes.push('is-legroom');
                                  if (!isMatch && anyFilterActive) classes.push('is-dimmed');

                                  const label = seat.seatNumber || `${r}${col}`;
                                  const tooltip = `${label} · ${(seat.cabinClass || zone.class).replace('_', ' ')} · ${seat.seatType || ''} · ${formatMoney(fareInfo.total, fareInfo.currency)}${seat.hasExtraLegroom ? ' · Extra legroom' : ''}${seat.isExitRow ? ' · Exit row' : ''} · ${seat.status}`;

                                  return (
                                    <span
                                      key={col}
                                      style={{ display: 'inline-flex', alignItems: 'center' }}
                                    >
                                      <button
                                        type="button"
                                        className={classes.join(' ')}
                                        disabled={!isAvailable}
                                        title={tooltip}
                                        aria-label={tooltip}
                                        onClick={() => toggleSeat(seat)}
                                      >
                                        {!isAvailable ? (
                                          <X size={13} />
                                        ) : isSelected ? (
                                          <span className="stitch-seat-selected-inner">
                                            <Check size={11} strokeWidth={3} />
                                            <span>{label}</span>
                                          </span>
                                        ) : (
                                          label
                                        )}
                                      </button>
                                      {hasAisle &&
                                        (showCenterRowNum ? (
                                          <span className="stitch-aisle-center">{r}</span>
                                        ) : (
                                          <span className="stitch-aisle-gap" />
                                        ))}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Rear Galley & Lavatories */}
            <div className="stitch-galley-bar" style={{ marginTop: 24, marginBottom: 0 }}>
              <span>WC · Lavatory</span>
              <span className="stitch-galley-center">
                <Coffee size={14} /> Rear Galley
              </span>
              <span>WC · Lavatory</span>
            </div>
          </div>
        </section>

        {/* Right: Stitch Sticky 4-Card Summary Stack (35%) */}
        <aside className="stitch-sidebar">
          {/* Card 1: Seat Legend */}
          <div className="stitch-card">
            <h2 className="stitch-card-kicker">SEAT LEGEND</h2>
            <div className="stitch-legend-grid">
              <div className="stitch-legend-item">
                <span className="stitch-swatch swatch-stitch-avail" />
                <span>Available</span>
              </div>
              <div className="stitch-legend-item">
                <span className="stitch-swatch swatch-stitch-selected">
                  <Check size={12} strokeWidth={3} />
                </span>
                <span>Selected</span>
              </div>
              <div className="stitch-legend-item">
                <span className="stitch-swatch swatch-stitch-legroom" />
                <span>
                  Extra Legroom{' '}
                  {extraLegroomAddon > 0 && (
                    <strong style={{ color: '#996100' }}>
                      (+{formatMoney(extraLegroomAddon, summary.currency)})
                    </strong>
                  )}
                </span>
              </div>
              <div className="stitch-legend-item">
                <span className="stitch-swatch swatch-stitch-occupied">
                  <X size={12} />
                </span>
                <span>Occupied</span>
              </div>
            </div>
          </div>

          {/* Card 2: Passenger Seat Slots */}
          <div className="stitch-card stitch-passenger-list">
            {Array.from({ length: targetTickets }).map((_, idx) => {
              const assignedId = assignedSeatIds[idx];
              const assignedSeat = assignedId
                ? seatData.seats.find((s) => s.seatDefinitionId === assignedId)
                : null;
              const isActive = activePassengerIdx === idx;
              const passengerName =
                idx === 0 && user?.email ? user.email.split('@')[0] : `Traveler ${idx + 1}`;

              return (
                <button
                  key={idx}
                  type="button"
                  className={`stitch-passenger-tab ${isActive ? 'is-active' : ''}`}
                  onClick={() => setActivePassengerIdx(idx)}
                >
                  <div style={{ textAlign: 'left' }}>
                    <span className="stitch-passenger-kicker">PASSENGER {idx + 1}</span>
                    <strong className="stitch-passenger-name">{passengerName}</strong>
                  </div>
                  <span className={`stitch-seat-pill ${assignedSeat ? 'is-filled' : ''}`}>
                    {assignedSeat
                      ? assignedSeat.seatNumber ||
                        `${assignedSeat.rowNumber}${assignedSeat.columnLetter}`
                      : 'Select seat'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Card 3: Active Selected Seat Inspector */}
          {activeSeat && activeSeatFare && (
            <div className="stitch-card stack-sm">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <div className="stitch-inspector-badge mono">
                    {activeSeat.seatNumber || `${activeSeat.rowNumber}${activeSeat.columnLetter}`}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: '0.95rem', lineHeight: 1.3 }}>
                      {activeSeat.seatType ? titleCaseLabel(activeSeat.seatType) : 'Standard'}
                      {activeSeat.hasExtraLegroom ? ' • Extra Legroom' : ''}
                    </strong>
                    <span className="muted-sm" style={{ display: 'block' }}>
                      {activeSeat.isExitRow ? 'Exit Row • ' : ''}
                      {titleCaseLabel(activeSeat.cabinClass || 'ECONOMY')} Class
                    </span>
                  </div>
                </div>
                <strong className="mono" style={{ fontSize: '0.96rem', whiteSpace: 'nowrap' }}>
                  {activeSeatFare.addons > 0
                    ? `+${formatMoney(activeSeatFare.addons, activeSeatFare.currency)}`
                    : 'Included'}
                </strong>
              </div>

              <div className="stitch-spec-strip">
                <span>
                  <Sparkles size={14} /> {activeSeat.hasExtraLegroom ? 'Pitch: 34"' : 'Pitch: 30"'}
                </span>
                <span>
                  <Zap size={14} /> Power
                </span>
                <span>
                  <Wifi size={14} /> Wi-Fi
                </span>
              </div>
            </div>
          )}

          {/* Card 4: Price Breakdown & Actions */}
          <div className="stitch-card stack-md">
            <h3 style={{ margin: 0, fontSize: '1.02rem' }}>Price Breakdown</h3>

            {selectedSeats.length === 0 ? (
              <p className="muted-sm" style={{ margin: 0 }}>
                Click an available seat on the aircraft map to assign Passenger {activePassengerIdx + 1}.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.9rem' }}>
                <div className="row-between">
                  <span className="muted-sm">
                    Base Fare ({selectedSeats.length}{' '}
                    {selectedSeats.length === 1 ? 'Traveler' : 'Travelers'})
                  </span>
                  <strong className="mono">{formatMoney(summary.baseSum, summary.currency)}</strong>
                </div>
                <div className="row-between">
                  <span className="muted-sm">Seat Selection</span>
                  <strong className="mono">{formatMoney(summary.addonsSum, summary.currency)}</strong>
                </div>

                <div
                  className="row-between"
                  style={{
                    paddingTop: 12,
                    marginTop: 2,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <strong style={{ fontSize: '1.05rem' }}>Total</strong>
                  <strong className="mono" style={{ fontSize: '1.28rem', color: 'var(--ink-primary)' }}>
                    {formatMoney(summary.total, summary.currency)}
                  </strong>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {selectedSeats.length > 0 && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={verifyingLive}
                  onClick={handleVerifyLivePrice}
                >
                  <RefreshCw size={14} className={verifyingLive ? 'spin' : ''} />
                  <span>
                    {verifyingLive
                      ? 'Checking live fare & availability...'
                      : 'Fetch live price & availability'}
                  </span>
                </button>
              )}

              <button
                type="button"
                className="btn btn--primary"
                disabled={selectedSeats.length === 0 || holding}
                onClick={handleHoldSeats}
              >
                <Lock size={15} />
                <span>
                  {holding
                    ? 'Locking seats...'
                    : user
                      ? `Confirm Seat Selection (${selectedSeats.length}/${targetTickets})`
                      : 'Sign in to Confirm Seats'}
                </span>
              </button>
            </div>

            <p
              className="muted-sm"
              style={{
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                fontSize: '0.78rem',
              }}
            >
              <Clock size={13} style={{ flexShrink: 0 }} />
              <span>10-minute seat lock · Live fare &amp; availability</span>
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
