import type { CourtSummaryDTO, EditionsResponseDTO } from '@tennis/contracts';
import { AppShell } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { HomeHero, HomeUnlockBanner } from '@/features/home';
import type { HomeHeroSlide } from '@/features/home';
import { repositories } from '@/lib/repositories';
import { getViewerAuthState } from '@/lib/session.server';

// Home page ("Atlas", TASK_58) — the single data boundary for the Home screen.
//
// v3 shrinks Home to exactly two sections: a hero court carousel and a conversion
// banner (REDESIGN_V3_PLAN.md decision 1). Everything v2 Home fetched beyond the
// published court list — collections, articles, saved courts, saved collections — is
// gone, and so is `getRepositoriesForRequest()`: the only protected read this screen
// needs is folded into `getViewerAuthState()` below (the same call `app/courts/page.tsx`
// already makes for its own nav/entitlement state).
//
// Reads, both public/degrading-safe on this public page:
//   • repositories.courts.list()  → the full published set; the hero picks 4 slides
//     from it below, server-side, so the client never receives the whole catalogue.
//   • getViewerAuthState()        → `{ signedIn, isMember, ... }` — drives the nav pill
//     (via `AppShell`'s `viewer`) and whether `HomeUnlockBanner` renders at all (TASK_89:
//     a member gets no banner).
//   • repositories.courts.listEditions() — ONLY when `!isMember`, and only for the
//     banner's optional price line; a failed read degrades to `null` rather than ever
//     breaking Home (TASK_89).
//
// NOT `overHero` anymore: v3's hero is a floating, INSET card (rounded corners, margin
// on every side) rather than a full-bleed band sitting behind the header, so Home now
// takes the standard `--nav-offset` top padding like every other screen; the hero's own
// wrapper adds only the small remainder (18px mobile / 36px desktop) on top of that.

/** The hero shows at most 4 slides — unlocked courts, featured first, then the rest. */
const HERO_SLIDE_COUNT = 4;

function toSlide(court: CourtSummaryDTO, masked: boolean): HomeHeroSlide {
  if (masked) {
    // Safety net only (see selectHeroSlides below) — a locked court's real name/region
    // still is not shown to a viewer without access, matching `courtDisplay(...).masked`'s
    // rule everywhere else in the app.
    return { slug: court.slug, imageUrl: court.heroImageUrl, place: 'Premium', alt: 'Premium Court' };
  }
  return {
    slug: court.slug,
    imageUrl: court.heroImageUrl,
    place: court.region || court.country,
    alt: court.name,
  };
}

/**
 * Pick the hero's slides server-side so the client only ever receives what it renders
 * (never the whole court list) — see TASK_58_V3_HOME_ATLAS.md §1 "Which courts".
 *
 * Normal case: unlocked courts only, featured first, first 4. The hero shows a guest the
 * REAL photo and place name — locked courts are never used here, because they are masked
 * everywhere else in the app and the hero has no masked-pill treatment for an active
 * slide.
 *
 * Safety net (odd data only — e.g. every published court happens to be locked): fall
 * back to the first 4 courts regardless, masking any locked one exactly the way
 * `courtDisplay` does elsewhere (pill text "Premium", real photo still shown — masking
 * has never hidden a photo in this app, only the name/location strings).
 */
function selectHeroSlides(courts: CourtSummaryDTO[]): HomeHeroSlide[] {
  const unlocked = courts.filter((court) => !court.isLocked);
  if (unlocked.length > 0) {
    const featured = unlocked.filter((court) => court.isFeatured);
    const rest = unlocked.filter((court) => !court.isFeatured);
    return [...featured, ...rest].slice(0, HERO_SLIDE_COUNT).map((court) => toSlide(court, false));
  }
  return courts.slice(0, HERO_SLIDE_COUNT).map((court) => toSlide(court, !court.viewerHasAccess));
}

export default async function Home() {
  const [courts, { signedIn, isMember }] = await Promise.all([
    repositories.courts.list(),
    getViewerAuthState(),
  ]);

  const slides = selectHeroSlides(courts);

  // The unlock banner's price line only (TASK_89) — never blocks Home over it.
  // TASK_95B: gated on `!isMember`, which means "owns zero editions" (`isMember =
  // ownsAllEditions || ownedEditionSlugs.length > 0` — session.server.ts). So for every
  // real viewer who reaches this branch, `owned` is `false` for every edition, the SAME
  // value an anonymous read already assumes — forwarding this viewer's session here
  // could not change the computed `purchasable`/price line.
  let editionsResponse: EditionsResponseDTO | null = null;
  if (!isMember) {
    try {
      editionsResponse = await repositories.courts.listEditions(); // viewer-agnostic (TASK_95B) — see comment above
    } catch {
      editionsResponse = null;
    }
  }

  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <div className="relative">
        <HomeHero slides={slides} />
        {!isMember ? <HomeUnlockBanner editionsResponse={editionsResponse} /> : null}
      </div>
    </AppShell>
  );
}
