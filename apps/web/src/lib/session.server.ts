// SERVER-ONLY session-status helper — resolves whether the current visitor has an
// active session AND which editions they own, for NAVIGATION chrome (the AppHeader
// user icon: /profile vs /signin) and for Home's membership section. Per-court content
// masking (whether a locked court's name/location should be masked) now reads each
// court's own `viewerHasAccess` field (TASK_88) rather than a single account-wide
// boolean from this module — see `components/court/court-display.ts`.
//
// WHY THIS EXISTS: `AppHeader.signedIn` defaulted to `false`, so every PUBLIC page
// (home/map/journal/about/collections/…) rendered the logged-out header — the user icon
// linked to /signin even when the visitor was authenticated OR walking through STAGING
// DEMO MODE (Feature 76), where they ARE the Demo User. The private Profile/Saved pages
// hardcode `signedIn` (they only render when authed) and Court Detail derives it inline;
// this centralizes the same derivation so the public pages can share it.
//
// HOW: it goes through the EXACT SAME boundary the rest of the app uses — the
// request-scoped repositories from `getRepositoriesForRequest()`, which already merge the
// incoming session cookie AND (in demo mode) the server-only demo secret. So:
//   • real cookie session  → `GET /v1/me` 200 → signed in, owned editions from the response
//   • staging demo mode    → the merged demo secret authenticates → signed in (Demo User)
//   • logged out (api)     → 401 → `AuthRequiredError` → signed OUT, no access
//   • mock mode            → the mock user always resolves → signed in
// A 401 is the ONLY "logged out" signal; any OTHER error is re-thrown (a real API/network
// fault must not masquerade as "logged out" and silently degrade the header).
//
// CACHED PER REQUEST (TASK_88): wrapped in React's `cache()` so multiple calls within
// one request/render (e.g. a layout AND a page both needing `signedIn`) cost one
// `GET /v1/me` read, not one per call site.
//
// NO CLIENT SECRETS, NO API ROUTES: this module imports `next/headers` (transitively, via
// `getRepositoriesForRequest`), which Next marks server-only — importing it from a
// `'use client'` file is a build error. The demo secret is read only on the server (see
// demo-auth.server.ts). Only the booleans/strings this module returns cross to client
// components.

import { cache } from 'react';
import { getRepositoriesForRequest } from './repositories.server';
import { AuthRequiredError } from './repositories';

export interface ViewerAuthState {
  /** Whether the current request has an active session. */
  signedIn: boolean;
  /** `ownsAllEditions || ownedEditionSlugs.length > 0`. False when signed out. */
  isMember: boolean;
  /** Slugs of the editions this viewer owns individually (not via the bundle). */
  ownedEditionSlugs: string[];
  /** Whether the viewer owns every edition (the bundle, or an equivalent grant). */
  ownsAllEditions: boolean;
}

/**
 * Resolve the current request's sign-in state and edition ownership, off ONE
 * `GET /v1/me` read (in `api` mode). Callers that only need `signedIn` should keep using
 * `isSignedIn()` below.
 */
export const getViewerAuthState = cache(async (): Promise<ViewerAuthState> => {
  const repositories = await getRepositoriesForRequest();
  try {
    const user = await repositories.user.getCurrentUser();
    const ownedEditionSlugs = user.ownedEditionSlugs ?? [];
    const ownsAllEditions = user.ownsAllEditions ?? false;
    return {
      signedIn: true,
      isMember: ownsAllEditions || ownedEditionSlugs.length > 0,
      ownedEditionSlugs,
      ownsAllEditions,
    };
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      return { signedIn: false, isMember: false, ownedEditionSlugs: [], ownsAllEditions: false };
    }
    // A real fault (5xx, network) must surface, not be mislabeled "logged out".
    throw err;
  }
});

/**
 * Whether the current request has an active session (for the header user icon).
 *
 * Costs one `GET /v1/me` per public page render in `api` mode (cached per-request via
 * `getViewerAuthState`'s `cache()` wrapper, so a page that also needs edition ownership
 * doesn't pay for a second read). In mock mode it hits the in-memory user and always
 * returns `true`.
 */
export async function isSignedIn(): Promise<boolean> {
  return (await getViewerAuthState()).signedIn;
}
