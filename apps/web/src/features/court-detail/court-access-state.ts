// court-access-state — the pure, three-state access derivation behind Court Detail
// (TASK_98). Kept framework-free (no `next/headers`, no repository import) so it is
// unit-testable without a request context — `app/courts/[slug]/page.tsx`'s
// `loadCourtForViewer` is the only caller and supplies the three inputs from its own
// `getBySlug`/`getExactLocation`/`getViewerAuthState()` reads.
//
// THE DEFECT THIS FIXES: the page used to collapse everything that wasn't
// `exactLocation !== null` into one "locked" reading — including a signed-out visitor
// on a court that isn't premium at all (`court.isLocked === false`). A guest only lacks
// an account; the court itself is free, public content. `'free_guest'` is the new third
// reading for exactly that case — it renders the UNLOCKED layout (real name, location,
// description, gallery, review card) with no directions link and a sign-up primary
// action, never the masked "Premium Court" screen.
//
// `'locked'` stays the catch-all for everything else, INCLUDING a signed-in viewer who
// somehow gets a null exact-location on a free court (should not happen in practice, but
// the fallback must still be the safe masked reading, not a guess) and every premium
// court for a guest or free viewer.

export type CourtAccessState = 'open' | 'free_guest' | 'locked';

export interface CourtAccessStateInput {
  /** Whether the protected exact-location read returned a result (never a raw coordinate). */
  hasExactLocation: boolean;
  /** `court.isLocked` — premium CONTENT, not a per-viewer signal. */
  isLocked: boolean;
  /** `getViewerAuthState().signedIn` — the cached `/v1/me` read; never fetched again here. */
  signedIn: boolean;
}

export function resolveCourtAccessState({
  hasExactLocation,
  isLocked,
  signedIn,
}: CourtAccessStateInput): CourtAccessState {
  if (hasExactLocation) return 'open';
  if (!isLocked && !signedIn) return 'free_guest';
  return 'locked';
}
