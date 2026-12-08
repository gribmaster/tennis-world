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

// ─────────────────────────────────────────────────────────────────────────────
// Waiting-list auto-join (TASK_96) — `/map?notify=<slug>`, reached after a
// guest taps "Notify me" on a `WaitlistButton`, signs up, and is redirected
// back here. Both helpers are pure so `verify-web-waitlist.ts` can exercise
// them without rendering the page.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The query string to redirect to `/courts` with, EXCLUDING `notify` — the
 * old `?q=`/filter-chip redirect rule (`toQueryString` above) must not fire
 * just because `notify` is present; `/map` is the editions page and stays put
 * for that param (decision 8). Any OTHER param still triggers the redirect,
 * same as before.
 */
export function redirectQueryString(
  params: Record<string, string | string[] | undefined>,
): string {
  const { notify: _notify, ...rest } = params;
  return toQueryString(rest);
}

/**
 * Resolve `?notify=<slug>` to a slug worth auto-joining: must name a REAL
 * edition that is currently `coming_soon` (an unknown slug, or one that's
 * since gone `live`, is silently ignored — never an error). `null` editions
 * (a failed `listEditions()` read) also resolves to `undefined`.
 */
export function resolveAutoJoinSlug(
  notify: string | string[] | undefined,
  editions: readonly EditionDTO[] | null,
): string | undefined {
  if (typeof notify !== 'string' || notify.length === 0 || !editions) {
    return undefined;
  }
  const match = editions.find((edition) => edition.slug === notify);
  return match && groupFor(match) === 'coming_soon' ? match.slug : undefined;
}
