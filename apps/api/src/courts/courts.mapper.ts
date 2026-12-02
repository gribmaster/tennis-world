import { Prisma } from '@prisma/client';
import type {
  CourtDTO,
  CourtImageDTO,
  CourtSummaryDTO,
  ExactLocationDTO,
  MapPinDTO,
} from '@tennis/contracts';
import { canOpenCourt, type EditionAccess } from '../entitlements/edition-access';
import { orderCourtTags } from './court-tags';

// ─────────────────────────────────────────────────────────────────────────────
// Court mappers + PUBLIC Prisma selects (intake §4 masking; prompt tasks 7, 8).
//
// COORDINATE MASKING — the strongest guarantee is "you can't leak what you didn't
// fetch". Each public select below DELIBERATELY OMITS `Court.lat`/`Court.lng`.
// Because Prisma types a `select`-ed row to exactly the selected fields, the
// payload types (`SummaryRow`, `DetailRow`, `MapRow`) literally have no `lat`/
// `lng` properties — so the mappers are STRUCTURALLY INCAPABLE of attaching exact
// coordinates. If a future feature needs exact geo it MUST add a separate private
// select; it must never widen these public ones (see the `satisfies` guards).
//
// The mappers always include the decorative `mapCoords` ([mapX, mapY] — screen %,
// never geo, Risk #17). The detail mapper (CourtDTO) leaves `lat`/`lng` undefined
// in Phase 2 (no entitlement system yet → every request is non-entitled).
//
// APPROX-GEO REDACTION (TASK_72, widened by TASK_86) — `approxLat`/`approxLng` are
// always-public ONLY for an unlocked court. For `court.isLocked`, they are withheld
// from a viewer who cannot OPEN this specific court (`canOpenCourt`, edition-access.ts):
// not sent as `null`/`0`, the keys are simply ABSENT from the response.
// `redactCourtGeo` is the ONE function that applies this rule, and
// `toCourtSummaryDTO`/`toCourtDTO` take `access: EditionAccess` as a REQUIRED
// parameter (not optional, not a separate post-processing step) specifically so a
// new producer cannot compile without deciding what to pass — see each call site
// (`courts.service.ts`, `me/saved-courts.service.ts`, `me/collections.mapper.ts`).
// `viewerHasAccess` (TASK_86, `CourtSummaryDTO`/`CourtDTO`) is `canOpenCourt`'s
// result, always present (= the mask boolean's negation on a locked court; always
// true on an unlocked one).
// ─────────────────────────────────────────────────────────────────────────────

// ── Public selects (lat/lng intentionally absent) ────────────────────────────

/**
 * Summary/list/map-card read. Joins `country`/`region` only to flatten their
 * `name` back to the denormalized string the DTO/mock expects. NO lat/lng.
 */
export const courtSummarySelect = {
  id: true,
  slug: true,
  name: true,
  // TASK_85 — the court's country also carries its Edition's slug (always
  // present: every Country belongs to exactly one Edition). Never selects
  // `edition.stripePriceId`/anything else admin-only — just the public slug.
  // TASK_86 — `country.editionId` (the denormalized FK scalar, not a joined
  // field) is ALSO selected: `canOpenCourt` needs the edition's id (not its
  // slug) to check against `EditionAccess.editionIds`. Never exposed on the
  // DTO itself — only consumed by the mapper to compute `viewerHasAccess`.
  country: {
    select: { name: true, editionId: true, edition: { select: { slug: true } } },
  },
  region: { select: { name: true } },
  surface: true,
  setting: true,
  access: true,
  indoorOutdoor: true,
  isScenic: true,
  isFeatured: true,
  isLocked: true,
  // Public "Experience" tags (Feature 72) — descriptive metadata, never geo.
  tags: true,
  approxLat: true,
  approxLng: true,
  mapX: true,
  mapY: true,
  // Hero image only — the summary's `heroImageUrl`. (Full gallery is detail-only.)
  images: {
    where: { isHero: true },
    select: { url: true },
    orderBy: { sortOrder: 'asc' },
    take: 1,
  },
} satisfies Prisma.CourtSelect;

/** Detail read = summary fields + blurb/status + the full ordered image gallery. */
export const courtDetailSelect = {
  ...courtSummarySelect,
  blurb: true,
  status: true,
  images: {
    select: { url: true, alt: true, isHero: true, sortOrder: true },
    orderBy: { sortOrder: 'asc' },
  },
} satisfies Prisma.CourtSelect;

/** Map-pin read — only what `MapPinDTO` needs. No geo, no image. */
export const mapPinSelect = {
  id: true,
  slug: true,
  mapX: true,
  mapY: true,
  isFeatured: true,
  isLocked: true,
  // TASK_85 — needed for `MapPinDTO.editionSlug`; no other country field.
  country: { select: { edition: { select: { slug: true } } } },
} satisfies Prisma.CourtSelect;

// ── PRIVATE exact-location select (Feature 63 — the ONE select that reads coords) ─
//
// This is the SINGLE place exact `lat`/`lng` are ever fetched. It is used ONLY by the
// protected, entitlement-gated `GET /v1/me/courts/:slug/exact-location` handler — NEVER
// by any public read (the public selects above stay structurally incapable of leaking
// coords, intake §4.6). Selects only what `ExactLocationDTO` needs plus `status` (the
// handler resolves a PUBLISHED court → 404 otherwise, mirroring the public reads). It
// deliberately does NOT spread `courtSummarySelect` so it can never accidentally widen
// the public surface — and the public selects can never accidentally inherit coords.
export const courtExactLocationSelect = {
  id: true,
  slug: true,
  status: true,
  isLocked: true,
  lat: true,
  lng: true,
  mapLinkUrl: true,
  // TASK_86 — needed for the gate's `canOpenCourt` check; never on `ExactLocationDTO`.
  country: { select: { editionId: true } },
} satisfies Prisma.CourtSelect;

// ── Row payload types (derived from the selects → cannot contain lat/lng) ─────

export type CourtSummaryRow = Prisma.CourtGetPayload<{ select: typeof courtSummarySelect }>;
export type CourtDetailRow = Prisma.CourtGetPayload<{ select: typeof courtDetailSelect }>;
export type MapPinRow = Prisma.CourtGetPayload<{ select: typeof mapPinSelect }>;
export type CourtExactLocationRow = Prisma.CourtGetPayload<{
  select: typeof courtExactLocationSelect;
}>;

// ── Mappers (typed to the contract DTOs) ──────────────────────────────────────

/** Hero URL = the (single) hero-image row's url, or '' if a court has none. */
function heroUrl(images: { url: string }[]): string {
  return images[0]?.url ?? '';
}

export function toCourtSummaryDTO(
  row: CourtSummaryRow,
  access: EditionAccess,
): CourtSummaryDTO {
  const viewerHasAccess = canOpenCourt(access, {
    isLocked: row.isLocked,
    editionId: row.country.editionId,
  });
  // Typed explicitly (rather than inlined into redactCourtGeo's generic call) so
  // `mapCoords` is checked against the contract's `[number, number]` tuple here —
  // a generic call site would otherwise widen the two-element array literal to
  // `number[]` before inference ever sees the tuple.
  const dto: CourtSummaryDTO = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    country: row.country.name,
    region: row.region.name,
    surface: row.surface,
    setting: row.setting,
    access: row.access,
    indoorOutdoor: row.indoorOutdoor,
    isScenic: row.isScenic,
    isFeatured: row.isFeatured,
    isLocked: row.isLocked,
    editionSlug: row.country.edition.slug,
    // TASK_86 — `canOpenCourt`'s result: whether THIS viewer can open THIS
    // court. `isLocked` keeps meaning "premium court" (static); this is the
    // per-viewer answer.
    viewerHasAccess,
    tags: orderCourtTags(row.tags),
    heroImageUrl: heroUrl(row.images),
    mapCoords: [row.mapX, row.mapY],
    // Exact lat/lng are never selected; approx geo is redacted below when locked.
    approxLat: row.approxLat,
    approxLng: row.approxLng,
  };
  return redactCourtGeo(dto, viewerHasAccess);
}

/**
 * TASK_72 (widened by TASK_86) — the one place `approxLat`/`approxLng` are
 * withheld. For `dto.isLocked && !viewerHasAccess`, the two keys are OMITTED
 * from the returned object entirely (not set to `undefined`/`null` — genuinely
 * absent, so a recursive key scan of the serialized JSON finds nothing). Every
 * other field is untouched. Unlocked courts, and courts the viewer can open,
 * always keep both keys. `viewerHasAccess` is `canOpenCourt`'s result, already
 * computed by the caller — this function never re-derives it.
 */
function redactCourtGeo<T extends { isLocked: boolean; approxLat?: number; approxLng?: number }>(
  dto: T,
  viewerHasAccess: boolean,
): T {
  if (!dto.isLocked || viewerHasAccess) return dto;
  const { approxLat: _approxLat, approxLng: _approxLng, ...rest } = dto;
  return rest as T;
}

function toCourtImageDTO(img: {
  url: string;
  alt: string | null;
  isHero: boolean;
  sortOrder: number;
}): CourtImageDTO {
  return {
    url: img.url,
    // `alt` is optional on the wire — omit the key entirely when null.
    ...(img.alt !== null ? { alt: img.alt } : {}),
    isHero: img.isHero,
    sortOrder: img.sortOrder,
  };
}

export function toCourtDTO(row: CourtDetailRow, access: EditionAccess): CourtDTO {
  const images = row.images;
  const hero = images.find((i) => i.isHero);
  const viewerHasAccess = canOpenCourt(access, {
    isLocked: row.isLocked,
    editionId: row.country.editionId,
  });
  // Typed explicitly for the same tuple-inference reason as toCourtSummaryDTO above.
  const dto: CourtDTO = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    country: row.country.name,
    region: row.region.name,
    surface: row.surface,
    setting: row.setting,
    access: row.access,
    indoorOutdoor: row.indoorOutdoor,
    isScenic: row.isScenic,
    isFeatured: row.isFeatured,
    isLocked: row.isLocked,
    editionSlug: row.country.edition.slug,
    viewerHasAccess,
    tags: orderCourtTags(row.tags),
    heroImageUrl: hero?.url ?? '',
    mapCoords: [row.mapX, row.mapY],
    approxLat: row.approxLat,
    approxLng: row.approxLng,
    blurb: row.blurb,
    images: images.map(toCourtImageDTO),
    status: row.status,
    // Exact lat/lng are intentionally OMITTED in Phase 2 (no entitlement gating).
    // They are not even selected from the DB, so there is nothing to attach.
  };
  return redactCourtGeo(dto, viewerHasAccess);
}

/** locked > featured > open (matches the mock `pinState`). */
function pinState(row: MapPinRow): MapPinDTO['state'] {
  if (row.isLocked) return 'locked';
  if (row.isFeatured) return 'featured';
  return 'open';
}

/**
 * TASK_86 — `MapPinDTO` deliberately has NO `viewerHasAccess` field. The service
 * (`CourtsService.getMapPins`) already EXCLUDES a locked court's pin from the
 * query entirely when the viewer cannot open it — so every pin this mapper ever
 * sees is one the viewer can already open, and the field would always read
 * `true`. Adding it would be a dead, always-true key; see the TASK_86 report.
 */
export function toMapPinDTO(row: MapPinRow): MapPinDTO {
  return {
    courtId: row.id,
    slug: row.slug,
    mapCoords: [row.mapX, row.mapY],
    state: pinState(row),
    editionSlug: row.country.edition.slug,
  };
}

/**
 * Build the entitled-viewer exact-location payload (Feature 63). The ONLY mapper that
 * carries exact `lat`/`lng` — fed exclusively by `courtExactLocationSelect` from the
 * protected handler. `directionsUrl` prefers the court's own original Google Maps link
 * (`mapLinkUrl`, imported verbatim from content/<folder>/info.txt's "map link:") so the
 * entitled viewer opens the SAME link the content author supplied — never a different,
 * server-generated place link. Falls back to a coordinate-derived deep link only for
 * courts with no stored `mapLinkUrl` (e.g. older seeded/mock courts predating this field).
 */
export function toExactLocationDTO(row: CourtExactLocationRow): ExactLocationDTO {
  return {
    courtId: row.id,
    slug: row.slug,
    lat: row.lat,
    lng: row.lng,
    directionsUrl:
      row.mapLinkUrl ?? `https://www.google.com/maps/dir/?api=1&destination=${row.lat},${row.lng}`,
  };
}
