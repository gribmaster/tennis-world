// Courts domain — MOCK repository implementation.
//
// Reads the shared dataset from `@tennis/mock-data` (Architecture Plan Decision #5)
// and applies all filter/search/related/pin logic IN MEMORY. This adapter owns the
// query logic; it does NOT own the dataset — that lives in `packages/mock-data` so
// the same data later seeds Postgres in Phase 2 with zero drift.
//
// Plain TypeScript only — no React, no Next.js imports — so it is independently
// unit-testable (Phase 1 §1.2). The class is exported; wiring it into the app is
// the factory's job (a later feature), not this file's.

import {
  COLLECTION_COURTS,
  COURTS,
  DEFAULT_MOCK_USER,
  editionSlugForCountry,
} from '@tennis/mock-data';
import type {
  CourtDTO,
  CourtSummaryDTO,
  EditionDTO,
  EditionWaitlistJoinDTO,
  EditionsResponseDTO,
  ExactLocationDTO,
  MapPinDTO,
} from '@tennis/contracts';
import type { CourtRepository } from './court.repository';
import type { BBox, CourtFilter } from './court.types';

// `COURTS` from mock-data is structurally a full CourtDTO (it carries blurb,
// images, status, exact lat/lng). The mock treats each entry as the source of
// truth and projects down to the summary shape for list/search/related.
type MockCourt = (typeof COURTS)[number];

/** Project a full mock court down to the lightweight list/card/map shape. */
function toSummary(court: MockCourt): CourtSummaryDTO {
  return {
    id: court.id,
    slug: court.slug,
    name: court.name,
    country: court.country,
    region: court.region,
    surface: court.surface,
    setting: court.setting,
    access: court.access,
    indoorOutdoor: court.indoorOutdoor,
    isScenic: court.isScenic,
    isFeatured: court.isFeatured,
    isLocked: court.isLocked,
    // TASK_85 — derived from the country's continent (see editionSlugForCountry);
    // there is no Middle East in the mock dataset.
    editionSlug: editionSlugForCountry(court.country),
    // TASK_86 — mock mode has no real entitlement system (Decision #11):
    // `DEFAULT_MOCK_USER` is always 'free', so this collapses to `!isLocked`,
    // but is written against the real rule so it would track a non-free mock
    // user if one is ever introduced.
    viewerHasAccess: DEFAULT_MOCK_USER.membership !== 'free' || !court.isLocked,
    // Canonical order is already applied by the `COURTS` export (mock-data).
    tags: court.tags,
    heroImageUrl: court.heroImageUrl,
    mapCoords: court.mapCoords,
    // Always-public approximate geo only — exact lat/lng never enter the summary.
    approxLat: court.approxLat,
    approxLng: court.approxLng,
  };
}

// TASK_86 — fixed edition fixtures mirroring the API migration's six seeded
// Edition rows EXACTLY (id/slug/name/status/sortOrder — see CLAUDE.md §13):
// only `europe` is `live` (priced, as a fixture — the real migration seeds it
// priceless; this mock gives it a price so `purchasable` has something to show).
// `middle-east` has no mock country (same as the real dataset) so its counts
// are always zero. `owned`/`previewImageUrl` are computed per-request below.
const MOCK_EDITIONS = [
  { id: 'edition_europe', slug: 'europe', name: 'Europe', status: 'live', sortOrder: 10, priceCents: 4900 },
  { id: 'edition_asia', slug: 'asia', name: 'Asia', status: 'coming_soon', sortOrder: 20, priceCents: null },
  {
    id: 'edition_middle_east',
    slug: 'middle-east',
    name: 'Middle East',
    status: 'coming_soon',
    sortOrder: 30,
    priceCents: null,
  },
  { id: 'edition_americas', slug: 'americas', name: 'Americas', status: 'coming_soon', sortOrder: 40, priceCents: null },
  { id: 'edition_africa', slug: 'africa', name: 'Africa', status: 'coming_soon', sortOrder: 50, priceCents: null },
  { id: 'edition_oceania', slug: 'oceania', name: 'Oceania', status: 'coming_soon', sortOrder: 60, priceCents: null },
] as const satisfies ReadonlyArray<{
  id: string;
  slug: string;
  name: string;
  status: 'live' | 'coming_soon';
  sortOrder: number;
  priceCents: number | null;
}>;

// TASK_96 — the mock "notify me" waiting list. MODULE-level (not an instance
// field) because `getRepositories()` (src/domain/index.ts) constructs a FRESH
// `MockCourtRepository` on every call — an instance field would forget a join
// the moment that instance was discarded. Same documented limitation as every
// other mock mutation seam in this codebase (MockSavedRepository's folders,
// etc.): demo-only, in-memory, resets across a dev-server reload/new process.
const mockWaitlistedEditionIds = new Set<string>();

/** Same label format as the API (`editions.service.ts`): whole euros, no decimals. */
function formatPriceLabel(amountCents: number): string {
  return `€${(amountCents / 100).toFixed(amountCents % 100 === 0 ? 0 : 2)}`;
}

/** Slugs of courts that belong to the given collection, per the membership map. */
function courtSlugsInCollection(collectionSlug: string): Set<string> {
  return new Set(
    COLLECTION_COURTS.filter((link) => link.collectionSlug === collectionSlug).map(
      (link) => link.courtSlug,
    ),
  );
}

/** Map a court's locked/featured fields to the pin's display state. */
function pinState(court: MockCourt): MapPinDTO['state'] {
  if (court.isLocked) return 'locked';
  if (court.isFeatured) return 'featured';
  return 'open';
}

export class MockCourtRepository implements CourtRepository {
  // Only published courts are ever exposed (matches what the API will return).
  private readonly courts: MockCourt[] = COURTS.filter((c) => c.status === 'published');

  async list(filter: CourtFilter = {}): Promise<CourtSummaryDTO[]> {
    const collectionMembers = filter.collection
      ? courtSlugsInCollection(filter.collection)
      : null;

    const q = filter.q?.trim().toLowerCase();

    let result = this.courts.filter((court) => {
      if (filter.country && court.country !== filter.country) return false;
      if (filter.region && court.region !== filter.region) return false;
      if (collectionMembers && !collectionMembers.has(court.slug)) return false;
      if (filter.surface && court.surface !== filter.surface) return false;
      if (filter.access && court.access !== filter.access) return false;
      if (filter.indoorOutdoor && court.indoorOutdoor !== filter.indoorOutdoor) return false;
      if (filter.scenic !== undefined && court.isScenic !== filter.scenic) return false;
      if (filter.featured !== undefined && court.isFeatured !== filter.featured) return false;
      // TASK_85 — unknown slug yields an empty list, matching the API.
      if (filter.edition && editionSlugForCountry(court.country) !== filter.edition) return false;
      if (q && !this.matchesQuery(court, q)) return false;
      return true;
    });

    // TASK_85 — `sort: 'free_first'` moves unlocked courts before locked ones,
    // stable within each group (mirrors the API's `isLocked asc, seedOrder asc`
    // — this array is already in seedOrder, so a stable sort preserves it).
    if (filter.sort === 'free_first') {
      result = [...result].sort((a, b) => Number(a.isLocked) - Number(b.isLocked));
    }

    if (filter.limit !== undefined) {
      result = result.slice(0, filter.limit);
    }

    return result.map(toSummary);
  }

  async getBySlug(slug: string): Promise<CourtDTO | null> {
    const court = this.courts.find((c) => c.slug === slug);
    if (!court) return null;
    // Phase 1 has no entitlement gating (Phase 4) — return the full detail incl.
    // exact lat/lng. The Phase-2 HTTP repo is where coordinate masking is enforced
    // server-side; the mock intentionally does not blur here.
    return {
      ...toSummary(court),
      blurb: court.blurb,
      images: court.images,
      status: court.status,
      lat: court.lat,
      lng: court.lng,
    };
  }

  async search(query: string): Promise<CourtSummaryDTO[]> {
    return this.list({ q: query });
  }

  async getMapPins(_bbox?: BBox, _zoom?: number): Promise<MapPinDTO[]> {
    // `bbox` is intentionally ignored (no-PostGIS, Risk #1); the stylized canvas
    // positions pins from each court's `mapCoords`, never from lat/lng. `zoom`
    // would select a hierarchy tier in a real clustering pass — for the 12-court
    // Phase-1 dataset every court is its own pin.
    return this.courts.map((court) => ({
      courtId: court.id,
      slug: court.slug,
      mapCoords: court.mapCoords,
      state: pinState(court),
      editionSlug: editionSlugForCountry(court.country),
    }));
  }

  async getRelated(courtId: string, limit = 4): Promise<CourtSummaryDTO[]> {
    const court = this.courts.find((c) => c.id === courtId);
    if (!court) return [];
    // Simple in-memory heuristic: same country first, then same surface, never the
    // court itself. Good enough for Phase-1 demos; the API may rank differently.
    const others = this.courts.filter((c) => c.id !== courtId);
    const scored = others
      .map((c) => ({
        court: c,
        score: (c.country === court.country ? 2 : 0) + (c.surface === court.surface ? 1 : 0),
      }))
      .sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => toSummary(s.court));
  }

  /**
   * Exact-location unlock (Feature 64). MOCK mode has NO auth and NO entitlement system
   * (Decision #11) — `DEFAULT_MOCK_USER` is "free" — so there is no "entitled viewer" to
   * unlock for. Returning `null` keeps mock behavior EXACTLY as before: the court page
   * calls this only for a LOCKED court, and `null` leaves it locked (paywall CTA), while
   * an unlocked court never triggers the call at all. This intentionally never surfaces
   * the mock court's exact `lat`/`lng` — mock mode requires no auth and shows no real
   * directions link. (An entitled mock path would need a mock membership seam that
   * Phase-1 deliberately omits; out of scope here.)
   */
  async getExactLocation(_slug: string): Promise<ExactLocationDTO | null> {
    return null;
  }

  /**
   * TASK_86 — GET /v1/editions mock mirror. `owned` is the mock's single global
   * "entitled or not" flag (same as `getExactLocation`'s header: `DEFAULT_MOCK_USER`
   * is always 'free', so this is always `false` today). `bundle` stays `null` here
   * because fewer than 2 fixture editions are `live` (the real rule requires ≥2) —
   * same condition the API applies, just never satisfied by this fixture set.
   */
  async listEditions(): Promise<EditionsResponseDTO> {
    const owned = DEFAULT_MOCK_USER.membership !== 'free';
    const editions: EditionDTO[] = MOCK_EDITIONS.map((edition) => {
      const editionCourts = this.courts.filter(
        (c) => editionSlugForCountry(c.country) === edition.slug,
      );
      const locked = owned ? 0 : editionCourts.filter((c) => c.isLocked).length;
      const firstFree = editionCourts.find((c) => !c.isLocked);
      return {
        id: edition.id,
        slug: edition.slug,
        name: edition.name,
        status: edition.status,
        sortOrder: edition.sortOrder,
        owned,
        purchasable: edition.status === 'live' && edition.priceCents !== null && !owned,
        price:
          edition.priceCents !== null
            ? { amountCents: edition.priceCents, currency: 'EUR', label: formatPriceLabel(edition.priceCents) }
            : null,
        courts: {
          total: editionCourts.length,
          open: editionCourts.length - locked,
          locked,
        },
        previewImageUrl: firstFree?.heroImageUrl ?? null,
        // TASK_96 — true only for a coming_soon edition the mock viewer joined.
        waitlisted: edition.status === 'coming_soon' && mockWaitlistedEditionIds.has(edition.id),
      };
    });
    return { editions, bundle: null };
  }

  /**
   * TASK_96 mock mirror of `POST /v1/editions/:slug/waitlist`. Mock mode has no
   * auth/session (Decision #11 — see `getExactLocation`'s header), so there is
   * no real per-user email to record; this only tracks "joined or not" for the
   * single mock viewer. Unknown slug / non-`coming_soon` edition throws, same
   * shape of failure the HTTP repo surfaces as `HttpError` (404/409).
   */
  async joinEditionWaitlist(slug: string): Promise<EditionWaitlistJoinDTO> {
    const edition = MOCK_EDITIONS.find((e) => e.slug === slug);
    if (!edition) {
      throw new Error(`Edition "${slug}" not found.`);
    }
    if (edition.status !== 'coming_soon') {
      throw new Error('This map is already available.');
    }
    mockWaitlistedEditionIds.add(edition.id);
    return { joined: true };
  }

  /** TASK_96 mock mirror of `DELETE /v1/editions/:slug/waitlist`. Idempotent. */
  async leaveEditionWaitlist(slug: string): Promise<EditionWaitlistJoinDTO> {
    const edition = MOCK_EDITIONS.find((e) => e.slug === slug);
    if (edition) {
      mockWaitlistedEditionIds.delete(edition.id);
    }
    return { joined: false };
  }

  private matchesQuery(court: MockCourt, q: string): boolean {
    return (
      court.name.toLowerCase().includes(q) ||
      court.country.toLowerCase().includes(q) ||
      court.region.toLowerCase().includes(q) ||
      court.setting.toLowerCase().includes(q)
    );
  }
}
