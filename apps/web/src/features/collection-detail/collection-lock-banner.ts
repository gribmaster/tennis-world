import type { EditionDTO } from '@tennis/contracts';

// collection-lock-banner (TASK_95 item 4) — the pure text builder for the "unlock to
// open every court" banner on a collection page the viewer can't fully open.
//
// Names come from the MASKED courts' own `editionSlug`, resolved against `listEditions()`
// (distinct, ordered by each edition's `sortOrder` — never the order courts happened to
// appear in). The banner NEVER names a locked court — only the map(s) it needs. A failed
// `listEditions()` read, or a masked edition slug that no longer resolves to a known
// edition, degrades to one generic line rather than a broken/partial sentence.

const GENERIC_TEXT = 'Unlock the maps in this collection to open every court.';

/** `"<name> Map"` — the UI's standard way of reading an edition (CLAUDE.md §13). */
function mapLabel(name: string): string {
  return `${name} Map`;
}

export function buildCollectionLockBannerText(
  maskedEditionSlugs: readonly string[],
  editions: readonly EditionDTO[] | null,
): string {
  if (!editions) return GENERIC_TEXT;

  const bySlug = new Map(editions.map((edition) => [edition.slug, edition]));
  const distinctSlugs = Array.from(new Set(maskedEditionSlugs));
  const names = distinctSlugs
    .map((slug) => bySlug.get(slug))
    .filter((edition): edition is EditionDTO => edition !== undefined)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((edition) => mapLabel(edition.name));

  if (names.length === 0) return GENERIC_TEXT;

  return `Unlock ${names.join(', ')} to open every court in this collection.`;
}
