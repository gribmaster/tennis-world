import type { ExactLocationDTO } from '@tennis/contracts';
import { CourtMap, type MapMarker } from '@/features/map';
import { PaywallTrigger } from '@/features/paywall';

// CourtDetailLocationPreview — the location block on Court Detail (Feature 11 §2),
// restyled for the v2 redesign (Feature 78). Its map engine moved off Leaflet to Google
// Maps in Feature 88 (`docs/MAP_PROVIDER_DECISION.md` §0) — see that change's §6.1 for
// why the LOCKED state below no longer mounts a live map at all.
//
// COORDINATE SAFETY (Architecture Plan §9 Risk #17) — two strictly separate paths, both
// UNCHANGED by the redesign or the map-engine migration:
//   • LOCKED / free viewer: NO live map is mounted at all (Feature 88 §6.1 — a real
//     Google map here would be a billable load for a screen with zero markers that
//     nobody can read, and blurring it would obscure Google's required attribution/logo,
//     a Maps Platform Terms violation). A non-Google decorative placeholder (a static
//     tonal gradient, no coordinates, no third-party request) sits behind the lock glyph
//     + Unlock CTA instead — visually the same soft blurred backdrop as before. No
//     coordinate, exact or approximate, reaches this state's DOM or any network request.
//   • ENTITLED viewer: `exactLocation` (from the PROTECTED
//     `GET /v1/me/courts/:slug/exact-location` endpoint — an authenticated, premium
//     read, never a public one) supplies the exact `lat`/`lng` for a single precise
//     marker, plus the server-built `directionsUrl` for the real directions link. The
//     component NEVER assembles a maps URL from coordinates itself, and never passes an
//     exact coordinate to any Google API call other than this single marker's position.
//
// `locked` and `exactLocation` are computed once at the page level (Feature 64); the
// component never derives its own lock state.
//
// LAYOUT VARIANTS (Feature 78, resized by TASK_59, locked reading simplified by
// TASK_93 item 12). The redesigns changed only the ARRANGEMENT, never the coordinate
// branching above:
//   • `variant="v2"`, UNLOCKED — the two-column arrangement both v3 prototypes draw
//     (mobile `CourtDetailScreen` ~line 745, desktop ~line 571): an equal-width map box
//     on the left (100px tall mobile, 140px desktop — TASK_59), the "Country · Region"
//     line in the right column. TASK_93 item 13 removed the duplicate "Open in Maps"
//     button that used to sit under that line — the action row/bar's "Route" control is
//     now the one directions CTA for this screen. TASK_95 item 7: the map box itself is
//     now the SAME action — the whole tile is wrapped in an `<a href={directionsUrl}>`
//     (the identical server-built link the Route button uses, never re-derived from
//     coordinates) when one is available, and the map is rendered `interactive={false}`
//     so a tap always reaches the anchor instead of being swallowed by map gestures. No
//     `directionsUrl` (e.g. mock mode) ⇒ the tile stays a plain, non-link `<div>`.
//   • `variant="v2"`, LOCKED — TASK_93 item 12 collapsed the old two-column arrangement
//     (blurred map + "Address hidden" + a disabled "Unlock location" button) to ONE
//     plain grey tile (the same gradient/overlay recipe `MapPreviewPanel`'s guest state
//     uses) with a lock glyph and "Unlock to reveal" — no map, no address line, no
//     button. The dark unlock card that used to sit beside this block (Task 46) was
//     already moved out to `CourtDetailShell` (TASK_59) and has since been REMOVED
//     entirely from the locked page (TASK_93 item 12) — the one remaining CTA is the
//     footer/bar's primary button.
//   • `variant="rail"` — the original single-column block (eyebrow, 16/9 map, directions
//     button underneath). No longer used by Court Detail; kept because it is the component's
//     default and its locked branch carries its own paywall CTA.
//
// NO STREET ADDRESS. The prototype prints `court.address` (line 1108) — an invented field.
// The real data model has no `address`, and this feature does not add one (brief §6), so
// the right column shows the country · region line the rest of the app uses. A fabricated
// address next to a paywall would be worse than none.

function LockGlyph() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function ArrowGlyph() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function PinGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

/**
 * The LOCKED state's map-shaped backdrop (Feature 88 §6.1) — a static tonal gradient, the
 * same restrained panel `CourtMap`'s own loading state uses. NOT a map: no tiles, no
 * markers, no coordinate, no third-party request. Mounting a live Google map here just to
 * blur it would be a billable load for a screen with zero markers that conveys nothing
 * (nobody can read a blurred map), and blurring it would obscure Google's required
 * attribution/logo — a Maps Platform Terms violation. This keeps the same soft blurred
 * backdrop look the lock glyph + CTA sit on top of, without mounting anything Google.
 */
function LockedMapPlaceholder() {
  return (
    <div
      aria-hidden
      className="h-full w-full bg-gradient-to-b from-[#eef0ea] to-[#d9dcd2]"
    />
  );
}

export interface CourtDetailLocationPreviewProps {
  /** Whether the exact location is locked. Computed at the page level — see Feature 64. */
  locked: boolean;
  /** Court name — the marker's accessible label. */
  courtName: string;
  /**
   * Approximate latitude — centers the (locked or fallback) map. OPTIONAL (TASK_72):
   * absent for a locked court viewed by a non-entitled viewer (the API withholds it
   * entirely). The component never fabricates a position when it's missing — see
   * the `marker` computation below.
   */
  approxLat?: number;
  /** Approximate longitude — see `approxLat`. */
  approxLng?: number;
  /**
   * The court's public hero photo (Task 20) — threaded into the single marker this
   * component builds by hand so its pin matches every other map surface's photo-pin
   * treatment. `page.tsx` already has `court.heroImageUrl` in scope at both call sites.
   */
  heroImageUrl: string;
  /**
   * Protected exact-location payload for an ENTITLED viewer (Feature 63/64): exact
   * `lat`/`lng` (precise marker) + server-built `directionsUrl` (Get Directions).
   * `null` when locked, in mock mode, or for an unlocked court with no fetch — the
   * map then centers on the approximate geo and Get Directions falls back to inert.
   */
  exactLocation: ExactLocationDTO | null;
  /**
   * Layout only — see the header note. `"rail"` is the pre-Feature-78 single-column
   * block (the locked page keeps it); `"v2"` is the redesigned two-column block.
   */
  variant?: 'rail' | 'v2';
  /**
   * The court's public "Country · Region" line, shown beside the map in the `v2`
   * variant in place of the prototype's invented street address. Not a coordinate.
   */
  locationLine?: string;
}

export function CourtDetailLocationPreview({
  locked,
  courtName,
  approxLat,
  approxLng,
  exactLocation,
  variant = 'rail',
  locationLine,
  heroImageUrl,
}: CourtDetailLocationPreviewProps) {
  const entitled = !locked && exactLocation !== null;
  const hasApprox = approxLat !== undefined && approxLng !== undefined;
  // TASK_95 item 7: the v2 unlocked map tile becomes the directions link whenever the
  // server supplied one — the SAME link the Route button uses, never built from
  // coordinates here. Missing (mock mode, or no mapLinkUrl on the court) ⇒ no link.
  const directionsUrl = exactLocation?.directionsUrl ?? null;

  // The single marker to plot. Entitled → the EXACT point (premium, protected read).
  // Otherwise → the APPROXIMATE point, when there is one (TASK_72: a locked court for
  // a non-entitled viewer never has one — the API withholds it). Locked state renders
  // no marker at all (the map sits blurred behind the CTA); an unlocked court with no
  // approx geo (should not happen in practice — see the prop doc) falls back to the
  // same "no marker" rendering as locked, below, rather than plotting a fabricated
  // point.
  const marker: MapMarker | null = locked
    ? null
    : entitled
      ? {
          id: exactLocation.courtId,
          slug: exactLocation.slug,
          name: courtName,
          lat: exactLocation.lat,
          lng: exactLocation.lng,
          state: 'exact',
          heroImageUrl,
        }
      : hasApprox
        ? {
            id: 'approx',
            slug: '',
            name: courtName,
            lat: approxLat,
            lng: approxLng,
            state: 'featured',
            heroImageUrl,
          }
        : null;

  // The v2 unlocked map box's content, shared between the linked and non-linked render
  // (TASK_95 item 7) — `interactive={false}` so no drag/zoom/scroll gesture can swallow
  // the tap meant for the wrapping `<a>`.
  const mapTile = marker ? (
    // entitled → exact marker; otherwise → approximate marker.
    <CourtMap
      markers={[marker]}
      center={[marker.lat, marker.lng]}
      zoom={entitled ? 17 : 6}
      interactive={false}
      className="h-full w-full"
    />
  ) : (
    <div className="relative h-full w-full">
      {/* No live map — see LockedMapPlaceholder above (Feature 88 §6.1). Covers
          (TASK_72) the edge case of an unlocked court with no approx geo at all — same
          neutral backdrop, no lock iconography, since that court isn't actually
          locked. */}
      <div aria-hidden className="absolute inset-0 scale-105 blur-[6px]">
        <LockedMapPlaceholder />
      </div>
    </div>
  );

  // ── v2: the prototype's two-column Location block (TASK_59 resizes + simplifies it) ──
  if (variant === 'v2') {
    // LOCKED (TASK_93 item 12): the whole block collapses to one plain grey tile — the
    // SAME gradient/overlay recipe `MapPreviewPanel`'s guest state uses — with a lock
    // glyph and "Unlock to reveal". No Google map is loaded (unchanged from before: a
    // locked viewer never got a live map here either), no "Address hidden" line, and no
    // "Unlock location" button — the unlock card used to live beside this block
    // (`CourtDetailShell`'s `reviewOrUnlockCard`), which TASK_93 item 12 removed for the
    // locked page; the ONE remaining CTA is the footer/bar primary button.
    if (locked) {
      return (
        <div>
          <h2 className="mb-3 text-[16px] font-semibold text-ink md:mb-3.5 md:text-[17px]">
            Location
          </h2>
          <div className="relative h-[100px] w-full cursor-default overflow-hidden rounded-[10px] md:h-[140px] md:rounded-[14px]">
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-b from-[#eef0ea] to-[#d9dcd2]"
            />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bone/70 text-stone backdrop-blur-[16px]">
              <LockGlyph />
              <span className="text-[12px]">Unlock to reveal</span>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div>
        {/* Plain heading — the prototype's `<h2>Location</h2>` (both mobile and desktop
            `CourtDetailScreen`). */}
        <h2 className="mb-3 text-[16px] font-semibold text-ink md:mb-3.5 md:text-[17px]">
          Location
        </h2>

        {/* Two EQUAL columns at every size (`grid-cols-2` — the previous `md:flex
            md:flex-col` here was a bug: it stacked the map above the text at md+ instead
            of placing them side by side, as both prototypes draw). */}
        <div className="grid grid-cols-2 gap-2.5 md:gap-4">
          {/* Left: the map box. TASK_59: 100px tall mobile, 140px desktop. TASK_95 item 7:
              the whole tile becomes the directions link when one exists — the map itself
              is rendered non-interactive (no drag/zoom/scroll) so the tap lands on the
              anchor, not on a map gesture. */}
          <div className="h-[100px] overflow-hidden rounded-[10px] border border-hairline md:h-[140px] md:rounded-[14px]">
            {directionsUrl ? (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${courtName} in Google Maps`}
                className="block h-full w-full cursor-pointer"
              >
                {mapTile}
              </a>
            ) : (
              mapTile
            )}
          </div>

          {/* Right: the address line (TASK_93 item 13 removed the duplicate "Open in
              Maps" button that used to sit under it — "Route" in the action row/bar is
              now the one directions control; `directionsUrl` stays the only source of
              that link). */}
          <div className="flex flex-col justify-center">
            <div className="flex items-start gap-1.5 text-[11px] text-stone md:text-[13px]">
              <PinGlyph size={13} />
              {/* Country · region — NOT a street address; the model carries none. */}
              <span className="leading-[1.4] md:leading-[1.5]">{locationLine ?? ''}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── rail: the original single-column block, used by the LOCKED page (Feature 79) ─────
  return (
    <div>
      <p className="eyebrow mb-4 text-stone">Location</p>

      <div className="relative aspect-[16/9] overflow-hidden rounded-md border border-hairline">
        {marker ? (
          // Unlocked: entitled → exact marker; otherwise → approximate marker.
          <CourtMap
            markers={[marker]}
            center={[marker.lat, marker.lng]}
            zoom={entitled ? 17 : 6}
            interactive
            className="h-full w-full"
          />
        ) : (
          <>
            {/* No live map — see LockedMapPlaceholder above (Feature 88 §6.1). No
                coordinate, exact or approximate, is present in this state. Also
                covers (TASK_72) the non-locked edge case of no approx geo at all —
                same backdrop, no lock CTA, since that court isn't actually locked. */}
            <div aria-hidden className="absolute inset-0 scale-105 blur-[6px]">
              <LockedMapPlaceholder />
            </div>
            {locked ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bone/50 px-6 text-center text-graphite backdrop-blur-[2px]">
                <LockGlyph />
                <p className="body-m">Unlock to reveal exact location</p>
                {/* Opens the shared Paywall modal (presentational only — no Stripe here). */}
                <PaywallTrigger
                  source="court-detail-location"
                  className="btn btn-premium mt-1 !h-11 !px-5"
                >
                  Unlock Full Access
                </PaywallTrigger>
              </div>
            ) : null}
          </>
        )}
      </div>

      {!locked ? (
        exactLocation?.directionsUrl ? (
          // Entitled viewer: real server-built directions deep link, new tab.
          <a
            href={exactLocation.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary mt-3 inline-flex items-center gap-2"
          >
            Get Directions
            <ArrowGlyph />
          </a>
        ) : (
          // Unlocked court with no exact-location fetch, or mock mode — inert placeholder.
          <a href="#" className="btn btn-secondary mt-3 inline-flex items-center gap-2">
            Get Directions
            <ArrowGlyph />
          </a>
        )
      ) : null}
    </div>
  );
}
