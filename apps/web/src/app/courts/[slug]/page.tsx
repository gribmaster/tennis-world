import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/layout';
import { BackButton } from '@/components/navigation';
import { SurfaceChip } from '@/components/court/SurfaceChip';
import {
  CourtDetailLocationPreview,
  CourtDetailShell,
  CourtDetailGalleryStrip,
  CourtDetailTagStrip,
  CourtDetailDescription,
  CourtDetailBlurredDescription,
  CourtDetailUnlockCard,
  CourtDetailNearbyStrip,
  CourtDetailReviewCard,
} from '@/features/court-detail';
import { PaywallTrigger } from '@/features/paywall';
import type {
  CourtDTO,
  CourtSummaryDTO,
  EditionDTO,
  ExactLocationDTO,
  UserCollectionDTO,
} from '@tennis/contracts';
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
// ENTITLEMENT (Feature 64): the locked/unlocked state derives ENTIRELY from the REAL
// protected exact-location unlock (`GET /v1/me/courts/:slug/exact-location`, Feature 63) —
// attempted for EVERY court regardless of `court.isLocked` (that flag describes imported
// content, not viewer entitlement), with the same session cookie, and degraded to "locked"
// for a logged-out / non-entitled / unknown viewer (the repo maps 401/403/404 → null). An
// entitled viewer gets back a `directionsUrl` (server-built from the exact coords) that
// wires the real "Get Directions" link. NO Stripe, NO checkout — the paywall CTA is
// unchanged for locked users. The location placeholder still never receives or plots
// lat/lng; only the opaque `directionsUrl` (never the raw coords) reaches the UI, in an
// href. In MOCK mode there is no auth/entitlement seam, so locked courts stay locked.
//
// ── TWO RENDERINGS, ONE GATE (Features 78 + 79, reshaped by TASK_59) ────────────────────
// The data prologue below — including every line of the entitlement derivation — is
// SHARED and UNCHANGED by every redesign; only the final `return` forks:
//
//   • `locked === false` → `renderUnlocked()`: the v3 layout — mobile full-bleed hero +
//     overlapping white card / desktop two-column grid (`CourtDetailShell`), tag strip,
//     clamped-on-mobile/full-on-desktop description, two-column location block, gallery
//     strip (thumbnails that switch the image at md+), nearby courts, a review card, and
//     the save/share/collection/directions controls in a mobile floating action bar or a
//     desktop inline row.
//   • `locked === true`  → `renderLocked()`: the SAME shell and the same sections, in the
//     locked reading — masked title, "Location hidden — Premium only", blurred
//     description, lock overlay on the map, "Address hidden", and the dark unlock card in
//     place of the review card; the primary action opens the paywall instead of linking.
//
// Both branches receive `locked` and `directionsUrl` as PROPS from the single computation
// below. Neither re-derives entitlement, neither calls the exact-location endpoint, and no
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

// Per-court page metadata. It uses the court's REAL name for EVERY viewer, locked or not.
//
// WHY THAT IS RIGHT, not cloaking: one page is served identically to everyone — the same
// HTML, the same masks, the same gate. The tab title and the search snippet NAME the thing
// the page is about; the body gates the paid detail. Google, a locked visitor and an
// entitled visitor all see the same title. This is also why it must exist at all: with the
// locked H1 masked, without this the court's name would vanish from the page entirely and
// every court would share one indistinguishable title.
//
// PUBLIC FIELDS ONLY: `name`, `surface`, `country` and `region` — the same fields the
// public `GET /v1/courts/:slug` response carries and that the unlocked page prints in
// plain text. Nothing entitlement-derived is read here: this function makes NO protected
// call, never touches `getExactLocation`, and never sees `directionsUrl`, `lat` or `lng`.
// It uses the PUBLIC `repositories.courts` (not the request-scoped protected repos), so
// there is no session to leak into a cache key.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const court = await repositories.courts.getBySlug(slug);
  // Not found — the page itself will `notFound()`; keep the title generic rather than
  // echoing an unresolved slug back at the browser.
  if (!court) return { title: 'Court — Tennis World' };

  const where = [court.country, court.region].filter(Boolean).join(', ');
  return {
    title: `${court.name} — Tennis World`,
    description: where
      ? `${court.name} — a ${court.surface.toLowerCase()} court in ${where}, from the Tennis World atlas.`
      : `${court.name} — a ${court.surface.toLowerCase()} court from the Tennis World atlas.`,
  };
}

export default async function CourtDetailPage({
  params,
}: {
  // Next 15: `params` is async and must be awaited.
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  // Request-scoped, cookie-carrying repos (TASK_72) — resolved BEFORE the court read
  // (not just for the Add-to-Collection block below) so `court`/`related` carry the
  // viewer's real session too: an entitled visitor must still see a locked court's
  // approximate position, and this page's own `locked` branch below depends on a
  // locked court's `approxLat`/`approxLng` being genuinely absent for a non-entitled
  // viewer (see `renderLocked`'s location block) rather than merely unused by it.
  const protectedRepos = await getRepositoriesForRequest();

  const court = await protectedRepos.courts.getBySlug(slug);
  if (!court) {
    // Renders the default framework 404 — no custom not-found page needed (Task 8).
    notFound();
  }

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

  // ENTITLEMENT (Feature 64): the locked/unlocked state for THIS court derives ENTIRELY
  // from the REAL exact-location unlock (`GET /v1/me/courts/:slug/exact-location`,
  // Feature 63) — the single source of truth — NOT `court.isLocked`. The endpoint IS
  // the access gate (`canOpenCourt`, TASK_86): 200 ⇒ the viewer can open this court,
  // 401/403/404 ⇒ not (the repo collapses all three to `null`). Derived ONCE here and
  // passed down as props — components never recompute it. The Nearby Courts strip
  // below masks EACH of its own cards off that card's own `viewerHasAccess` field
  // (TASK_88) rather than off this court's `locked` result — a locked court the viewer
  // genuinely owns stays unlocked there regardless of what this specific court is.
  //
  // Attempted for EVERY court, regardless of `court.isLocked` — that flag describes the
  // imported/seeded content, not the viewer's access, so gating the call on it would
  // make the exact-location/zoom-17 map branch unreachable for any court whose `isLocked`
  // happens to be false even for a viewer who genuinely owns its edition. This runs
  // through the request-scoped `protectedRepos.courts`, which forwards the session
  // cookie in `api` mode; a logged-out or non-owning visitor's protected read degrades
  // to `null` INSIDE the repo (never an exception, never a redirect — this page is
  // PUBLIC). In MOCK mode the repo always returns `null` (no auth/entitlement seam), so
  // behavior there is unchanged. A real (non-401/403/404) fault still propagates out of
  // the repo.
  const exactLocation: ExactLocationDTO | null =
    await protectedRepos.courts.getExactLocation(court.slug);
  const locked = exactLocation === null;

  const locationLine = [court.country, court.region].filter(Boolean).join(' · ');

  // EDITION (TASK_88): only resolved when the viewer can't open this court — the
  // locked branch's `CourtDetailUnlockCard` unlocks THIS court's specific map rather
  // than opening the generic paywall modal. `listEditions()` is viewer-aware, so
  // `owned`/`purchasable`/`price` already reflect this request's real viewer.
  //
  // TASK_89 carry-over (TASK_88 review): every country backfills an edition
  // (CLAUDE.md §13), so a missing match is normally a data-integrity fault — but
  // `listEditions()` itself can also fail transiently (network/5xx), and this page is
  // PUBLIC: neither case may crash it. Both degrade to `null` here, and the locked
  // branch below falls back to the generic `PaywallTrigger` unlock control instead of
  // `CourtDetailUnlockCard` when that happens.
  let edition: EditionDTO | null = null;
  if (locked) {
    try {
      const editionsResponse = await protectedRepos.courts.listEditions();
      edition = editionsResponse.editions.find((e) => e.slug === court.editionSlug) ?? null;
    } catch {
      edition = null;
    }
  }

  // Nav viewer state (TASK_89) — a separate `/v1/me` read (cached per-request, same
  // call `app/page.tsx`/`app/courts/page.tsx` make), independent of the signed-in
  // collections/save block above, which degrades on its own for THAT data only.
  const { isMember } = await getViewerAuthState();

  const shared = {
    court,
    related,
    locationLine,
    locked,
    exactLocation,
    savedCollections,
    memberCollectionIds,
    initialSaved,
    signedIn,
    viewer: navViewerFrom({ signedIn, isMember }),
  };

  return locked ? renderLocked({ ...shared, edition }) : renderUnlocked(shared);
}

interface RenderProps {
  court: CourtDTO;
  related: CourtSummaryDTO[];
  locationLine: string;
  locked: boolean;
  exactLocation: ExactLocationDTO | null;
  savedCollections: UserCollectionDTO[];
  memberCollectionIds: string[];
  initialSaved: boolean;
  signedIn: boolean;
  viewer: Viewer;
}

interface LockedRenderProps extends RenderProps {
  /** The edition this court belongs to — `null` when it couldn't be resolved
   *  (TASK_89: degrade to the generic unlock trigger rather than crash). */
  edition: EditionDTO | null;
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

// ── UNLOCKED: the v3 layout (TASK_59) ────────────────────────────────────────────────────
function renderUnlocked({
  court,
  related,
  locationLine,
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
        directionsUrl={exactLocation?.directionsUrl ?? null}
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
            `md:row-start-3` — desktop left column: gallery(1)/strip(2)/location(3)/
            nearby(4), independent of this DOM order (TASK_59). */}
        <section className="px-5 md:col-start-1 md:row-start-3 md:mt-9 md:px-0">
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

        {/* Gallery strip — drives the hero image through the shared gallery state.
            `md:row-start-2`: right under the hero at md+ (the thumbnails there), even
            though it sits after Location in this DOM/mobile order. */}
        <section className="mt-5 md:col-start-1 md:row-start-2 md:mt-3">
          <CourtDetailGalleryStrip />
        </section>

        {/* Nearby courts. From `getRelated()` — shared country + surface, not proximity.
            No distance is rendered; see CourtDetailNearbyStrip's header for why. Each
            card masks off ITS OWN `viewerHasAccess` field (TASK_88), not off
            `locked === false` for THIS court — Task 41 made free courts unlock for
            every viewer, so a non-owning visitor can reach this branch on a free court
            and must still see OTHER, premium nearby courts masked. */}
        {related.length > 0 ? (
          <section className="mt-5 md:col-start-1 md:row-start-4 md:mt-9">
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
// WHAT DIFFERS FROM THE UNLOCKED READING, and only this:
//   • the serif title → "Unlock to reveal court name"
//   • country · region → "Location hidden — Premium only"
//   • the description  → the real text, visually blurred
//   • the map          → blurred, behind the lock overlay
//   • the address line → "Address hidden"
//   • the directions control → disabled "Unlock location", shown at every size
//   • the dark unlock card replaces the review card, in both its mobile/desktop slots
//   • the primary action → "Unlock to get directions", opening the paywall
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
// NO BILLING BEHAVIOUR BEYOND THE REAL CHECKOUT (CLAUDE.md §7, TASK_88). The footer
// action is a `PaywallTrigger` that opens the shared modal; `CourtDetailUnlockCard`
// starts checkout directly for this court's own edition via `PaywallCheckoutButton`.
// Either way no price id, publishable key or Stripe.js reaches this page, and nothing
// here marks anyone as owning anything — only a real webhook-confirmed purchase does.
function renderLocked({
  court,
  related,
  savedCollections,
  memberCollectionIds,
  initialSaved,
  signedIn,
  viewer,
  edition,
}: LockedRenderProps) {
  // The DISPLAYED name. Everything that names this court on the locked page — the H1, the
  // save control's accessible name, the share sheet's title — reads from this ONE string,
  // so the mask cannot leak through one surface while holding on another (the rule
  // Feature 74's HomeCourtSaveHeart established). The real `court.name` is still in the
  // props and is still used for the gallery's image alt text and for `generateMetadata`.
  const maskedName = 'Unlock to reveal court name';

  // The same mask, phrased to read correctly INSIDE a control's accessible name. The H1
  // string is an instruction ("Unlock to reveal court name") and composes badly — "Save
  // Unlock to reveal court name" is not a sentence. Controls that name the court get "this
  // court" instead: it reveals exactly as little, and "Save this court" / "Share this
  // court" / "Show this court image 2" are names a screen-reader user can act on.
  const maskedControlName = 'this court';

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
          // Opens the SHARED paywall modal — the same path the unlock card uses. Opening
          // a modal is local UI, so per CLAUDE.md §4 rule 10 it takes no pending
          // primitive and no spinner. A plain element, not a function — CourtDetailShell
          // (client) clones it with each render site's extra className; a function prop
          // can't cross from this Server Component to a Client Component.
          <PaywallTrigger
            source="court-detail-locked-footer"
            className="btn btn-primary justify-center gap-2"
          >
            Unlock to get directions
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
            {/* Masked title block. Same type, same spacing as the unlocked branch — only
                the two strings change. */}
            <h1 className="serif text-[28px] font-normal leading-[1.15] text-ink md:text-[38px] md:leading-[1.1]">
              {maskedName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 md:mt-3 md:gap-2.5">
              <span className="flex items-center gap-1 text-[13px] text-stone">
                <PinGlyph />
                Location hidden — Premium only
              </span>
              {/* The surface chip STAYS — public metadata, and the teaser. */}
              <SurfaceChip surface={court.surface} size="md" />
            </div>

            {/* Tag chips STAY too — same component, same behaviour as unlocked. */}
            <div className="mt-3.5 md:mt-[18px]">
              <CourtDetailTagStrip
                tags={court.tags}
                access={court.access}
                indoorOutdoor={court.indoorOutdoor}
                isScenic={court.isScenic}
              />
            </div>

            {/* Description: the real (public) blurb, visually blurred, with no "Read
                more" control — see CourtDetailBlurredDescription for why this is
                decoration and how it is presented to a screen reader. */}
            <div className="mt-4 px-5 md:mt-[22px] md:px-0">
              <CourtDetailBlurredDescription blurb={court.blurb} />
            </div>
          </>
        }
        reviewOrUnlockCard={
          // The dark unlock card — TASK_59 moved it out of the location block (where
          // Task 46 had embedded it beside the locked map) and into this slot, the one
          // the prototype actually draws it in: replacing the review card at the end of
          // the content / in the info panel. TASK_88: edition-aware — unlocks THIS
          // court's own map directly rather than opening the generic paywall modal.
          // TASK_89 carry-over: `edition` is `null` when it couldn't be resolved (a
          // transient `listEditions()` failure, or — in principle — a data-integrity
          // gap) — fall back to the generic paywall trigger rather than crash, still
          // pointed at this court's own edition via `highlightSlug`.
          edition ? (
            <CourtDetailUnlockCard edition={edition} />
          ) : (
            <PaywallTrigger
              source="court-detail-locked-footer"
              highlightSlug={court.editionSlug}
              className="btn btn-primary w-full justify-center gap-2"
            >
              Unlock to get directions
            </PaywallTrigger>
          )
        }
      >
        {/* Location, locked: the blurred APPROXIMATE map behind the lock overlay,
            "Address hidden", and the disabled "Unlock location" control (now shown at
            every size — TASK_59 removed the md:hidden trick that used to defer to the
            unlock card embedded here). `approxLat`/`approxLng` are the always-public
            jittered coordinates — the exact pair is never fetched for this viewer and
            never reaches this component. `courtName` here is the MASKED string: it would
            feed a map marker's label, which the locked branch does not even plot, and
            must not carry the real name. `md:row-start-3` — see the unlocked branch. */}
        <section className="px-5 md:col-start-1 md:row-start-3 md:mt-9 md:px-0">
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

        {/* Gallery strip — unchanged; the photographs are public. `md:row-start-2`, same
            reasoning as the unlocked branch. */}
        <section className="mt-5 md:col-start-1 md:row-start-2 md:mt-3">
          <CourtDetailGalleryStrip />
        </section>

        {/* Nearby courts — the same strip as unlocked. Its cards apply their OWN masking
            rule (`courtDisplay`, off each related court's own `viewerHasAccess` field,
            TASK_88), which is independent of this page's access result for THIS court
            — a related court the viewer genuinely owns still shows unmasked here even
            though THIS court is locked for them. */}
        {related.length > 0 ? (
          <section className="mt-5 md:col-start-1 md:row-start-4 md:mt-9">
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
