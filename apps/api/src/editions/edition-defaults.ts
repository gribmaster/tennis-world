import type { Continent } from '@tennis/contracts';

// ─────────────────────────────────────────────────────────────────────────────
// TASK_85 — the ONE place the continent → default-Edition mapping is authored.
// Every code path that creates a `Country` row MUST resolve its `editionId`
// through `editionIdForContinent()` (admin geo "create country", the court
// import service's country auto-create, the content importer, the seed, and
// every verify-*.ts fixture that creates a Country) — see CLAUDE.md §13.
//
// Middle East has no entry here on purpose: it is not a `Continent` enum value,
// and no country is ever auto-assigned to it — an admin moves a country there
// explicitly via `PATCH /v1/admin/countries/:id/edition`.
// ─────────────────────────────────────────────────────────────────────────────

/** Fixed Edition row ids, matching the migration's seeded rows exactly. */
export const EDITION_ID_BY_CONTINENT: Record<Continent, string> = {
  Europe: 'edition_europe',
  Asia: 'edition_asia',
  Americas: 'edition_americas',
  Africa: 'edition_africa',
  Oceania: 'edition_oceania',
};

/** The default Edition id for a Country created with the given `continent`. */
export function editionIdForContinent(continent: Continent): string {
  return EDITION_ID_BY_CONTINENT[continent];
}
