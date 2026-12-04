'use client';

import { useCallback, useMemo, useState } from 'react';
import type { CourtSummaryDTO, MapPinDTO } from '@tennis/contracts';
import { PageContainer } from '@/components/layout';
import { PendingLink } from '@/components/navigation';
import { PaywallTrigger } from '@/features/paywall';
import {
  FilterSheet,
  EMPTY_COURT_FILTER_STATE,
  countActiveFilters,
  narrowCourts,
  toggleFilterValue,
  type CourtFilterOption,
  type CourtFilterState,
} from '@/components/filters';
import { MapSearchBar } from './MapSearchBar';
import { MapTagChips } from './MapTagChips';
import { MapPreviewPanel } from './MapPreviewPanel';
import { MapExpandedModal } from './MapExpandedModal';
import { MapCourtGrid } from './MapCourtGrid';
import {
  courtToMarker,
  pinStateToMarkerState,
  type MapMarker,
  type MapMarkerState,
} from './map-markers';
import { computeCourtCounters } from './court-counters';

// MapExplorer — the ONE `'use client'` boundary on the Courts screen (`/courts`,
// moved from `/map` in TASK_89).
//
// TASK_57 (v3): the screen stopped being "full-height map + list panel" and became a
// CARD SCREEN with a small map attached — heading + search, a grid of the shared
// `CourtCard` (TASK_56) as the main content, a small map PREVIEW panel that opens a
// full-size modal on click, and an open/locked counters line (TASK_89, replacing the
// old viewer-status pill/card). See docs/TASK_57_V3_COURTS_SCREEN.md.
//
// It holds the interactive state (a single `CourtFilterState`, the sheet's open/closed
// flag, and whether the expanded map modal is open) and derives the visible set in
// memory FROM THE PROPS it was handed — it does NOT call a repository and does NOT
// import @tennis/mock-data. The whole filter state can still be SEEDED from the URL via
// `initialFilters` (Feature 76/Task 54) — unchanged by this task.
//
// GUEST MAP GATE (`REDESIGN_V3_PLAN.md` decision 3; superseded by TASK_93 item 3's
// screen-level gate — `app/courts/page.tsx` now renders `CourtsGuestGate` instead of
// this component at all for a signed-out visitor, so `signedIn` is always `true` in
// practice here today). `MapPreviewPanel`'s own `!signedIn` branch is left in place —
// see that file's header — this component simply never reaches it with `signedIn`
// false any more.
//
// SAVED STATE IS LIFTED HERE (not read fresh from the `savedCourtIds` prop by each
// card): the court grid is filtered client-side, so cards unmount/remount as the user
// types or toggles a filter. Seeding `initialSaved` straight from the prop on every
// mount would show a bookmarked-then-filtered-away-then-back court as unsaved again.
// `savedIds` + `handleSavedChange` fix that — the save button still owns its own
// mutation/optimistic-flip/rollback; this only remembers which ids are saved so a
// remount sees the truth.
//
// GEOLOCATION LIVES IN THE MODAL, NOT HERE (TASK_57): the nearest-court auto-focus used
// to run on this component's mount. On a card screen with no map on screen yet, that
// prompt had no visible reason, so it now runs once per `MapExpandedModal` MOUNT
// instead — see that file's header. This component does not import `useGeolocation`.

export interface MapExplorerProps {
  /** Full published set — the source the client narrows over (never re-fetched). */
  courts: CourtSummaryDTO[];
  /** Pin positions + state, one per court. Used ONLY for `state`, keyed by `slug`. */
  pins: MapPinDTO[];
  /**
   * The filter state to START with (Task 54; previously `initialQuery`, `q`-only).
   * Supplied by `app/courts/page.tsx` from the URL — see `parseCourtFilterSearchParams`.
   * SEED ONLY, NOT A CONTROLLED VALUE: this component stays the single owner of the
   * live filter state; reset clears back to EMPTY (not back to the seed).
   */
  initialFilters?: CourtFilterState;
  /**
   * The `?edition=<slug>` filter (TASK_89), already validated against the real
   * editions list by `app/courts/page.tsx` — `courts`/`pins` are already narrowed to
   * it server-side. Only used here to render the "<name> Map ×" clear chip.
   */
  activeEdition?: { slug: string; name: string } | null;
  /** Whether this viewer has an active session (TASK_57). Guests never get a map. */
  signedIn: boolean;
  /** Ids of the courts this viewer has already saved — seeds every card's save button. */
  savedCourtIds: string[];
}

/**
 * The link line under the <h1> (TASK_89, guest branch removed TASK_93 item 3 — a
 * guest never reaches this screen any more, see `CourtsGuestGate`): "Unlock the
 * map →" shows only while at least one locked court is in the current (filtered)
 * view — the counters line above the grid already carries the "everything here is
 * open" case, so this renders nothing then.
 */
function HeadingLink({ hasLockedInView }: { hasLockedInView: boolean }) {
  if (hasLockedInView) {
    return (
      <PaywallTrigger
        source="map-heading"
        className="mt-2 inline-flex items-center text-[13px] text-ink underline md:text-[14px]"
      >
        Unlock the map →
      </PaywallTrigger>
    );
  }
  return null;
}

/** "<N> open · <M> locked" directly above the card grid (TASK_89) — hides the locked
 *  half at 0, and the whole line once nothing is visible. */
function CourtCounters({ open, locked }: { open: number; locked: number }) {
  if (open + locked === 0) return null;
  return (
    <p className="mb-3 text-[12px] text-stone md:text-[13px]">
      {open} open{locked > 0 ? ` · ${locked} locked` : ''}
    </p>
  );
}

/** The active `?edition=` filter's clear chip, above the counters (TASK_89). */
function EditionFilterChip({ name }: { name: string }) {
  return (
    <PendingLink
      href="/courts"
      className="mb-2.5 inline-flex items-center gap-1.5 rounded-pill border border-hairline bg-paper px-3 py-1.5 text-[12px] text-ink"
    >
      {name} Map
      <span aria-hidden>×</span>
    </PendingLink>
  );
}

export function MapExplorer({
  courts,
  pins,
  initialFilters,
  activeEdition = null,
  signedIn,
  savedCourtIds,
}: MapExplorerProps) {
  // ONE state object for every dimension the user can narrow by (chips + free text).
  // Lazy initializer so the seed is read ONCE on mount and never on a re-render.
  const [filters, setFilters] = useState<CourtFilterState>(
    () => initialFilters ?? EMPTY_COURT_FILTER_STATE,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  // Lifted save state — see the file header on why this can't just be each card's own
  // `initialSaved` read straight from the prop.
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set(savedCourtIds));
  const handleSavedChange = useCallback((courtId: string, saved: boolean) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(courtId);
      else next.delete(courtId);
      return next;
    });
  }, []);

  const activeCount = useMemo(() => countActiveFilters(filters), [filters]);

  // Derive the visible courts once, in memory: OR within each dimension, AND across
  // dimensions, plus the case-insensitive free-text query.
  const visibleCourts = useMemo(() => narrowCourts(courts, filters), [courts, filters]);

  // Authoritative pin state (open/locked/featured) keyed by slug.
  const stateBySlug = useMemo(() => {
    const map = new Map<string, MapMarkerState>();
    for (const pin of pins) map.set(pin.slug, pinStateToMarkerState(pin.state));
    return map;
  }, [pins]);

  // Markers come from the SAME filtered set as the grid — plotted at approximate geo.
  // TASK_72 (re-sourced in TASK_88): a locked court the viewer has no access to (or any
  // court missing approx geo) has no marker at all — `courtToMarker` returns `null` and
  // it is filtered out here, so it is absent from the pins, the clustering, and the map
  // modal's "nearest court" search, while still appearing as a masked card in the grid
  // below.
  const visibleMarkers = useMemo(
    () =>
      visibleCourts
        .map((court) => courtToMarker(court, stateBySlug))
        .filter((marker): marker is MapMarker => marker !== null),
    [visibleCourts, stateBySlug],
  );

  // ── Filter handlers (all purely local UI — no navigation, no repository call) ──────
  const handleQueryChange = useCallback((q: string) => {
    setFilters((prev) => ({ ...prev, q }));
  }, []);

  /** A quick tag chip (item 14) toggles the SAME state the FilterSheet edits, so the
   *  two stay in sync and the sheet's active-count dot stays correct. */
  const handleToggleTagChip = useCallback((option: CourtFilterOption) => {
    setFilters((prev) => toggleFilterValue(prev, option.key, option.value));
  }, []);

  const handleApplyFilters = useCallback((next: CourtFilterState) => {
    setFilters(next);
    setSheetOpen(false);
  }, []);

  const handleCloseSheet = useCallback(() => setSheetOpen(false), []);

  /** Empty-state / "reset" escape hatch: clears every chip AND the search text. */
  const handleReset = useCallback(() => {
    setFilters(EMPTY_COURT_FILTER_STATE);
  }, []);

  // TASK_58 cleanup carried over from TASK_57: MapExpandedModal's focus/scroll-lock
  // effect depends on `[onClose]`. A fresh arrow function here on every render would
  // re-run that effect whenever MapExplorer re-renders while the modal is open,
  // breaking focus restoration on close. useCallback keeps the same function identity
  // across renders so the effect only runs once per modal mount.
  const handleCloseMap = useCallback(() => setMapOpen(false), []);

  const count = visibleCourts.length;

  // Open/locked counters (TASK_89) — computed from the currently VISIBLE (filtered)
  // set, live as filters change, same source `MapCourtGrid` renders from. The pure
  // computation lives in `court-counters.ts` (shared with the verify harness).
  const counters = useMemo(() => computeCourtCounters(visibleCourts), [visibleCourts]);

  return (
    <>
      <PageContainer className="pt-8 pb-[72px] md:pt-11">
        {/* TASK_93 item 9: two EQUAL columns at every width now (was `1fr_148px` /
            `1fr_380px`) — search (+ the quick tag chips, item 14) spans both columns on
            top; below it, mobile keeps a small heading/map row (now genuinely 50/50,
            was a flexible column beside a fixed 148px one) with the list stacked under
            it full-width, while at md+ the map instead SPANS the heading row AND the
            list row (`md:row-span-2`), becoming one tall sticky panel beside the whole
            left (list) column — "list left, map right", each ~50% of the page. */}
        <div className="grid grid-cols-2 items-start gap-x-[14px] md:gap-x-8">
          {/* Row 1: search + quick tag chips, full width at every size. */}
          <div className="col-span-2 row-start-1 pt-4 mb-4">
            <MapSearchBar
              query={filters.q}
              onQueryChange={handleQueryChange}
              onOpenSheet={() => setSheetOpen(true)}
              activeCount={activeCount}
              sheetOpen={sheetOpen}
            />
            <div className="mt-3">
              <MapTagChips courts={courts} state={filters} onToggle={handleToggleTagChip} />
            </div>
          </div>

          {/* Row 2, col 1: heading + link line, every size. */}
          <div className="col-start-1 row-start-2 pt-[22px]">
            <h1 className="serif text-[30px] font-normal leading-[1.08] text-ink md:text-[44px] md:leading-[1.1]">
              {count} {count === 1 ? 'Court' : 'Courts'}
            </h1>
            <HeadingLink hasLockedInView={counters.locked > 0} />
            {/* Mobile-only caption (item 9) — the map beside this row is still just a
                preview at this size; the full interactive map opens in the modal. */}
            <p className="mt-1.5 text-[11px] text-stone md:hidden">Tap to expand map</p>
          </div>

          {/* Map slot: row 2 col 2 at mobile (a 50/50 row beside the heading); at md+ it
              spans rows 2–3 so the SAME panel becomes one tall sticky column beside the
              list (TASK_93 item 9). No engine change — CourtMap and MapPreviewPanel
              internals are untouched; only this wrapper's size/position classes move. */}
          <div className="col-start-2 row-start-2 md:row-span-2 md:self-start md:sticky md:top-[calc(var(--nav-offset)+16px)]">
            <MapPreviewPanel
              signedIn={signedIn}
              markers={visibleMarkers}
              onOpen={() => setMapOpen(true)}
              className="h-[150px] w-full shadow-[0_2px_14px_rgba(15,15,15,0.12)] md:h-[calc(100vh-var(--nav-offset)-48px)] md:min-h-[420px] md:shadow-[0_4px_20px_rgba(15,15,15,0.12)]"
            />
          </div>

          {/* Row 3, col 1: the card list — full width at mobile (under the heading/map
              row), col 1 only at md+ (beside the now-tall map). */}
          <div className="col-span-2 row-start-3 pt-[22px] md:col-span-1 md:col-start-1">
            {activeEdition ? <EditionFilterChip name={activeEdition.name} /> : null}
            <CourtCounters open={counters.open} locked={counters.locked} />
            <MapCourtGrid
              courts={visibleCourts}
              filters={filters}
              activeCount={activeCount}
              onReset={handleReset}
              signedIn={signedIn}
              savedIds={savedIds}
              onSavedChange={handleSavedChange}
            />
          </div>
        </div>
      </PageContainer>

      {/* The SHARED sheet (components/filters) — Draft-then-apply lives inside it:
          nothing here changes until "Show results" fires `onApply`. */}
      <FilterSheet
        open={sheetOpen}
        state={filters}
        onApply={handleApplyFilters}
        onClose={handleCloseSheet}
      />

      {mapOpen ? (
        <MapExpandedModal
          markers={visibleMarkers}
          visibleCourts={visibleCourts}
          onClose={handleCloseMap}
        />
      ) : null}
    </>
  );
}
