import type { AdminEditionDTO, CourtStatus } from '@tennis/contracts';

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers for the Courts list's filter bar (TASK_97) — kept separate from
// `CourtListPage.tsx` so `verify-admin-ui.ts` can assert them without rendering
// anything, same convention as `country-filter.ts`/`edition-free-count.ts`.
// ─────────────────────────────────────────────────────────────────────────────

export const ADMIN_COURT_LIST_SORTS = ['updated', 'name', 'country'] as const;
export type AdminCourtListSortValue = (typeof ADMIN_COURT_LIST_SORTS)[number];

/** Continuous row number across pages (decision 4) — describes the current
 *  filtered/sorted result, not a stored id. */
export function courtRowNumber(page: number, pageSize: number, indexOnPage: number): number {
  return (page - 1) * pageSize + indexOnPage + 1;
}

export interface CourtListFilterState {
  editionId: string | 'all';
  countryId: string | 'all';
  regionId: string | 'all';
}

export type CourtListFilterChange =
  | { field: 'editionId'; value: string | 'all' }
  | { field: 'countryId'; value: string | 'all' }
  | { field: 'regionId'; value: string | 'all' };

/** Map→Country→Region cascade (decision 5): changing Country always clears
 *  Region; changing Map clears Country/Region only when the currently chosen
 *  country no longer belongs to the newly chosen map. */
export function applyCourtListFilterChange(
  state: CourtListFilterState,
  change: CourtListFilterChange,
  countries: readonly { id: string; editionId: string }[],
): CourtListFilterState {
  if (change.field === 'regionId') {
    return { ...state, regionId: change.value };
  }
  if (change.field === 'countryId') {
    return { ...state, countryId: change.value, regionId: 'all' };
  }

  const nextEditionId = change.value;
  if (state.countryId === 'all') {
    return { ...state, editionId: nextEditionId };
  }
  const country = countries.find((c) => c.id === state.countryId);
  const stillBelongs = nextEditionId === 'all' || country?.editionId === nextEditionId;
  if (stillBelongs) {
    return { ...state, editionId: nextEditionId };
  }
  return { editionId: nextEditionId, countryId: 'all', regionId: 'all' };
}

export interface CourtListQueryState extends CourtListFilterState {
  status: 'all' | CourtStatus;
  q: string;
  sort: AdminCourtListSortValue;
  page: number;
}

export const DEFAULT_COURT_LIST_QUERY_STATE: CourtListQueryState = {
  editionId: 'all',
  countryId: 'all',
  regionId: 'all',
  status: 'all',
  q: '',
  sort: 'updated',
  page: 1,
};

const COURT_STATUS_VALUES = ['draft', 'published'] as const;

/** Decodes the URL query string into filter state (decision 5 — "mirrored in
 *  the URL ... unknown/invalid values in the URL are ignored"). An id filter
 *  (`editionId`/`countryId`/`regionId`) is accepted as-is: an id that doesn't
 *  exist simply yields an empty list server-side (CLAUDE.md §13's convention),
 *  not a client-side validation error. */
export function courtListFiltersFromSearchParams(params: URLSearchParams): CourtListQueryState {
  const editionId = params.get('editionId')?.trim();
  const countryId = params.get('countryId')?.trim();
  const regionId = params.get('regionId')?.trim();
  const status = params.get('status')?.trim();
  const q = params.get('q') ?? '';
  const sort = params.get('sort')?.trim();
  const pageRaw = params.get('page')?.trim();
  const page = pageRaw && /^[1-9]\d*$/.test(pageRaw) ? Number(pageRaw) : 1;

  return {
    editionId: editionId ? editionId : 'all',
    countryId: countryId ? countryId : 'all',
    regionId: regionId ? regionId : 'all',
    status: status && (COURT_STATUS_VALUES as readonly string[]).includes(status) ? (status as CourtStatus) : 'all',
    q,
    sort: sort && (ADMIN_COURT_LIST_SORTS as readonly string[]).includes(sort) ? (sort as AdminCourtListSortValue) : 'updated',
    page,
  };
}

/** Encodes filter state into a URL query string (the inverse of
 *  `courtListFiltersFromSearchParams`) — every field at its default value is
 *  omitted, so the "Reset" state round-trips to an empty query string. */
export function courtListFiltersToSearchParams(state: CourtListQueryState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.editionId !== 'all') params.set('editionId', state.editionId);
  if (state.countryId !== 'all') params.set('countryId', state.countryId);
  if (state.regionId !== 'all') params.set('regionId', state.regionId);
  if (state.status !== 'all') params.set('status', state.status);
  if (state.q.trim().length > 0) params.set('q', state.q.trim());
  if (state.sort !== 'updated') params.set('sort', state.sort);
  if (state.page !== 1) params.set('page', String(state.page));
  return params;
}

export interface CourtListSummaryTotals {
  total: number;
  published: number;
  draft: number;
  free: number;
  locked: number;
}

/** Sums the per-map counts already returned by `GET /v1/admin/editions` —
 *  no extra endpoint (decision 6). */
export function sumEditionCourtTotals(editions: readonly AdminEditionDTO[]): CourtListSummaryTotals {
  return editions.reduce<CourtListSummaryTotals>(
    (acc, e) => ({
      total: acc.total + e.totalCourtCount,
      published: acc.published + e.publishedCourtCount,
      draft: acc.draft + e.draftCourtCount,
      free: acc.free + e.freeCourtCount,
      locked: acc.locked + e.lockedCourtCount,
    }),
    { total: 0, published: 0, draft: 0, free: 0, locked: 0 },
  );
}

/** "<Map name> · <total> courts · <published> published · <draft> draft ·
 *  <free> free · <locked> locked" (decision 6). `mapName` is `'All maps'` when
 *  no Map filter is chosen. */
export function buildCourtListSummaryLine(mapName: string, totals: CourtListSummaryTotals): string {
  return `${mapName} · ${totals.total} courts · ${totals.published} published · ${totals.draft} draft · ${totals.free} free · ${totals.locked} locked`;
}

/** "<n> match the filters" — shown only when a filter beyond the chosen Map is
 *  active (decision 6). */
export function buildCourtListMatchLine(matchCount: number): string {
  return `${matchCount} match the filters`;
}

/** True when any filter OTHER than the Map filter is active — governs whether
 *  the "<n> match the filters" line is also shown. */
export function hasExtraCourtListFilters(state: Pick<CourtListQueryState, 'countryId' | 'regionId' | 'status' | 'q'>): boolean {
  return state.countryId !== 'all' || state.regionId !== 'all' || state.status !== 'all' || state.q.trim().length > 0;
}
