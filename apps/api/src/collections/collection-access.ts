import { PrismaService } from '../prisma/prisma.service';
import { canOpenCourt, type EditionAccess } from '../entitlements/edition-access';

// ─────────────────────────────────────────────────────────────────────────────
// collectionAccessMap (TASK_95 decision A) — `CollectionDTO.viewerHasAccess` for a
// batch of collections, computed in exactly ONE query (never one query per
// collection, never N+1).
//
// Rule: a collection is accessible iff EVERY PUBLISHED court in it satisfies
// `canOpenCourt` for this viewer (the single edition-access rule, TASK_86) — an
// empty collection, or one with zero published courts, is `true`. This is a
// TEASER, not a per-court gate: the collection page still shows (and masks) every
// member court individually (TASK_88) — this flag only says whether the whole set
// is fully open for this viewer.
//
// Shared by `CollectionsService` (public GET /v1/collections[/:slug]) AND
// `SavedCollectionsService` (GET /v1/me/saved-collections) so the rule lives in
// exactly one place, like every other edition-access computation in this codebase.
// ─────────────────────────────────────────────────────────────────────────────

const PUBLISHED = 'published' as const;

export async function collectionAccessMap(
  prisma: PrismaService,
  access: EditionAccess,
  collectionIds: readonly string[],
): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>(collectionIds.map((id) => [id, true]));
  if (collectionIds.length === 0) return result;

  const rows = await prisma.collectionCourt.findMany({
    where: { collectionId: { in: collectionIds as string[] }, court: { status: PUBLISHED } },
    select: {
      collectionId: true,
      court: { select: { isLocked: true, country: { select: { editionId: true } } } },
    },
  });

  for (const row of rows) {
    if (result.get(row.collectionId) === false) continue; // already disqualified
    const ok = canOpenCourt(access, {
      isLocked: row.court.isLocked,
      editionId: row.court.country.editionId,
    });
    if (!ok) result.set(row.collectionId, false);
  }

  return result;
}
