// Pure logic behind `WaitlistButton`/`use-waitlist-action.ts` (TASK_96) —
// deliberately NOT in a `'use client'` file, same reasoning as
// `edition-row-state.ts`'s header: a plain, directive-free module can be
// called from server code, client code, AND `verify-web-waitlist.ts`, while a
// `'use client'` file's exports are React client references everywhere else.

export type WaitlistButtonState = 'idle' | 'pending' | 'waitlisted' | 'error';

/**
 * Which of the button's four renderable states applies, given its current
 * local state. `waitlisted` wins FIRST — both `join()` and `leave()` flip it
 * OPTIMISTICALLY before the request settles (CLAUDE.md §4 rule 7), so the
 * confirmation/idle branch switches immediately on click, each still showing
 * its own in-branch spinner while `pending` stays true (a leave shows its
 * spinner on the idle "Notify me" button it optimistically switched to, not
 * a separate fifth state). `pending` next, then a stale `error` from a
 * previous attempt, else `idle`. "Guest" vs "signed-in" is NOT one of these
 * states — both render `idle`; only the click's outcome (an
 * `AuthRequiredError` redirect vs. a normal join) differs, exactly like
 * `use-billing-action.ts`.
 */
export function resolveWaitlistButtonState(input: {
  waitlisted: boolean;
  pending: boolean;
  error: string | null;
}): WaitlistButtonState {
  if (input.waitlisted) return 'waitlisted';
  if (input.pending) return 'pending';
  if (input.error) return 'error';
  return 'idle';
}

/** The `/map` path (+ `?notify=<slug>`) a guest should return to after signing
 *  up — so `WaitlistAutoJoin` finishes the join once they're back. */
export function waitlistAutoJoinPath(slug: string): string {
  return `/map?notify=${encodeURIComponent(slug)}`;
}

/** The full sign-up redirect URL a guest's join/leave click is sent to (the
 *  same `redirectTo` idiom `use-billing-action.ts` uses for `/signin`, but to
 *  `/signup` — joining a waiting list is a new-visitor action). */
export function buildWaitlistSignupRedirect(slug: string): string {
  return `/signup?redirectTo=${encodeURIComponent(waitlistAutoJoinPath(slug))}`;
}
