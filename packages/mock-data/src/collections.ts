import type { CollectionDTO } from '@tennis/contracts';
import { COLLECTION_COURTS } from './collection-courts';
import { COURTS } from './courts';
import { DEFAULT_MOCK_USER } from './users';
import { IMG, U } from './images';

// 6 collections ported from the prototypes (`map.html` COLLECTIONS array).
// `slug` is authored as the routing/seed key (Risk #18). `count` is DERIVED from
// the COLLECTION_COURTS membership mapping (Risk #19) — the prototype's decorative
// count numbers are intentionally discarded.

type CollectionSeed = Omit<CollectionDTO, 'count' | 'viewerHasAccess'>;

const COLLECTION_SEEDS: CollectionSeed[] = [
  {
    id: 'coastal',
    slug: 'coastal-courts',
    name: 'Coastal Courts',
    type: 'editorial',
    coverImageUrl: U(IMG.med, 900),
  },
  {
    id: 'desert',
    slug: 'desert-courts',
    name: 'Desert Courts',
    type: 'editorial',
    coverImageUrl: U(IMG.morocco, 900),
  },
  {
    id: 'hidden',
    slug: 'hidden-resorts',
    name: 'Hidden Resorts',
    type: 'editorial',
    coverImageUrl: U(IMG.bali, 900),
  },
  {
    id: 'historic',
    slug: 'historic-clubs',
    name: 'Historic Clubs',
    type: 'editorial',
    coverImageUrl: U(IMG.cotswolds, 900),
  },
  {
    id: 'mountain',
    slug: 'mountain-courts',
    name: 'Mountain Courts',
    type: 'editorial',
    coverImageUrl: U(IMG.aspen, 900),
  },
  {
    id: 'rooftop',
    slug: 'rooftop-urban',
    name: 'Rooftop & Urban',
    type: 'editorial',
    coverImageUrl: U(IMG.tokyo, 900),
  },
];

const countFor = (collectionSlug: string): number =>
  COLLECTION_COURTS.filter((link) => link.collectionSlug === collectionSlug).length;

const courtBySlug = new Map(COURTS.map((court) => [court.slug, court]));

// TASK_95 — `viewerHasAccess`: true iff every member court satisfies the real
// edition-access rule for this viewer. Mock mode has no real entitlement system
// (Decision #11): `DEFAULT_MOCK_USER` is always 'free', so this collapses to
// "every member court is unlocked", but is written against the real rule (same
// idiom as `viewerHasAccess` on `CourtSummaryDTO` in the court/saved repositories)
// so it would track a non-free mock user if one is ever introduced. An empty
// collection has no disqualifying court, so `.every()` is `true`.
const accessibleFor = (collectionSlug: string): boolean =>
  DEFAULT_MOCK_USER.membership !== 'free' ||
  COLLECTION_COURTS.filter((link) => link.collectionSlug === collectionSlug).every(
    (link) => !courtBySlug.get(link.courtSlug)?.isLocked,
  );

export const COLLECTIONS: CollectionDTO[] = COLLECTION_SEEDS.map((c) => ({
  ...c,
  count: countFor(c.slug),
  viewerHasAccess: accessibleFor(c.slug),
}));
