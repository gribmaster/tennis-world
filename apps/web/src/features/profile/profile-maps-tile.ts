import type { EditionsResponseDTO } from '@tennis/contracts';

// profile-maps-tile — the pure derivation behind Profile's MAPS tile and "My maps"
// modal (TASK_90). Kept in its own non-`'use client'` module (same reason as
// `edition-row-state.ts`: a Server Component, `app/profile/page.tsx`, calls this
// directly) and because the shape is exactly what `verify-web-profile-tiles.ts`
// needs to exercise without mounting React.
//
// Count = owned editions that are currently `live` (CLAUDE.md TASK_90 decision 2) —
// an all-access owner is never shown a count that includes `coming_soon` editions
// they technically "own" through the bundle but can't yet open.

/** One row of the "My maps" modal's list — owned, live editions only. */
export interface ProfileMapRow {
  slug: string;
  name: string;
  previewImageUrl: string | null;
  totalCourts: number;
}

export interface MapsTileData {
  count: number;
  /** count >= 1 — whether the tile opens the modal instead of linking to /membership. */
  owner: boolean;
  /** The first owned live edition's preview image, or null (neutral gradient). */
  previewImageUrl: string | null;
  /** "Europe Map" or "Europe Map +1" when more than one is owned. Null when count is 0. */
  nameLine: string | null;
  /** Owned live editions, in server order — feeds the modal's list. */
  rows: ProfileMapRow[];
}

const NO_MAPS: MapsTileData = {
  count: 0,
  owner: false,
  previewImageUrl: null,
  nameLine: null,
  rows: [],
};

/**
 * Resolve the MAPS tile's data from `GET /v1/editions`. When `editionsResponse` is
 * `null` (the read failed — `/profile` must still render, never crash), falls back to
 * a count derived from the viewer's own `ownedEditionSlugs` with no image and no modal
 * rows (CLAUDE.md TASK_90 decision 4).
 */
export function resolveMapsTileData(
  editionsResponse: EditionsResponseDTO | null,
  fallbackOwnedEditionSlugs: string[] | undefined,
): MapsTileData {
  if (!editionsResponse) {
    const count = fallbackOwnedEditionSlugs?.length ?? 0;
    if (count === 0) return NO_MAPS;
    return { count, owner: true, previewImageUrl: null, nameLine: null, rows: [] };
  }

  const ownedLive = editionsResponse.editions.filter(
    (edition) => edition.owned && edition.status === 'live',
  );
  const first = ownedLive[0];
  if (!first) return NO_MAPS;

  const extraCount = ownedLive.length - 1;
  const nameLine = extraCount > 0 ? `${first.name} Map +${extraCount}` : `${first.name} Map`;

  return {
    count: ownedLive.length,
    owner: true,
    previewImageUrl: first.previewImageUrl,
    nameLine,
    rows: ownedLive.map((edition) => ({
      slug: edition.slug,
      name: edition.name,
      previewImageUrl: edition.previewImageUrl,
      totalCourts: edition.courts.total,
    })),
  };
}

/**
 * The Profile header's status chip text (TASK_93 item 11): free visitor → "Free
 * access"; `listEditions()` failed but the viewer owns something (`maps.owner` true,
 * `maps.rows` empty — the ONLY way that combination occurs, see `resolveMapsTileData`'s
 * own fallback branch) → the generic "Maps unlocked" (no name is available to show);
 * `ownsAllEditions` → "All maps — Unlocked"; exactly one owned live map →
 * "<Name> Map — Unlocked"; two or more → "<N> maps — Unlocked".
 */
export function resolveProfileStatusChipLabel(
  maps: MapsTileData,
  ownsAllEditions: boolean,
): string {
  if (!maps.owner) return 'Free access';
  if (maps.rows.length === 0) return 'Maps unlocked';
  if (ownsAllEditions) return 'All maps — Unlocked';
  if (maps.count === 1) return `${maps.rows[0]!.name} Map — Unlocked`;
  return `${maps.count} maps — Unlocked`;
}
