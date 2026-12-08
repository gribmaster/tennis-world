import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/layout';
import { BackButton, PendingLink } from '@/components/navigation';
import { SurfaceChip } from '@/components/court/SurfaceChip';
import { PremiumBadge } from '@/components/court/PremiumBadge';
import { FreeBadge } from '@/components/court/FreeBadge';
import {
  CourtDetailLocationPreview,
  CourtDetailShell,
  CourtDetailTagStrip,
  CourtDetailDescription,
  CourtDetailBlurredDescription,
  CourtDetailNearbyStrip,
  CourtDetailReviewCard,
  buildCourtDetailMetadata,
  resolveCourtAccessState,
  type CourtAccessState,
} from '@/features/court-detail';
import { PaywallTrigger } from '@/features/paywall';
import type { CourtDTO, CourtSummaryDTO, ExactLocationDTO, UserCollectionDTO } from '@tennis/contracts';
import { repositories, AuthRequiredError } from '@/lib/repositories';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { getViewerAuthState } from '@/lib/session.server';
import { navViewerFrom, type Viewer } from '@/components/layout/nav-items';

// Court Detail page (`/courts/[slug]`) — the PRD's primary conversion surface and a
// required Phase-1 screen (Decision #15). Built from docs/FEATURE_11_COURT_DETAIL_LAYOUT.md,
// and rebuilt for the UNLOCKED reading to the v2 prototype in Feature 78.
//
// This is a SERVER component and the ONLY repository boundary on the screen: it
// fetches the court + related courts and passes everything down as props. The
// feature-local section components stay presentational and never fetch.
//
// AUTH (Feature 57): Court Detail is PUBLIC — it must render for logged-out visitors. The
// court/related reads are public (no auth). The Add-to-Collection menu data (saved
// collections + this court's membership) is PROTECTED; in `api` mode we read it with the
// incoming session cookie. A logged-out visitor's protected reads 401 — we CATCH that
// (never redirect a public page) and degrade the menu to empty + signed-out, so the page
// still renders and the menu prompts sign-in instead of crashing. In MOCK mode the saved
// reads never 401, so `signedIn` is always true there.
//
// ENTITLEMENT (Feature 64, extended to a THIRD state by TASK_98): the access state
// derives from the REAL protected exact-location unlock
// (`GET /v1/me/courts/:slug/exact-location`, Feature 63) — attempted for EVERY court
// regardless of `court.isLocked` (that flag describes imported content, not viewer
// entitlement), with the same session cookie — PLUS `court.isLocked` and
// `getViewerAuthState().signedIn` (the cached `/v1/me` read; no new read), combined by
// the pure `resolveCourtAccessState` (`features/court-detail/court-access-state.ts`):
//   • exact location present              → `'open'`
//   • no exact location, free, signed OUT → `'free_guest'` (TASK_98 — was wrongly
//     folded into "locked": a guest only lacks an account, the court itself is free)
//   • everything else                     → `'locked'` (every premium court for a
//     guest/free viewer, and a signed-in viewer who somehow gets no exact location on a
//     free court)
// An entitled (`'open'`) viewer gets back a `directionsUrl` (server-built from the exact
// coords) that wires the real "Route" link (TASK_93 item 13 — was "Get directions"). NO
// Stripe, NO checkout — the paywall CTA is unchanged for `'locked'` users. The location
// placeholder still never receives or plots lat/lng; only the opaque `directionsUrl`
// (never the raw coords) reaches the UI, in an href. In MOCK mode there is no
// auth/entitlement seam, so locked courts stay locked.
//
// ── THREE STATES, TWO RENDERINGS (Features 78 + 79, reshaped by TASK_59, extended by
//    TASK_98) ───────────────────────────────────────────────────────────────────────────
// The data prologue below — including every line of the access derivation — is SHARED
// and UNCHANGED by every redesign; only the final `return` forks:
//
//   • `state !== 'locked'` (`'open'` OR `'free_guest'`) → `renderUnlocked()`: the v3
//     layout — mobile full-bleed hero + overlapping white card / desktop two-column grid
//     (`CourtDetailShell`), tag strip, clamped-on-mobile/full-on-desktop description,
//     two-column location block, nearby courts, a review card, and the
//     save/share/collection/directions controls in a mobile floating action bar or a
//     desktop inline row. The hero photo itself opens the lightbox at every breakpoint
//     (TASK_94) — there is no separate thumbnail strip. `'free_guest'` renders this SAME
//     branch with no `directionsUrl` (there is none to have) and a "Sign up to see
//     location" primary action in place of the "Route" link (TASK_98) — everything else
//     (name, location line, FREE badge, tags, description, gallery, review card,
//     share/save/add-to-list) is identical to `'open'`.
//   • `state === 'locked'` → `renderLocked()`: the SAME shell and the same sections, in
//     the locked reading — masked "Premium Court" title, a `PremiumBadge` + surface chip
//     row, a muted "Name, location and contacts open after unlock." line, a fixed
//     PLACEHOLDER description (never the real blurb, TASK_93 item 12), a plain grey
//     "Unlock to reveal" location tile (no map, no address line, no button), and NO
//     review/unlock card at all — the one CTA is the footer/bar's "Unlock the map"
//     paywall trigger.
//
// Both branches receive `state` and `directionsUrl` as PROPS from the single computation
// below. Neither re-derives access, neither calls the exact-location endpoint, and no
// component on either path receives a coordinate.
//
// ── THE LOCKED PAGE'S MASKS ARE PRESENTATION, NOT A GATE (Feature 79) ────────────────────
// The locked reading hides the court's NAME as well as its location, description and
// address. Every one of those strings is PUBLIC: `GET /v1/courts/:slug` returns `name`,
// `country`, `region` and `blurb` to every caller, entitled or not, deliberately (these
// pages are indexable), and it will continue to. Nothing is stripped server-side, no field
// was added, and `apps/api` is untouched. What changes is only what this page DISPLAYS —
// the same teaser treatment `components/court/court-display.ts` already applies to locked
// cards. (Note that `courtDisplay` masks off the PUBLIC `isLocked` content flag and is
// deliberately NOT reused here: this page's mask is driven by `locked`, the real
// entitlement result, so the two rules must not be collapsed into one helper.)
//
// The ONE real boundary is the exact `lat`/`lng`, which lives behind
// `GET /v1/me/courts/:slug/exact-location` and never reaches any component on either
// branch. Do not mistake a mask below for that boundary, and do not "harden" one by
// changing the API — that would be an entitlement-model change, out of scope here.

// loadCourtForViewer — the ONE per-request court + access read, shared between
// `generateMetadata` and the page component via React's `cache()` (TASK_93 item 14) so
// touching this screen never doubles the court/exact-location calls: Next.js calls both
// functions for the same request, and `cache()` dedupes same-argument calls across that
// whole render, not just within one function.
//
// Mirrors the access derivation the page body used to inline: `getBySlug` (the
// request-scoped, cookie-carrying read, so an entitled viewer's session reaches a locked
// court's redaction) then `getExactLocation`, then `getViewerAuthState().signedIn`
// (itself `cache()`-wrapped — see `lib/session.server.ts` — so this costs no extra
// `/v1/me` round-trip). The three are combined by the pure `resolveCourtAccessState`
// (TASK_98). `court: null` (not found) reports `state: 'locked'` too, purely so a
// caller's destructuring never has to special-case it separately.
const loadCourtForViewer = cache(async function loadCourtForViewer(slug: string): Promise<{
  court: CourtDTO | null;
  state: CourtAccessState;
  exactLocation: ExactLocationDTO | null;
}> {
  const protectedRepos = await getRepositoriesForRequest();
  const court = await protectedRepos.courts.getBySlug(slug);
  if (!court) return { court: null, state: 'locked', exactLocation: null };
  const exactLocation = await protectedRepos.courts.getExactLocation(court.slug);
  const { signedIn } = await getViewerAuthState();
  const state = resolveCourtAccessState({
    hasExactLocation: exactLocation !== null,
    isLocked: court.isLocked,
    signedIn,
  });
  return { court, state, exactLocation };
});

// Per-court page metadata (TASK_93 item 14 — previously always used the court's REAL
// name for every viewer; a locked court's name must not leak into the tab title or any
// search/share snippet any more). Shares the ONE court/access read above with the page
// component via `loadCourtForViewer`'s `cache()` wrapper, so this costs no extra
// round-trip. The actual Metadata shape comes from the pure, unit-tested
// `buildCourtDetailMetadata` (`features/court-detail/court-metadata.ts`) — this function
// only resolves WHICH branch applies. `buildCourtDetailMetadata`'s `canOpen` means "the
// court's name may be shown" (TASK_98): `state !== 'locked'` — true for BOTH `'open'`
// and `'free_guest'`, since a free court is public and indexable regardless of whether
// the visitor has an account.
//
// FALLBACK (TASK_93 item 14): `generateMetadata` runs before the request's cookies are
// necessarily readable in every Next.js rendering path; if `loadCourtForViewer` throws
// for that reason, this degrades to the PUBLIC `repositories.courts.getBySlug` read and
// gates on the court's own (viewer-independent) `isLocked` flag instead of real per-
// viewer access — every visitor then sees the generic title for a premium court, which
// is still correct (never the real name) even though it isn't the precise per-viewer
// answer. This already matches the `state !== 'locked'` rule above: a court that isn't
// premium content is never locked for metadata purposes, in either path. Either path
// reads PUBLIC fields only (`name`, `surface`, `country`, `region`); neither ever sees
// `directionsUrl`, `lat` or `lng`.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { court, state } = await loadCourtForViewer(slug);
    return buildCourtDetailMetadata(court, state !== 'locked');
  } catch {
    const court = await repositories.courts.getBySlug(slug);
    return buildCourtDetailMetadata(court, court !== null && !court.isLocked);
  }
}

export default async function CourtDetailPage({
  params,
}: {
  // Next 15: `params` is async and must be awaited.
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  // The ONE court + access read (TASK_93 item 14, three-state since TASK_98), shared
  // with `generateMetadata` via `cache()` — see that function's header. Carries the
  // viewer's real session (TASK_72): an entitled visitor must still see a locked court's
  // approximate position, and this page's own `'locked'` branch below depends on a
  // locked court's `approxLat`/`approxLng` being genuinely absent for a non-entitled
  // viewer (see `renderLocked`'s location block) rather than merely unused by it.
  const { court, state, exactLocation } = await loadCourtForViewer(slug);
  if (!court) {
    // Renders the default framework 404 — no custom not-found page needed (Task 8).
    notFound();
  }

  // Request-scoped, cookie-carrying repos (TASK_72) — `loadCourtForViewer` above built
  // its own for the court/exact-location read (the one `cache()` dedupes); this second
  // call is cheap (cookie read + object construction, no network call) and is what the
  // related-courts and Add-to-Collection reads below use.
  const protectedRepos = await getRepositoriesForRequest();

  // `getRelated` keys off the court id (not slug); fetched after the court resolves.
  const related = await protectedRepos.courts.getRelated(court.id, 4);

  // Add-to-Collection menu data (Feature 36), fetched HERE on the server. These are
  // PROTECTED reads (the user's wishlist folders + which of them contain this court). In
  // `api` mode they carry the incoming session cookie; for a logged-out visitor they 401,
  // which we DEGRADE to empty + `signedIn:false` (NEVER redirect — this page is public).
  // The CTA panel forwards `signedIn` to the menu, which then prompts sign-in instead of
  // mutating. A non-auth error still throws (a real fault must not look like "logged out").
  let savedCollections: UserCollectionDTO[] = [];
  let memberCollectionIds: string[] = [];
  let initialSaved = false;
  let signedIn = true;
  try {
    const [collections, ids, saved] = await Promise.all([
      protectedRepos.saved.getSavedCollections(),
      protectedRepos.saved.getCollectionIdsForCourt(court.id),
      // Standalone saved-court state for the heart button. Same protected read set; a
      // logged-out visitor's 401 degrades the whole block to signed-out (below), so the
      // button prompts sign-in rather than showing a stale pressed state.
      protectedRepos.saved.isCourtSaved(court.id),
    ]);
    savedCollections = collections;
    memberCollectionIds = ids;
    initialSaved = saved;
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      signedIn = false;
    } else {
      throw err;
    }
  }

  // ENTITLEMENT (Feature 64, extended by TASK_98): `state`/`exactLocation` came from
  // `loadCourtForViewer` above — the REAL exact-location unlock
  // (`GET /v1/me/courts/:slug/exact-location`, Feature 63), `court.isLocked` and
  // `signedIn` are the single source of truth, NOT `court.isLocked` alone. Passed down
  // as props; components never recompute it. The Nearby Courts strip below masks EACH of
  // its own cards off that card's own `viewerHasAccess` field (TASK_88) rather than off
  // this court's `state` result — a locked court the viewer genuinely owns stays
  // unlocked there regardless of what this specific court is.
  const locationLine = [court.country, court.region].filter(Boolean).join(' · ');

  // Nav viewer state (TASK_89) — a separate `/v1/me` read (cached per-request, same
  // call `app/page.tsx`/`app/courts/page.tsx` make), independent of the signed-in
  // collections/save block above, which degrades on its own for THAT data only.
  const { isMember } = await getViewerAuthState();

  const shared = {
    court,
    related,
    locationLine,
    state,
    exactLocation,
    savedCollections,
    memberCollectionIds,
    initialSaved,
    signedIn,
    viewer: navViewerFrom({ signedIn, isMember }),
  };

  return state === 'locked' ? renderLocked(shared) : renderUnlocked(shared);
}

interface RenderProps {
  court: CourtDTO;
  related: CourtSummaryDTO[];
  locationLine: string;
  state: CourtAccessState;
  exactLocation: ExactLocationDTO | null;
  savedCollections: UserCollectionDTO[];
  memberCollectionIds: string[];
  initialSaved: boolean;
  signedIn: boolean;
  viewer: Viewer;
}

function PinGlyph() {
  return (
    <svg
      width="13"
      height="13"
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

// ── UNLOCKED: the v3 layout (TASK_59), also serving `'free_guest'` (TASK_98) ────────────
function renderUnlocked({
  court,
  related,
  locationLine,
  state,
  exactLocation,
  savedCollections,
  memberCollectionIds,
  initialSaved,
  signedIn,
  viewer,
}: RenderProps) {
  return (
    // `overHero` — the mobile hero is a FULL-BLEED image, so the header sits transparently
    // over it (the same treatment Home uses) rather than as a solid bar with a content
    // offset. At md+ `CourtDetailShell` adds back the nav-offset padding itself (TASK_59
    // — the desktop gallery isn't full-bleed under the header any more). `viewer` (TASK_89)
    // picks the right nav item set/active state for this visitor.
    <AppShell overHero viewer={viewer}>
      <CourtDetailShell
        images={court.images}
        heroImageUrl={court.heroImageUrl}
        courtName={court.name}
        courtId={court.id}
        courtSlug={court.slug}
        initialSaved={initialSaved}
        signedIn={signedIn}
        collections={savedCollections}
        memberCollectionIds={memberCollectionIds}
        // The opaque, server-built deep link only — never the coordinates behind it.
        // Always `null` for `'free_guest'` — there is no protected read to have built
        // one from.
        directionsUrl={exactLocation?.directionsUrl ?? null}
        // `'free_guest'` (TASK_98): no directions to send a guest to, so the default
        // "Route" action (which would fall back to an inert `href="#"` with no
        // `directionsUrl`) is replaced by a sign-up prompt — the ONE primary action a
        // guest sees on a free court. `'open'` keeps the default (passing `undefined`
        // is the same as omitting the prop).
        primaryAction={
          state === 'free_guest' ? (
            <PendingLink
              href={`/signup?redirectTo=${encodeURIComponent(`/courts/${court.slug}`)}`}
              className="btn btn-primary justify-center gap-2 whitespace-nowrap"
            >
              Sign up to see location
            </PendingLink>
          ) : undefined
        }
        backControl={
          // The mobile pill overlay (CLAUDE.md §5), `md:hidden` — desktop gets
          // `desktopBackControl` below instead. TASK_89: the court-list surface moved
          // from `/map` to `/courts` (its own index route now), so that's the fallback
          // destination. `verify:ux-pending-states` asserts this exact fallbackHref/label
          // pairing against this file.
          <BackButton
            fallbackHref="/courts"
            label="Courts"
            className="eyebrow inline-flex h-9 items-center gap-1.5 rounded-pill bg-ink/40 px-3.5 text-paper backdrop-blur-[8px] transition-colors hover:bg-ink/55 disabled:opacity-70 md:hidden"
          />
        }
        desktopBackControl={
          // A SECOND BackButton instance (TASK_59 desktop spec) — same fallback, a
          // plain-text link above the grid instead of a pill over the photo.
          <BackButton
            fallbackHref="/courts"
            label="Back to Courts"
            className="eyebrow mb-[26px] hidden items-center gap-1.5 text-[13px] normal-case tracking-normal text-stone transition-colors hover:text-ink md:inline-flex"
          />
        }
        infoPanelTop={
          <>
            {/* Title block. */}
            <h1 className="serif text-[28px] font-normal leading-[1.15] text-ink md:text-[38px] md:leading-[1.1]">
              {court.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 md:mt-3 md:gap-2.5">
              <span className="flex items-center gap-1 text-[13px] text-stone">
                <PinGlyph />
                {locationLine}
              </span>
              <SurfaceChip surface={court.surface} size="md" />
              {/* FREE tag beside the surface chip for a free court (TASK_93 item 13) —
                  no PREMIUM tag for a viewer who has access (item 11), so nothing renders
                  here for a premium court this viewer owns. */}
              {!court.isLocked ? <FreeBadge /> : null}
            </div>

            {/* Tag chips — scrolls on mobile, wraps at md+. Always shows at least the
                access chip, plus Scenic when flagged. */}
            <div className="mt-3.5 md:mt-[18px]">
              <CourtDetailTagStrip
                tags={court.tags}
                access={court.access}
                indoorOutdoor={court.indoorOutdoor}
                isScenic={court.isScenic}
              />
            </div>

            {/* Description: clamped + Read more/less on mobile, full text at md+. */}
            <div className="mt-4 px-5 md:mt-[22px] md:px-0">
              <CourtDetailDescription blurb={court.blurb} />
            </div>
          </>
        }
        reviewOrUnlockCard={
          // "Played here? Leave a review" — Feature 80. It sits in the UNLOCKED branch
          // only, where it makes sense: a viewer who cannot be told where the court IS
          // has not played there.
          //
          // COLLECTION ONLY: the card opens a form that collects a rating and a note and
          // POSTs them. It displays NO score, NO average and NO review count, and neither
          // does anything else on this page or any other — no endpoint returns a review.
          // `signedIn` (derived once above) sends a logged-out visitor to /signin rather
          // than opening a form whose submit would 401.
          <CourtDetailReviewCard courtSlug={court.slug} signedIn={signedIn} />
        }
      >
        {/* Location — the two-column block. Country · region stands in for the
            prototype's invented street address; the model carries no `address` field
            and this feature adds none. The directions href is the SERVER-supplied
            `directionsUrl`; no maps URL is ever built from coordinates here.
            `md:row-start-2` — desktop left column: gallery(1)/location(2)/nearby(3),
            independent of this DOM order (TASK_59; renumbered by TASK_94 after the
            "Gallery" thumbnail strip row was removed). */}
        <section className="px-5 md:col-start-1 md:row-start-2 md:mt-9 md:px-0">
          <CourtDetailLocationPreview
            variant="v2"
            locked={false}
            courtName={court.name}
            approxLat={court.approxLat}
            approxLng={court.approxLng}
            exactLocation={exactLocation}
            locationLine={locationLine}
            heroImageUrl={court.heroImageUrl}
          />
        </section>

        {/* Nearby courts. From `getRelated()` — shared country + surface, not proximity.
            No distance is rendered; see CourtDetailNearbyStrip's header for why. Each
            card masks off ITS OWN `viewerHasAccess` field (TASK_88), not off
            `locked === false` for THIS court — Task 41 made free courts unlock for
            every viewer, so a non-owning visitor can reach this branch on a free court
            and must still see OTHER, premium nearby courts masked. */}
        {related.length > 0 ? (
          <section className="mt-5 md:col-start-1 md:row-start-3 md:mt-9">
            <div className="mb-3 flex items-baseline justify-between px-5 md:mb-3.5 md:px-0">
              <h2 className="text-[16px] font-semibold text-ink md:text-[17px]">
                Nearby courts
              </h2>
            </div>
            <CourtDetailNearbyStrip courts={related} />
          </section>
        ) : null}
      </CourtDetailShell>
    </AppShell>
  );
}

// ── LOCKED: the v3 locked reading (Feature 79, reshaped by TASK_59) ─────────────────────
// Same shell, same gallery, same Back controls, same save/share/collection chrome and the
// same action row/bar as `renderUnlocked()` above — both prototypes draw ONE screen and
// branch inside it on `isLocked`, so this is that same structure with the locked strings
// and controls, not a second layout.
//
// WHAT DIFFERS FROM THE UNLOCKED READING (TASK_93 item 12 — reworked from the original
// Feature 79 reading):
//   • the serif title → "Premium Court" (was "Unlock to reveal court name")
//   • under the title → a `PremiumBadge` + the surface chip, then a muted
//     "Name, location and contacts open after unlock." line (was a pin + "Location
//     hidden — Premium only" row)
//   • the description  → a FIXED PLACEHOLDER paragraph, visually blurred — never the
//     real blurb (was the real text, blurred)
//   • the location block → ONE plain grey "Unlock to reveal" tile, no map, no address
//     line, no button (was a blurred map + "Address hidden" + a disabled "Unlock
//     location" button)
//   • NO review/unlock card at all (`reviewOrUnlockCard` is `null`) — the dark unlock
//     card that used to replace the review card here is REMOVED; see
//     `CourtDetailUnlockCard`'s deletion note in the TASK_93 report
//   • the primary action → "Unlock the map", opening the paywall highlighted on this
//     court's own edition (was "Unlock to get directions")
//   • the mobile action bar shows ONLY the primary button + the heart — no share, no
//     add-to-list (`CourtDetailShell` branches on its own `locked` prop for this)
//
// WHAT DELIBERATELY DOES NOT DIFFER: the surface chip and the tag chips stay VISIBLE. The
// prototype keeps both (`SurfaceLabel` line 1058, the `.h-scroll` of labels 1062–1069) and
// so do we — surface and experience tags are public descriptive metadata, and showing them
// is the whole teaser: they tell a visitor what kind of court this is while the name, the
// place and the description stay behind the paywall.
//
// EVERY MASK HERE IS PRESENTATION (see the file header). The real gate is the exact
// coordinate, which is server-side; no coordinate, no `directionsUrl` and no entitlement
// check reaches this branch — `locked` was derived once in the page body above.
//
// NO BILLING BEHAVIOUR BEYOND THE REAL CHECKOUT (CLAUDE.md §7, TASK_88). The footer/bar
// action is a `PaywallTrigger` that opens the shared modal, pointed at this court's own
// edition via `highlightSlug` — no price id, publishable key or Stripe.js reaches this
// page, and nothing here marks anyone as owning anything — only a real webhook-confirmed
// purchase does.
function renderLocked({
  court,
  related,
  savedCollections,
  memberCollectionIds,
  initialSaved,
  signedIn,
  viewer,
}: RenderProps) {
  // The DISPLAYED name. Everything that names this court on the locked page — the H1, the
  // save control's accessible name, the share sheet's title — reads from this ONE string,
  // so the mask cannot leak through one surface while holding on another (the rule
  // Feature 74's HomeCourtSaveHeart established). The real `court.name` is still in the
  // props and is still used for the gallery's image alt text; `generateMetadata` derives
  // its own title separately (see `loadCourtForViewer`/`buildCourtDetailMetadata`).
  const maskedName = 'Premium Court';

  // The same mask, phrased to read correctly INSIDE a control's accessible name. Controls
  // that name the court get "this court" instead: it reveals exactly as little, and "Save
  // this court" / "Share this court" / "Show this court image 2" are names a
  // screen-reader user can act on.
  const maskedControlName = 'this court';

  // Fixed placeholder (TASK_93 item 12) — `CourtDetailBlurredDescription` must never
  // receive the real `court.blurb` on this page; the real text must not be in the HTML
  // of the locked page at all.
  const LOCKED_DESCRIPTION_PLACEHOLDER =
    'The story of this court is revealed once the map is unlocked. Locations, contacts and booking details open to you.';

  return (
    // `overHero` — the locked page gets the same full-bleed hero as the unlocked one.
    <AppShell overHero viewer={viewer}>
      <CourtDetailShell
        locked
        images={court.images}
        heroImageUrl={court.heroImageUrl}
        // REAL name → image alt text only (an image description, not a masked surface).
        courtName={court.name}
        // MASKED name → every control that names the court.
        courtLabel={maskedControlName}
        courtId={court.id}
        courtSlug={court.slug}
        initialSaved={initialSaved}
        signedIn={signedIn}
        collections={savedCollections}
        memberCollectionIds={memberCollectionIds}
        // There is no directions link for a locked viewer, by construction.
        directionsUrl={null}
        primaryAction={
          // Opens the SHARED paywall modal, highlighted on this court's own edition. The
          // ONE unlock control on this page now (TASK_93 item 12 removed the dark unlock
          // card). Opening a modal is local UI, so per CLAUDE.md §4 rule 10 it takes no
          // pending primitive and no spinner. A plain element, not a function —
          // CourtDetailShell (client) clones it with each render site's extra
          // className; a function prop can't cross from this Server Component to a
          // Client Component.
          <PaywallTrigger
            source="court-detail-locked-footer"
            highlightSlug={court.editionSlug}
            className="btn btn-primary justify-center gap-2"
          >
            Unlock the map
          </PaywallTrigger>
        }
        backControl={
          // The mobile pill overlay (CLAUDE.md §5), identical to the unlocked branch's,
          // `md:hidden` — desktop gets `desktopBackControl` below instead. TASK_89: the
          // court-list surface moved from `/map` to `/courts` (its own index route now),
          // so that's the fallback destination. `verify:ux-pending-states` asserts this
          // exact fallbackHref/label pairing against this file.
          <BackButton
            fallbackHref="/courts"
            label="Courts"
            className="eyebrow inline-flex h-9 items-center gap-1.5 rounded-pill bg-ink/40 px-3.5 text-paper backdrop-blur-[8px] transition-colors hover:bg-ink/55 disabled:opacity-70 md:hidden"
          />
        }
        desktopBackControl={
          // A SECOND BackButton instance (TASK_59 desktop spec), identical to the
          // unlocked branch's.
          <BackButton
            fallbackHref="/courts"
            label="Back to Courts"
            className="eyebrow mb-[26px] hidden items-center gap-1.5 text-[13px] normal-case tracking-normal text-stone transition-colors hover:text-ink md:inline-flex"
          />
        }
        infoPanelTop={
          <>
            {/* Masked title block (TASK_93 item 12). */}
            <h1 className="serif text-[28px] font-normal leading-[1.15] text-ink md:text-[38px] md:leading-[1.1]">
              {maskedName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 md:mt-3 md:gap-2.5">
              <PremiumBadge />
              {/* The surface chip STAYS — public metadata, and the teaser. */}
              <SurfaceChip surface={court.surface} size="md" />
            </div>
            <p className="mt-2 text-[13px] text-stone">
              Name, location and contacts open after unlock.
            </p>

            {/* Tag chips STAY too — same component, same behaviour as unlocked. */}
            <div className="mt-3.5 md:mt-[18px]">
              <CourtDetailTagStrip
                tags={court.tags}
                access={court.access}
                indoorOutdoor={court.indoorOutdoor}
                isScenic={court.isScenic}
              />
            </div>

            {/* Description: a FIXED PLACEHOLDER paragraph, visually blurred — NEVER the
                real `court.blurb` (TASK_93 item 12; the real text must not be in this
                page's HTML at all). No "Read more" control — see
                CourtDetailBlurredDescription for why this is decoration and how it is
                presented to a screen reader. */}
            <div className="mt-4 px-5 md:mt-[22px] md:px-0">
              <CourtDetailBlurredDescription blurb={LOCKED_DESCRIPTION_PLACEHOLDER} />
            </div>
          </>
        }
        // No review/unlock card on the locked page any more (TASK_93 item 12) — the
        // dark unlock card that used to render here is deleted; the one CTA is the
        // footer/bar's primary button above.
        reviewOrUnlockCard={null}
      >
        {/* Location, locked (TASK_93 item 12): ONE plain grey "Unlock to reveal" tile —
            no map, no "Address hidden" line, no button; see
            `CourtDetailLocationPreview`'s own header. `approxLat`/`approxLng` are passed
            through unused by the locked render path (the always-public jittered
            coordinates; the exact pair is never fetched for this viewer and never
            reaches this component either way). `courtName` here is the MASKED string.
            `md:row-start-2` — see the unlocked branch. */}
        <section className="px-5 md:col-start-1 md:row-start-2 md:mt-9 md:px-0">
          <CourtDetailLocationPreview
            variant="v2"
            locked
            courtName={maskedControlName}
            approxLat={court.approxLat}
            approxLng={court.approxLng}
            exactLocation={null}
            heroImageUrl={court.heroImageUrl}
          />
        </section>

        {/* Nearby courts — the same strip as unlocked. Its cards apply their OWN masking
            rule (`courtDisplay`, off each related court's own `viewerHasAccess` field,
            TASK_88), which is independent of this page's access result for THIS court
            — a related court the viewer genuinely owns still shows unmasked here even
            though THIS court is locked for them. */}
        {related.length > 0 ? (
          <section className="mt-5 md:col-start-1 md:row-start-3 md:mt-9">
            <div className="mb-3 flex items-baseline justify-between px-5 md:mb-3.5 md:px-0">
              <h2 className="text-[16px] font-semibold text-ink md:text-[17px]">
                Nearby courts
              </h2>
            </div>
            <CourtDetailNearbyStrip courts={related} />
          </section>
        ) : null}
      </CourtDetailShell>
    </AppShell>
  );
}
