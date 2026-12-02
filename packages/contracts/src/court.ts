import { z } from 'zod';
import { AccessType, CourtStatus, CourtTag, IndoorOutdoor, Surface } from './enums';

// ─────────────────────────────────────────────────────────────────────────────
// Court DTOs (Architecture Plan §2, §3).
//
// Two coordinate concerns are kept strictly separate (Architecture Plan §9 Risk
// #17): `mapCoords` is the [x%, y%] screen position for the stylized Phase-1 map
// canvas and is NEVER a geographic location. `lat`/`lng` (exact) and
// `approxLat`/`approxLng` (~10km offset) are real-geo and back the server-side
// coordinate-masking boundary. Exact lat/lng are OPTIONAL on the wire because they
// are omitted for non-entitled requests (Phase 4). `approxLat`/`approxLng` are ALSO
// optional (TASK_72) — present for an unlocked court for every viewer, and for a
// locked (`isLocked`) court only when the viewer carries an active entitlement;
// absent entirely (not `null`, not `0`) for a locked court viewed by a guest or free
// account. `mapCoords` is unaffected and always present.
// ─────────────────────────────────────────────────────────────────────────────

/** [x%, y%] position on the stylized map canvas. Not geographic. */
export const MapCoordsSchema = z.tuple([z.number(), z.number()]);
export type MapCoords = z.infer<typeof MapCoordsSchema>;

export const CourtImageSchema = z.object({
  url: z.string(),
  alt: z.string().optional(),
  isHero: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});
export type CourtImageDTO = z.infer<typeof CourtImageSchema>;

/** Lightweight shape for list/map/card views. */
export const CourtSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  country: z.string(),
  region: z.string(),
  surface: Surface,
  setting: z.string(),
  access: AccessType,
  indoorOutdoor: IndoorOutdoor,
  isScenic: z.boolean(),
  isFeatured: z.boolean(),
  isLocked: z.boolean(),
  /** The regional map ("edition") this court's country belongs to (TASK_85),
   *  e.g. `'europe'`. Always present — every Country has exactly one Edition. */
  editionSlug: z.string(),
  /**
   * TASK_86 — whether THIS VIEWER can open THIS court (`canOpenCourt`):
   * `!isLocked || <viewer owns this court's edition>`. `isLocked` keeps meaning
   * "premium court" (a static, viewer-independent fact); this is the per-viewer
   * answer layered on top of it. Always present.
   */
  viewerHasAccess: z.boolean(),
  // Closed "Experience" vocabulary (see `CourtTag` in enums.ts). Lives on the
  // SUMMARY because cards and filter chips need it, not only the detail page;
  // `CourtSchema` inherits it. Always public, always present (possibly empty) —
  // this is descriptive metadata and is deliberately NOT location data, so it has
  // nothing to do with the entitlement-gated exact-location boundary.
  // Always emitted in canonical vocabulary order (`orderCourtTags`).
  tags: z.array(CourtTag),
  heroImageUrl: z.string(),
  mapCoords: MapCoordsSchema,
  // Approximate geo — OPTIONAL (TASK_72): omitted for a locked court viewed by a
  // non-entitled viewer (see redactCourtGeo on the API). Exact lat/lng are not part
  // of the summary at all.
  approxLat: z.number().optional(),
  approxLng: z.number().optional(),
});
export type CourtSummaryDTO = z.infer<typeof CourtSummarySchema>;

/** Full detail shape for the court page. */
export const CourtSchema = CourtSummarySchema.extend({
  blurb: z.string(),
  images: z.array(CourtImageSchema),
  status: CourtStatus,
  // Exact coordinates — omitted for non-entitled requests (Phase 4 gating).
  lat: z.number().optional(),
  lng: z.number().optional(),
});
export type CourtDTO = z.infer<typeof CourtSchema>;

/**
 * Map pin payload — country/region-grouped, no PostGIS (Risk #1). Deliberately
 * has NO `viewerHasAccess` (TASK_86): the API already excludes a locked court's
 * pin from the response entirely when the viewer can't open it, so every pin
 * here is one the viewer can already open — the field would always read `true`.
 */
export const MapPinSchema = z.object({
  courtId: z.string(),
  slug: z.string(),
  mapCoords: MapCoordsSchema,
  state: z.enum(['open', 'locked', 'featured']),
  /** Same TASK_85 edition slug as `CourtSummaryDTO.editionSlug`. */
  editionSlug: z.string(),
});
export type MapPinDTO = z.infer<typeof MapPinSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Phase-5 groundwork (Feature 61) — exact-location response shape. SHAPE ONLY: no
// endpoint, no select, no mapper is added here (the protected
// `GET /v1/me/courts/:slug/exact-location` endpoint is Feature 63, intake §4).
//
// This is the ONLY DTO that ever carries exact `lat`/`lng`, and only the future
// entitled, authenticated path populates it — the public court selects/mappers stay
// structurally incapable of leaking coords (intake §4.6). `directionsUrl` is built
// SERVER-side from the exact coords so the masking boundary stays server-owned and
// the client never assembles a maps link itself.
// ─────────────────────────────────────────────────────────────────────────────

/** Exact coordinates + a ready-to-open directions deep link for an entitled viewer. */
export const ExactLocationSchema = z.object({
  courtId: z.string(),
  slug: z.string(),
  lat: z.number(),
  lng: z.number(),
  /** e.g. https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng> */
  directionsUrl: z.string(),
});
export type ExactLocationDTO = z.infer<typeof ExactLocationSchema>;
