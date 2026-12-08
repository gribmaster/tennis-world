import type { Metadata } from 'next';
import type { EditionsResponseDTO } from '@tennis/contracts';
import { AppShell, PageContainer } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { PendingLink } from '@/components/navigation';
import { ProfileHeader, ProfileTiles, resolveMapsTileData } from '@/features/profile';
import { CheckoutStatusBanner, parseCheckoutStatus } from '@/features/billing';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { loadOrSignIn } from '@/lib/auth-redirect';

// Profile page (`/profile`) — TASK_93 item 11 replaced the TASK_61/TASK_90 two-column
// layout (avatar/name left, MAPS/SAVED/COLLECTIONS tile grid right) with ONE centred
// column at EVERY width (reference `img/profile_2.jpg` free / `img/profile_3.jpg`
// owner): `ProfileHeader` (avatar/name/email/status chip), then `ProfileTiles` (the
// collection card, saved-places list, TASK_95's Collections section, and the
// settings/log-out rows — see `ProfileTiles`' own header comment for the exact order).
//
// This is a thin SERVER component and the ONLY repository boundary on the screen. The
// only interactivity is a handful of self-contained client islands dropped into the
// tree — `ProfileMapsTileButton`/`ProfileMapsModalTrigger` (own the "My maps" modal),
// `SettingsAccountRow` (owns the edit-profile modal), `SignOutButton` — each owning its
// own state. The rest stays presentational, receiving plain props.
//
// AUTH (Feature 57): Profile is PRIVATE. In `api` mode the user/saved reads are protected
// (/v1/me/*) and carry the incoming session cookie via `getRepositoriesForRequest()`. A
// logged-out visitor's reads throw `AuthRequiredError`, which `loadOrSignIn` turns into a
// `redirect('/signin?redirectTo=/profile')` — we never render a broken/empty profile. In
// MOCK mode the protected reads never 401, so this stays the fixed mock profile.
//
// GEAR ROW: unchanged by TASK_93 — Contact us/Privacy/Terms still live on the
// `/profile/settings` screen, reached via this page-local gear icon (the wordmark itself
// is AppHeader's job). "Account settings" in `ProfileTiles` is a SEPARATE, faster entry
// point straight to the name-edit modal, not a replacement for the Settings screen.
//
// CHECKOUT BANNER: shown just under the gear row, above the centred column, so it's the
// first thing a Stripe-return visitor sees.
//
// MAPS DATA: `listEditions()` is viewer-aware (TASK_86) but optional-auth — read
// separately from the private `loadOrSignIn` `Promise.all` so a failure degrades the
// collection card (via `resolveMapsTileData`'s `editionsResponse: null` fallback)
// instead of crashing the whole profile (TASK_90 decision 4, carried into TASK_93).
// `freeFirstLiveEdition` is the SAME response's first `live` edition regardless of
// ownership — it feeds the FREE state's "Unlock the full collection" card photo; `null`
// when the read failed or nothing is live yet (the card still renders, just without a
// photo — see `UnlockCollectionCard`).
//
// NOT `overHero` — Profile has no full-bleed hero, so AppShell's header uses its
// standard solid bar + 72px offset; this page's own gear row sits below that.

export const metadata: Metadata = {
  title: 'Profile — The Tennis Map',
  description: 'Your membership, saved courts, and account.',
};

function GearGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export default async function ProfilePage({
  searchParams,
}: {
  // Next 15: `searchParams` is async and must be awaited. Used only to surface the
  // checkout status banner when Stripe's DEFAULT success/cancel URL lands here
  // (`?checkout=success|cancelled`, Feature 67) — the membership state itself still
  // comes from `/v1/me` below.
  searchParams: Promise<{ checkout?: string }>;
}) {
  const checkoutStatus = parseCheckoutStatus((await searchParams).checkout);

  // Request-scoped repos so the protected reads authenticate as the logged-in user.
  const repositories = await getRepositoriesForRequest();

  // The three private reads on this screen. Fetch once; derive; pass props down.
  // `loadOrSignIn` redirects to /signin on a 401 (logged-out, api mode); any other
  // error still surfaces. `savedCourts` is the FULL list now (TASK_93 item 11's
  // "Saved places" rows need photo/name/location, not just a count).
  // TASK_95 item 6: `getSavedEditorialCollections()` added to this SAME private
  // `Promise.all` — the Collections section's "Saved collections" group degrades
  // together with everything else on an `AuthRequiredError`, no extra boundary.
  const [user, savedCourts, userCollections, savedEditorialCollections] = await loadOrSignIn(
    () =>
      Promise.all([
        repositories.user.getCurrentUser(),
        repositories.saved.getSavedCourts(),
        repositories.saved.getSavedCollections(),
        repositories.saved.getSavedEditorialCollections(),
      ]),
    '/profile',
  );

  let editionsResponse: EditionsResponseDTO | null = null;
  try {
    editionsResponse = await repositories.courts.listEditions();
  } catch {
    editionsResponse = null;
  }
  const mapsTile = resolveMapsTileData(editionsResponse, user.ownedEditionSlugs);
  const freePreviewImageUrl =
    editionsResponse?.editions.find((edition) => edition.status === 'live')?.previewImageUrl ?? null;

  // Private page — if it rendered, the visitor is signed in. Nav viewer (TASK_89)
  // derives from the SAME `user` already loaded above, not a second read.
  const isMember = (user.ownsAllEditions ?? false) || (user.ownedEditionSlugs?.length ?? 0) > 0;

  return (
    <AppShell viewer={navViewerFrom({ signedIn: true, isMember })}>
      <PageContainer className="pt-8 pb-section-lg md:pt-11 md:pb-section-xl min-h-[70vh]">
        <div className="mx-auto max-w-[480px]">
          {/* Page-local gear row — now a circle (TASK_61). The wordmark stays AppHeader's
              job; this row only adds the Settings entry point. */}
          <div className="mb-3 flex justify-end md:mb-4">
            <PendingLink
              href="/profile/settings"
              aria-label="Settings"
              className="grid h-9 w-9 place-items-center rounded-pill border border-mist/40 bg-paper text-graphite md:h-[38px] md:w-[38px]"
            >
              <span className="md:hidden">
                <GearGlyph size={16} />
              </span>
              <span className="hidden md:inline-flex">
                <GearGlyph size={17} />
              </span>
            </PendingLink>
          </div>

          {/* Checkout status (Feature 67) — shown only when Stripe's default success/cancel
              URL lands here with `?checkout=…`. Presentational; the tiles below still
              reflect the real `/v1/editions` state. */}
          {checkoutStatus ? (
            <div className="mb-6">
              <CheckoutStatusBanner status={checkoutStatus} />
            </div>
          ) : null}

          <ProfileHeader user={user} maps={mapsTile} />

          <ProfileTiles
            user={user}
            maps={mapsTile}
            savedCourts={savedCourts}
            userCollections={userCollections}
            savedEditorialCollections={savedEditorialCollections}
            freePreviewImageUrl={freePreviewImageUrl}
          />
        </div>
      </PageContainer>
    </AppShell>
  );
}
