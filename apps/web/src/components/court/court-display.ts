// Locked-court PRESENTATION rules (Feature 74; relocated to `components/court/` in
// Task 25 once callers beyond Home needed it — see below).
//
// The prototype renders a locked court as "Premium Court" / "Unlock to reveal location"
// (design_v2_stripped.html:456, 553–559). This module is the ONE place that rule lives,
// so no card/row/marker across the app can drift apart on what "locked" looks like.
//
// THIS IS PRESENTATION, NOT A GATE. `GET /v1/courts` serves `name`, `country` and
// `region` to everyone, deliberately — the public court pages are indexable and the
// masking here is a teaser treatment, not a security boundary. The real gate is the
// exact `lat`/`lng`, which is server-side (`GET /v1/me/courts/:slug/exact-location`,
// entitlement-checked) and is untouched by this feature. So:
//   • the mask is derived from `isLocked`, a field the summary DTO already carries;
//   • no client-side entitlement check is invented here;
//   • the exact-location endpoint is never called from any of this module's callers.
// A court's real name still reaches the browser in the payload (it always did) and the
// court's own public page still shows it. Nothing is being hidden that was not already
// public.
//
// PER-VIEWER ACCESS (Task 26, re-sourced in TASK_88): `isLocked` alone is CONTENT
// classification, not a per-viewer signal — every caller of `GET /v1/courts` gets the
// same `isLocked` value regardless of who's asking. Task 25 masked purely off
// `isLocked`, which meant even an entitled viewer saw "Premium Court" everywhere except
// a court's own detail page (the one surface that checked real per-viewer access via the
// exact-location endpoint). TASK_88 fixes that by moving the per-viewer signal onto the
// court itself: `CourtSummaryDTO.viewerHasAccess` is now computed server-side, per
// request, per court (edition ownership — see `canOpenCourt` on the API), so this module
// no longer takes a separate boolean parameter at all — it reads the court's own field.
// A caller that used to forget to pass the old parameter got the safe masked default;
// now there is nothing to forget to pass.

import type { CourtSummaryDTO } from '@tennis/contracts';

/** The masked-or-real strings a card/row/marker renders for one court. */
export interface CourtDisplay {
  /** Court name, or the locked placeholder. */
  readonly name: string;
  /** "Country · Region", or the locked placeholder. */
  readonly location: string;
  /**
   * Whether this is premium CONTENT (`court.isLocked`) — drives the "Premium"
   * badge/ribbon callers render over the photo. Deliberately UNAFFECTED by the
   * viewer's own access: it keeps meaning "this is one of our premium courts," which a
   * viewer who owns this court's map may still reasonably want to see (an
   * acknowledgment of what their purchase unlocks), not "this is masked for you." Only
   * `name`/`location` above are gated by viewer access.
   */
  readonly locked: boolean;
  /**
   * Whether this court is masked FOR THIS VIEWER (`court.isLocked &&
   * !court.viewerHasAccess`, Task 56 — v3's `CourtCard`). Unlike `locked` above, this
   * DOES fold in the viewer's own access: it answers "should this card show the Premium
   * badge / placeholder text / no chips," not "is this premium content." Drive all
   * per-viewer masking decisions (badge vs. surface chip, placeholder copy, whether
   * chips render) off this field, never off `locked` directly.
   */
  readonly masked: boolean;
}

/** The unmasked "Country · Region" line — the location format every surface uses. */
export function courtLocation(court: CourtSummaryDTO): string {
  return [court.country, court.region].filter(Boolean).join(' · ');
}

/**
 * Resolve what to display for one court, applying the locked mask.
 *
 * `court.viewerHasAccess` (TASK_88) determines whether the mask actually applies: a
 * locked court masks when the viewer does not have access to its edition, and shows
 * real strings when they do. `locked` in the returned `CourtDisplay` stays the CONTENT
 * flag (`court.isLocked`) regardless — see the file header and `CourtDisplay.locked`'s
 * own doc comment.
 */
export function courtDisplay(court: CourtSummaryDTO): CourtDisplay {
  const mask = court.isLocked && !court.viewerHasAccess;
  return {
    name: mask ? 'Premium Court' : court.name,
    location: mask ? 'Unlock to reveal location' : courtLocation(court),
    locked: court.isLocked,
    masked: mask,
  };
}

/**
 * The court's location/experience tag — its first `CourtTag`, if it has one — as a
 * single-element array (or empty). Kept as an array, not a plain string | undefined, so
 * every render site's existing `.map()` over this value keeps working unchanged; only the
 * SOURCE fields changed (Task 35 correction: card shows location only, not surface/access).
 * NEVER masked — see the file header and `CourtSummarySchema`'s own doc comment: tags are
 * always-public descriptive metadata, not part of the name/location teaser gate.
 */
export function courtCategoryTags(court: CourtSummaryDTO): string[] {
  return court.tags[0] ? [court.tags[0]] : [];
}

/**
 * Card chip labels for the shared v3 `CourtCard` (Task 56): experience tags, then
 * access, then "Scenic" — the card renders `.slice(0, 3)` of this. NEVER masked (see the
 * file header): tags/access/scenic are always-public descriptive metadata, distinct from
 * `courtCategoryTags`, which stays in place for Home's existing callers.
 */
export function courtCardLabels(court: CourtSummaryDTO): string[] {
  return [...court.tags, court.access, ...(court.isScenic ? ['Scenic'] : [])];
}

/**
 * The one "access" tag a court card/row shows (TASK_93 item 6): `'free'` for a free
 * court, `'premium'` when masked for this viewer, or `null` for a premium court the
 * viewer already owns — a buyer never sees a PREMIUM badge on a court they can open.
 * Driven by the same `courtDisplay(...).masked` rule every other per-viewer mask uses.
 */
export type CourtAccessTag = 'free' | 'premium' | null;

export function courtAccessTag(court: CourtSummaryDTO): CourtAccessTag {
  if (!court.isLocked) return 'free';
  return courtDisplay(court).masked ? 'premium' : null;
}

/**
 * The lock-mark glyph a court card/row shows bottom-right (TASK_95 item 8): a closed
 * lock for a court masked for this viewer, an open lock for a premium court the viewer
 * already owns, or `null` for a free court (no mark at all). Distinct from
 * `courtAccessTag` above — that tag's FREE/PREMIUM/none rules are UNCHANGED by this; this
 * is a second, independent indicator, not a replacement.
 */
export type CourtLockState = 'locked' | 'unlocked' | null;

export function courtLockState(court: CourtSummaryDTO): CourtLockState {
  if (!court.isLocked) return null;
  return court.viewerHasAccess ? 'unlocked' : 'locked';
}
