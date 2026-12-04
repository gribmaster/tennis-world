import type { CourtSummaryDTO, CourtTag, Surface } from '@tennis/contracts';
import { COURT_FILTER_GROUPS, type CourtFilterOption } from '@/components/filters';

// map-tag-chips — the pure derivation behind `MapTagChips` (TASK_93 item 14, "quick
// tag filters"): a horizontally scrollable chip row directly under the Courts
// screen's search bar.
//
// Chips = the `surface` values and `CourtTag`s that actually OCCUR in the currently
// loaded `courts` — surfaces first, then tags, each group already in the canonical
// order `COURT_FILTER_GROUPS` renders in the filter sheet (so this invents no new
// vocabulary or ordering), capped at 8. Labels are read straight off the SAME
// `CourtFilterOption`s the sheet uses, never retyped — tapping one toggles the exact
// same `filters.surface`/`filters.tags` state the sheet edits, so the two stay in sync
// and the sheet's active-count dot stays correct.

const MAX_CHIPS = 8;

function groupOptions(label: 'Surface' | 'Experience'): readonly CourtFilterOption[] {
  return COURT_FILTER_GROUPS.find((group) => group.label === label)?.options ?? [];
}

/** Does at least one loaded court carry this option's value? */
function courtsHaveOption(courts: readonly CourtSummaryDTO[], option: CourtFilterOption): boolean {
  // `CourtFilterOption` is one generic interface, not a discriminated union of
  // per-key literal types, so narrowing `option.key` doesn't narrow `option.value` for
  // TS — same correlation gap `toCourtQuery` already documents in court-filter-state.ts.
  if (option.key === 'surface') {
    const surface = option.value as Surface;
    return courts.some((court) => court.surface === surface);
  }
  if (option.key === 'tags') {
    const tag = option.value as CourtTag;
    return courts.some((court) => court.tags.includes(tag));
  }
  return false;
}

/** Surfaces first (canonical order), then tags (canonical order) — only values present
 *  in `courts` — capped at `MAX_CHIPS`. */
export function deriveMapTagChips(courts: readonly CourtSummaryDTO[]): CourtFilterOption[] {
  const candidates = [...groupOptions('Surface'), ...groupOptions('Experience')];
  const present = candidates.filter((option) => courtsHaveOption(courts, option));
  return present.slice(0, MAX_CHIPS);
}
