import type { Metadata } from 'next';
import { AppShell } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import {
  CollectionsHero,
  FeaturedCollectionsStrip,
  CountriesStrip,
  CuratedCollectionsList,
} from '@/features/collections';
import { repositories, AuthRequiredError } from '@/lib/repositories';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { getViewerAuthState } from '@/lib/session.server';

// Collections page (`/collections`) — rebuilt to the v2 prototype in Feature 76
// (`CollectionsScreen`, tennis_world_v2_standalone.html:1290–1377): a header, a featured
// strip, the "By Country" circular strip, and the "Curated for You" list.
//
// This is a SERVER component and remains the ONLY repository boundary on the screen: it
// fetches, then hands plain DTO arrays to presentational sections that never fetch and
// never import a repository or @tennis/mock-data.
//
// ── THE READS ───────────────────────────────────────────────────────────────────────────
// TWO reads, in parallel:
//   • `collections.list()` — the whole published set. The featured strip and the curated
//     list are two views of the SAME array (the strip is its first `FEATURED_MAX`,
//     TASK_60's desktop count), derived here in memory rather than fetched twice. A second
//     `list({ featured: true })` call would be a round-trip for a subset this array
//     already contains, and would let the two sections disagree if the reads straddled a
//     publish — the same reasoning `app/page.tsx` records for Home. VIEWER-AWARE
//     (TASK_95B): read through the request-scoped `protectedRepos` — `CollectionDTO.
//     viewerHasAccess` (TASK_95) depends on the caller's session, so the bare singleton
//     would always compute it as a guest, locking every collection for a real owner.
//   • `countries.list()` — the country aggregate Feature 75 shipped (`GET /v1/countries`),
//     reached through the SAME central factory as every other domain. There is no second
//     way to reach it: no direct `HttpCountryRepository` construction, no fetch in a
//     component, no hardcoded country array (the prototype's lines 227–234 are gone).
//     `CountryDTO` carries no viewer-dependent field, so this one stays on the cookie-less
//     singleton — there is no session to forward and nothing for a missing one to break.
//
// A THIRD, PROTECTED read (Task 42) seeds each editorial collection card's save heart
// with this visitor's real saved-collections set — the same degrade-on-`AuthRequiredError`
// pattern `app/page.tsx` uses for saved courts. `signedIn`/`isMember` (TASK_89, for the
// nav pill) come from a SEPARATE `getViewerAuthState()` read, cached per-request — a
// member who has no "Collections" nav item still reaches this page by URL (it stays
// public), and a logged-out visitor's save-hearts read degrades independently of that.
//
// TOP-LEVEL NAV ROUTE (CLAUDE.md §5): `/collections` is in `nav-items.ts` for a MEMBER
// viewer (hidden from the menu for guest/free, who still reach it by URL), so it gets NO
// Back button. The screen opens with its own title header rather than assuming a parent
// to return to.
//
// NOT `overHero` — the v2 header is a plain title row on the bone background, not a
// full-bleed image hero, so the app header keeps its standard solid bar + 72px offset.

export const metadata: Metadata = {
  title: 'Collections — The Tennis Map',
  description: 'Curated tennis destinations around the world.',
};

/**
 * TASK_60 (v3): desktop shows up to 6 collections in a 3-column grid
 * (`CollectionsScreen`, tennis_world_desktop_standalone4.html ~line 728); mobile's strip
 * shows only the first 3 (`COLLECTIONS.slice(0,3)`,
 * tennis_world_v17_standalone.html ~line 1061) — `FeaturedCollectionsStrip` hides items
 * index ≥ 3 below `md`. One array goes down from the page either way.
 */
const FEATURED_MAX = 6;

export default async function CollectionsPage() {
  const protectedRepos = await getRepositoriesForRequest();

  const [collections, countries, { signedIn, isMember }] = await Promise.all([
    // TASK_95B: `CollectionDTO.viewerHasAccess` (TASK_95) is viewer-aware — the bare
    // `repositories` singleton carries no session, so it always reads as a guest. Use
    // the request-scoped `protectedRepos` instead so an owner's lock chips agree with
    // their real access. `countries.list()` carries no viewer-dependent field, so it
    // stays on the cookie-less singleton (no session to forward, nothing to fix).
    protectedRepos.collections.list(),
    repositories.countries.list(),
    // Nav viewer state (TASK_89) — the same protected `/v1/me` read this page used to
    // make only implicitly, via the saved-collections degrade below.
    getViewerAuthState(),
  ]);

  // Protected read (Task 42) — degrades for a logged-out visitor on this public page,
  // exactly as `app/page.tsx` does for saved courts.
  let savedCollectionIds: string[] = [];
  try {
    const saved = await protectedRepos.saved.getSavedEditorialCollections();
    savedCollectionIds = saved.map((c) => c.id);
  } catch (err) {
    if (!(err instanceof AuthRequiredError)) throw err;
  }

  const featured = collections.slice(0, FEATURED_MAX);

  // Every section returns null when its own data is empty, so an empty dataset would
  // otherwise leave the screen as a bare title. This says so instead.
  const isEmpty = collections.length === 0 && countries.length === 0;

  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <div className="bg-bone pb-10 md:pb-20">
        <CollectionsHero />

        {isEmpty ? (
          <p className="container-page body-m pt-8 text-stone">No collections to show yet.</p>
        ) : (
          <>
            <FeaturedCollectionsStrip collections={featured} />
            <CountriesStrip countries={countries} />
            <CuratedCollectionsList
              collections={collections}
              savedCollectionIds={new Set(savedCollectionIds)}
              signedIn={signedIn}
            />
          </>
        )}
      </div>
    </AppShell>
  );
}
