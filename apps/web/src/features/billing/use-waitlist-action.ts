'use client';

// use-waitlist-action — the shared browser-side hook behind `WaitlistButton`
// (TASK_96). Mirrors `use-billing-action.ts`'s shape (idle/pending/error,
// `AuthRequiredError` → redirect) but for the "notify me" waiting list
// instead of checkout: `POST`/`DELETE /v1/editions/:slug/waitlist`, both
// idempotent and both flipped OPTIMISTICALLY (CLAUDE.md §4 rule 7 — rolled
// back on any failure).
//
// GUEST vs SIGNED-IN is not a prop here, deliberately — exactly like
// `use-billing-action.ts`, the click always attempts the write; a guest's
// write 401s, which is caught as `AuthRequiredError` and turned into a
// redirect to `/signup` (not `/signin` — joining a waiting list is a new-
// visitor action) with `redirectTo=/map?notify=<slug>` so the auto-join flow
// (`WaitlistAutoJoin`) finishes the join right after sign-up.

import { useCallback, useState } from 'react';
import { getClientRepositories } from '@/lib/repositories.client';
import { AuthRequiredError } from '@/lib/repositories';
import { buildWaitlistSignupRedirect } from './waitlist-button-state';

export interface UseWaitlistActionResult {
  /** Current "on the list" state — seeded from the server, flipped optimistically. */
  waitlisted: boolean;
  /** True while a join/leave request is in flight. */
  pending: boolean;
  /** Calm, user-facing copy when the last request failed (non-auth failure only). */
  error: string | null;
  /** Join the waiting list. Resolves `true` iff the join actually succeeded
   *  (a guest redirect or a failure both resolve `false`, after rolling back). */
  join: () => Promise<boolean>;
  /** Leave the waiting list. */
  leave: () => Promise<void>;
}

/** Send a signed-out visitor to sign up, returning to `/map` so the auto-join
 *  flow (`WaitlistAutoJoin`) finishes the join once they're back and signed in. */
function redirectToSignUp(slug: string): void {
  window.location.assign(buildWaitlistSignupRedirect(slug));
}

const GENERIC_ERROR = "Couldn't save that — try again.";

export function useWaitlistAction(slug: string, initialWaitlisted: boolean): UseWaitlistActionResult {
  const [waitlisted, setWaitlisted] = useState(initialWaitlisted);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = useCallback(async (): Promise<boolean> => {
    if (pending || waitlisted) return waitlisted;
    setPending(true);
    setError(null);
    setWaitlisted(true); // optimistic
    try {
      await getClientRepositories().courts.joinEditionWaitlist(slug);
      return true;
    } catch (err) {
      setWaitlisted(false); // roll back
      if (err instanceof AuthRequiredError) {
        redirectToSignUp(slug);
      } else {
        setError(GENERIC_ERROR);
      }
      return false;
    } finally {
      setPending(false);
    }
  }, [pending, slug, waitlisted]);

  const leave = useCallback(async (): Promise<void> => {
    if (pending || !waitlisted) return;
    setPending(true);
    setError(null);
    setWaitlisted(false); // optimistic
    try {
      await getClientRepositories().courts.leaveEditionWaitlist(slug);
    } catch (err) {
      setWaitlisted(true); // roll back
      if (err instanceof AuthRequiredError) {
        redirectToSignUp(slug);
      } else {
        setError(GENERIC_ERROR);
      }
    } finally {
      setPending(false);
    }
  }, [pending, slug, waitlisted]);

  return { waitlisted, pending, error, join, leave };
}
