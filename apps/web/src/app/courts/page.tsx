import type { Metadata } from 'next';
import { AppShell } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { parseCourtFilterSearchParams } from '@/components/filters';
import { CourtsGuestGate, MapExplorer } from '@/features/map';
import { resolveActiveEdition } from '@/features/map/edition-filter';
import { AuthRequiredError, repositories } from '@/lib/repositories';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { getViewerAuthState } from '@/lib/session.server';

// Courts screen (`/courts`, TASK_89 — moved here from `/map`, which TASK_89 turned
// into the editions picker; see `app/map/page.tsx`). A required Phase-1 screen
// (Feature 13/14), rebuilt as a v3 card screen in TASK_57. Resolves the CTAs that
// point here ("Explore the Map", "Unlock Map", "View all courts").
//
// This is a SERVER component and the ONLY repository boundary on the screen. It
// fetches ONCE and hands the full dataset to the single `'use client'` MapExplorer,
// which owns the search/filter state and narrows the arrays in memory (see
// MapExplorer for why filtering is client-side in Phase 1). The fetch is UNCHANGED
// by the URL-seeded filter state (Feature 76's `?q=`, widened in Task 54 to every chip
// dimension) — the URL only seeds the client's initial filter state; it is not a
// server-side filter:
//   • protectedRepos.courts.list()       → CourtSummaryDTO[] (card grid + filter source)
//   • protectedRepos.courts.getMapPins() → MapPinDTO[]       (map marker positions/state)
//
// TASK_89 ALSO adds `sort: 'free_first'` to this read (free courts first, then
// premium — the client's spec) and, when `?edition=<slug>` names a known edition,
// `edition: <slug>` — both are server-side `GET /v1/courts` params (TASK_85), so the
// grid, the map pins (looked up per visible court by slug) and the open/locked
// counters all narrow together with no client-side edition filter needed.
//
// Feature 74 (engine migrated to Google Maps in Feature 88): markers are plotted on a
// REAL map from each court's APPROXIMATE geo (`approxLat`/`approxLng`) — exact `lat`/
// `lng` are not part of these DTOs and never reach the client (Architecture Plan §9
// Risk #17). No payments here; the `pins` read supplies only pin state.
//
// VIEWER-AWARE COURT READS (TASK_72): `courts.list()`/`getMapPins()` now go through
// the request-scoped `protectedRepos` (same instance `getViewerAuthState()` already
// builds for the saved-court ids below) instead of the cookie-less singleton, so an
// entitled visitor's session reaches the API and a locked court's approximate
// position is NOT silently withheld from them. A free visitor still gets the same
// redacted response the public endpoint always returns for a non-entitled caller —
// this is not a new round-trip, the courts module already carried `auth` for its one
// protected read (`getExactLocation`) and simply forwards it further now.
//
// GUEST GATE (TASK_93 item 3): a signed-out visitor never reaches any of this — the
// branch at the top of the function returns `CourtsGuestGate` before either court read
// runs, so no court/pin data is fetched for this screen at all when nobody is signed in.
//
// SAVED-COURT IDS (TASK_57): a PROTECTED read, mirroring the same degrade-on-
// AuthRequiredError block `app/collections/[slug]/page.tsx` / `app/page.tsx` already
// use for this public screen. Seeds every card's save-button initial state;
// `MapExplorer` is the one that lifts it into live state (see its own header).
//
// NEAREST-COURT AUTO-FOCUS lives in `MapExpandedModal` (TASK_57) — it asks the BROWSER
// for the visitor's position only once that modal is opened, not on this page's load.
// That remains entirely client-side: this page stays a plain server read of the same
// two court sources, there is no location-aware endpoint, and the visitor's
// coordinates never reach the server or the database.
//
// NOT `overHero` — the Courts screen has no full-bleed hero, so the header uses its
// standard solid bar + `--nav-offset` content offset (same as Court Detail).

export const metadata: Metadata = {
  title: 'Courts — The Tennis Map',
  description: 'Explore the world’s most beautiful tennis courts on the map.',
};

export default async function CourtsPage({
  searchParams,
}: {
  // Next 15: `searchParams` is async and must be awaited. Every chip dimension
  // (`tags`, `surface`, `access`, `indoorOutdoor`, `scenic`) plus the free-text `q`
  // can arrive here now (Task 54) — Home's shortcut row and filter sheet both link
  // here pre-filtered instead of narrowing Home's own much smaller in-memory list.
  // Parsed by the shared, framework-free `parseCourtFilterSearchParams`
  // (components/filters), which validates every chip value against its real
  // contract enum and drops anything unrecognized — untrusted URL input is never
  // trusted blindly. Still an INITIAL value only: MapExplorer remains the single
  // owner of the live filter state (unchanged from the `q`-only behavior before
  // this task). `?edition=<slug>` (TASK_89) is handled separately below — it narrows
  // the SERVER read, not just the client's initial chip state.
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // GUEST GATE (TASK_93 item 3): resolved first, off the same cached `/v1/me` read the
  // signed-in branch below also needs (React `cache()` dedupes it to one call). A
  // signed-out visitor never reaches the court/pins reads at all — no court data is
  // fetched for this screen when nobody is signed in.
  const { signedIn } = await getViewerAuthState();
  if (!signedIn) {
    // The ONE optional read a guest gets here: the public, cookie-less court list
    // (the same read Home already makes), just to find a preview photo. A failed or
    // empty read degrades to no photo — it must never break this page.
    let previewImageUrl: string | null = null;
    try {
      const courts = await repositories.courts.list();
      previewImageUrl = courts.find((court) => !court.isLocked)?.heroImageUrl ?? null;
    } catch {
      previewImageUrl = null;
    }
    return (
      <AppShell viewer="guest">
        <CourtsGuestGate previewImageUrl={previewImageUrl} />
      </AppShell>
    );
  }

  // Request-scoped, cookie-carrying repos (TASK_72) — one instance shared by the
  // court reads below AND the saved-court-ids read further down, so the viewer's
  // session is read from the incoming cookie exactly once per request.
  const protectedRepos = await getRepositoriesForRequest();

  const params = await searchParams;
  const rawEdition = Array.isArray(params.edition) ? params.edition[0] : params.edition;

  // `?edition=<slug>` (TASK_89) — validated against the real editions list via the
  // pure `resolveActiveEdition` (an unknown slug is silently ignored, same convention
  // as every other filter here, never a 400). Only fetched when the param is actually
  // present, so a plain `/courts` visit costs no extra read.
  const activeEdition = rawEdition
    ? resolveActiveEdition(rawEdition, (await protectedRepos.courts.listEditions()).editions)
    : null;

  // `signedIn` is already known `true` here (the guest gate above returned otherwise);
  // this second `getViewerAuthState()` call is the SAME cached `/v1/me` read, only
  // pulled again for `isMember` (the nav viewer state).
  const [courts, pins, { isMember }] = await Promise.all([
    protectedRepos.courts.list({ sort: 'free_first', edition: activeEdition?.slug }),
    protectedRepos.courts.getMapPins(),
    getViewerAuthState(),
  ]);

  const initialFilters = parseCourtFilterSearchParams(params);

  // Protected read — degrades for a logged-out visitor on this public page, exactly
  // like `app/collections/[slug]/page.tsx` / `app/page.tsx`'s own block.
  let savedCourtIds: string[] = [];
  if (signedIn) {
    try {
      const saved = await protectedRepos.saved.getSavedCourts();
      savedCourtIds = saved.map((court) => court.id);
    } catch (err) {
      if (!(err instanceof AuthRequiredError)) {
        // A real fault (5xx, network) must surface rather than masquerade as "no saves".
        throw err;
      }
    }
  }

  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <MapExplorer
        courts={courts}
        pins={pins}
        initialFilters={initialFilters}
        activeEdition={activeEdition}
        signedIn={signedIn}
        savedCourtIds={savedCourtIds}
      />
    </AppShell>
  );
}
