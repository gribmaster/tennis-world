import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/layout';
import {
  CollectionDetailShell,
  CollectionCourtsGrid,
  CollectionLockedBanner,
  buildCollectionLockBannerText,
  type CollectionMapCta,
} from '@/features/collection-detail';
import { courtDisplay } from '@/components/court';
import { navViewerFrom } from '@/components/layout/nav-items';
import { repositories, AuthRequiredError } from '@/lib/repositories';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { getViewerAuthState } from '@/lib/session.server';

// Collection Detail page (`/collections/[slug]`) — a Phase-1 screen (Feature 17),
// restyled to v3 in TASK_60: a mobile full-bleed hero under the pill nav + an
// overlapping white card, a desktop framed hero with "Back to Collections", and a
// two-column body (description + courts grid / a sticky map CTA card). See
// `docs/TASK_60_V3_COLLECTIONS.md`.
//
// This is a SERVER component and the ONLY repository boundary on the screen: it
// resolves the collection by slug, 404s if it doesn't exist, fetches the courts that
// belong to it, and passes everything down as props. The feature-local components
// (`CollectionDetailShell`/`CollectionDetailHero`/`CollectionCourtsGrid`) stay
// presentational (or, for the shell, client-side state-only) and never fetch.
//
// Repository methods used (all pre-existing — no repository/contract changes):
//   • protectedRepos.collections.getBySlug(slug)      → CollectionDTO | null
//   • protectedRepos.courts.list({ collection: slug }) → CourtSummaryDTO[]
//   • protectedRepos.saved.getSavedCourts()           → seeds each CourtCard's bookmark
//   • protectedRepos.saved.getSavedEditorialCollections() → seeds the collection's own
//     save state (TASK_60 — added to the same protected `Promise.all` as the other two)
//
// AUTH: this page is PUBLIC — a guest reaches it and gets a safe, redacted read, never a
// redirect. The protected `saved` block degrades on `AuthRequiredError` to an empty saved
// set + `signedIn:false` — the same pattern `app/page.tsx` / `app/map/page.tsx` use.
// VIEWER-AWARE READS (TASK_95B): `collections.getBySlug` and `courts.list` both now go
// through the SAME request-scoped `protectedRepos` instead of the cookie-less `repositories`
// singleton — `CollectionDTO.viewerHasAccess` (TASK_95) and each court's own
// `viewerHasAccess` (TASK_88) are viewer-dependent, and `getRepositoriesForRequest()`
// degrades an anonymous request to the identical anonymous read anyway, so this is free for
// a guest and correct for a signed-in owner. `generateMetadata`'s OWN `getBySlug` call stays
// on the bare singleton — it only reads `name`/`description` for the title, which carry no
// per-viewer masking.
//
// MAP CTA (TASK_60 decision 7): computed ONCE here from the real per-viewer masking
// result (`courtDisplay(...).masked`) and `signedIn`, then handed to `CollectionDetailShell`
// as a plain string — three readings (`guest` / `unlock` / `map`), rendered twice (the
// desktop sticky card and the mobile floating bar) but derived in exactly one place.
//
// `overHero` (TASK_60) — the mobile hero is now a FULL-BLEED image under the pill nav,
// like Court Detail's; `CollectionDetailShell` adds back the nav-offset padding at md+
// itself, where the hero is no longer full-bleed.
//
// LOCKED BANNER (TASK_95 item 4) — `collection.viewerHasAccess` (the API's own
// per-collection teaser flag) gates a banner above the grid naming the map(s) this
// viewer needs, via `listEditions()` + `buildCollectionLockBannerText`. This is
// independent of `mapCta` above and of each court's own masking (TASK_88, unchanged) —
// the collection's member courts are never hidden, only the collection is flagged as
// not-fully-open.

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const collection = await repositories.collections.getBySlug(slug);
  if (!collection) return { title: 'Collection — The Tennis Map' };
  return {
    title: `${collection.name} — The Tennis Map`,
    description: collection.description ?? `Courts in the ${collection.name} collection.`,
  };
}

export default async function CollectionDetailPage({
  params,
}: {
  // Next 15: `params` is async and must be awaited.
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  // Request-scoped, cookie-carrying repos (TASK_95B) — built ONCE per request and reused
  // for every viewer-dependent read below (the collection itself, its member courts, and
  // the editions lookup the lock banner needs), so a real owner's session reaches all of
  // them, not just the protected saved/user reads further down.
  const protectedRepos = await getRepositoriesForRequest();

  const collection = await protectedRepos.collections.getBySlug(slug);
  if (!collection) {
    // Renders the framework 404 — no custom not-found page needed.
    notFound();
  }

  // Courts that belong to this collection. `CourtFilter.collection` takes the
  // collection slug and resolves membership in the data layer.
  const courts = await protectedRepos.courts.list({ collection: slug });

  // Protected read — degrades for a logged-out visitor on this public page, exactly like
  // `app/page.tsx`'s own block. TASK_60 added `getSavedEditorialCollections()` to this
  // SAME `Promise.all`, so the collection's own save state and the courts' save state
  // degrade together rather than via two separate try/catch blocks. Per-court masking
  // (TASK_88) now reads each court's own `viewerHasAccess` field, so this page no longer
  // needs a separate `user` read.
  let savedCourtIds: string[] = [];
  let signedIn = true;
  let initialCollectionSaved = false;
  try {
    const [saved, savedCollections] = await Promise.all([
      protectedRepos.saved.getSavedCourts(),
      protectedRepos.saved.getSavedEditorialCollections(),
    ]);
    savedCourtIds = saved.map((court) => court.id);
    initialCollectionSaved = savedCollections.some((c) => c.id === collection.id);
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      signedIn = false;
    } else {
      // A real fault (5xx, network) must surface rather than masquerade as "logged out".
      throw err;
    }
  }

  // Nav viewer state (TASK_89) — a separate cached `/v1/me` read, independent of the
  // degrade-on-401 block above (that one only needs a boolean; the nav pill also needs
  // edition ownership).
  const { isMember } = await getViewerAuthState();

  // The `guest` row is checked first — a logged-out visitor never sees the map,
  // regardless of masking. `courtDisplay(...).masked` already folds in each court's own
  // `viewerHasAccess`, so a viewer who owns this collection's one locked edition
  // correctly gets `map`, not a paywall.
  const anyMasked = courts.some((court) => courtDisplay(court).masked);
  const mapCta: CollectionMapCta = !signedIn ? 'guest' : anyMasked ? 'unlock' : 'map';

  // TASK_95 item 4 — the "unlock to open every court" banner, built once here from
  // `collection.viewerHasAccess` and the masked courts' own `editionSlug`s, resolved
  // against `listEditions()`. A failed editions read degrades to a generic line
  // (`buildCollectionLockBannerText`) rather than breaking the page.
  let lockBannerText: string | null = null;
  if (!collection.viewerHasAccess) {
    const maskedEditionSlugs = courts
      .filter((court) => courtDisplay(court).masked)
      .map((court) => court.editionSlug);
    const editionsResponse = await protectedRepos.courts.listEditions().catch(() => null);
    lockBannerText = buildCollectionLockBannerText(
      maskedEditionSlugs,
      editionsResponse?.editions ?? null,
    );
  }

  return (
    <AppShell overHero viewer={navViewerFrom({ signedIn, isMember })}>
      <CollectionDetailShell
        collection={collection}
        signedIn={signedIn}
        initialSaved={initialCollectionSaved}
        mapCta={mapCta}
      >
        {/* Description (TASK_60 decision 1: printed once here, dropping v3's extra `sub`
            line) + the mobile-only divider — rendered only when a description exists, and
            never a divider without one. */}
        {collection.description ? (
          <>
            <div className="px-5 pt-5 md:px-0 md:pt-0">
              <p className="body-m text-graphite leading-[1.6] md:max-w-[600px] md:text-[15px] md:leading-[1.7]">
                {collection.description}
              </p>
            </div>
            <div className="mx-5 my-5 h-px bg-hairline md:hidden" />
          </>
        ) : null}

        {lockBannerText ? (
          <div className="px-5 pt-5 md:px-0 md:pt-0">
            <CollectionLockedBanner text={lockBannerText} />
          </div>
        ) : null}

        <CollectionCourtsGrid courts={courts} savedCourtIds={savedCourtIds} signedIn={signedIn} />
      </CollectionDetailShell>
    </AppShell>
  );
}
