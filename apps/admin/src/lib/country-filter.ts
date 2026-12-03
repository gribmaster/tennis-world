import type { AdminCountryDTO } from '@tennis/contracts';

// ─────────────────────────────────────────────────────────────────────────────
// Pure filter for the Maps page's "Countries by map" table (TASK_91) — kept
// separate from EditionsPage.tsx so `verify-admin-ui.ts` can assert the
// filtering logic without rendering anything.
// ─────────────────────────────────────────────────────────────────────────────

export interface CountryFilterOptions {
  /** Case-insensitive substring match against the country name; blank matches all. */
  search: string;
  /** An edition id, or `'all'` to not filter by edition. */
  editionId: string | 'all';
}

export function filterCountries(countries: readonly AdminCountryDTO[], opts: CountryFilterOptions): AdminCountryDTO[] {
  const search = opts.search.trim().toLowerCase();
  return countries.filter((c) => {
    if (opts.editionId !== 'all' && c.editionId !== opts.editionId) return false;
    if (search.length > 0 && !c.name.toLowerCase().includes(search)) return false;
    return true;
  });
}
