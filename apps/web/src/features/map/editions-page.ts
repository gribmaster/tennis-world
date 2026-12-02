import type { EditionDTO } from '@tennis/contracts';

// Pure logic for `app/map/page.tsx` (the editions picker, TASK_89) — extracted so the
// verify harness can exercise it directly, the same way `court-filter-state.ts` /
// `map-markers.ts` already do for their own screens.

/** The old `/map` screen's raw `searchParams` becomes `/courts`'s query, verbatim. */
export function toQueryString(params: Record<string, string | string[] | undefined>): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) usp.append(key, v);
  }
  return usp.toString();
}

export type EditionGroup = 'owned' | 'live_locked' | 'coming_soon';

export function groupFor(edition: EditionDTO): EditionGroup {
  if (edition.owned) return 'owned';
  if (edition.status === 'live') return 'live_locked';
  return 'coming_soon';
}

/** Owned, then live & locked, then coming soon — each group ordered by `sortOrder`. */
export function orderEditions(editions: readonly EditionDTO[]): EditionDTO[] {
  const order: Record<EditionGroup, number> = { owned: 0, live_locked: 1, coming_soon: 2 };
  return [...editions].sort((a, b) => {
    const groupDiff = order[groupFor(a)] - order[groupFor(b)];
    return groupDiff !== 0 ? groupDiff : a.sortOrder - b.sortOrder;
  });
}
