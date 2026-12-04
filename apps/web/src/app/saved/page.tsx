import type { Metadata } from 'next';
import { AppShell } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { SavedTabs, type TabId } from '@/features/saved';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { loadOrSignIn } from '@/lib/auth-redirect';
import { getViewerAuthState } from '@/lib/session.server';

const VALID_TABS: ReadonlyArray<TabId> = ['courts', 'collections', 'wishlist'];

function parseInitialTab(tab: string | undefined): TabId {
  return VALID_TABS.includes(tab as TabId) ? (tab as TabId) : 'courts';
}

// Saved page (`/saved`) — originally a Phase-1 screen (Feature 20, built from
// docs/FEATURE_19_SAVED_PAGE_LAYOUT.md), rebuilt to the v2 prototype's `SavedScreen` in
// Feature 77. That rebuild is PRESENTATION ONLY: this file's reads, its auth flow and its
// props are byte-for-byte what they were — no new model, endpoint or repository method.
// Reached from Profile (ProfileStats / ProfileCollectionsStrip link here) — /saved is not
// in the v3 nav itself (TASK_55), it stays reachable from Profile, which lights up.
//
// This is a thin SERVER component and the ONLY repository boundary on the screen: it
// fetches the saved courts + wishlist folders once and passes them down as props. The
// feature-local components are presentational; only SavedTabs is a client boundary
// (it owns the active-tab state) — it does not fetch.
//
// AUTH (Feature 57): Saved is PRIVATE. In `api` mode the saved reads are protected
// (/v1/me/*) and carry the incoming session cookie via `getRepositoriesForRequest()`. A
// logged-out visitor's reads throw `AuthRequiredError`, which `loadOrSignIn` turns into a
// `redirect('/signin?redirectTo=/saved')`. In MOCK mode the protected reads never 401, so
// this stays the fixed mock saved set.
//
// NOT `overHero` — Saved has no full-bleed hero, so the header uses its standard solid
// bar + 72px offset.
//
// TOP-LEVEL NAV ROUTE (CLAUDE.md §5): `/saved` is in `nav-items.ts`, so it gets NO Back
// button. The screen opens with its own title header instead.

export const metadata: Metadata = {
  title: 'Saved — The Tennis Map',
  description: 'Your saved courts, wishlist folders, and trip map.',
};

export default async function SavedPage({
  searchParams,
}: {
  // Next 15: `searchParams` is async and must be awaited (same pattern as
  // `app/profile/page.tsx`'s `?checkout=` param). Drives which tab opens initially
  // (Task 44) — invalid/missing values fall back to `'courts'`, today's default.
  searchParams: Promise<{ tab?: string }>;
}) {
  const initialTab = parseInitialTab((await searchParams).tab);
  const repositories = await getRepositoriesForRequest();

  // Task 42 adds a third read: the visitor's saved EDITORIAL collections, for the
  // Collections tab's new "Saved Collections" section. The page is already
  // guaranteed-signed-in past `loadOrSignIn`, so a failure here is a real fault, not a
  // "logged out" case to degrade. Per-court masking (TASK_88) now reads each court's own
  // `viewerHasAccess` field, so this page no longer needs a separate `user` read.
  const [savedCourts, savedCollections, savedEditorialCollections] = await loadOrSignIn(
    () =>
      Promise.all([
        repositories.saved.getSavedCourts(),
        repositories.saved.getSavedCollections(),
        repositories.saved.getSavedEditorialCollections(),
      ]),
    '/saved',
  );

  // Nav viewer state (TASK_89) — a separate cached `/v1/me` read (this page is
  // guaranteed signed-in past `loadOrSignIn` above, so only `isMember` is new).
  const { isMember } = await getViewerAuthState();

  return (
    // Saved is private — if it rendered, the visitor is signed in. `isMember` decides
    // between the Profile and Collections nav items (TASK_89).
    <AppShell viewer={navViewerFrom({ signedIn: true, isMember })}>
      <SavedTabs
        savedCourts={savedCourts}
        savedCollections={savedCollections}
        savedEditorialCollections={savedEditorialCollections}
        initialTab={initialTab}
      />
    </AppShell>
  );
}
