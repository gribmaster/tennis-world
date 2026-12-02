'use client';

// use-billing-action — the shared browser-side hook that drives a checkout redirect
// (Feature 67; TASK_87/88 — one-time per-edition purchases). Both the paywall "Unlock"
// buttons and the court-detail unlock card use it, so the loading/error/auth behavior
// lives in ONE place.
//
// WHAT IT DOES on click:
//   1. flips to a `pending` state (the button shows a loading label + is disabled),
//   2. calls `createCheckout(edition)` through `getClientRepositories()` — whose billing
//      repo sends the httpOnly session cookie via `credentials:'include'` in `api` mode,
//   3. on success, navigates the whole browser to the returned hosted URL with
//      `window.location.assign(url)` (a full navigation to Stripe — NOT a client route),
//   4. on `AuthRequiredError` (401), routes to `/signin?redirectTo=<current path>` so the
//      user signs in and returns to where they were,
//   5. on any OTHER failure (HttpError — e.g. 404 `edition_not_found`, 409
//      `edition_not_purchasable`/`already_owned`, a 500 when the API's Stripe env is
//      unconfigured, or the mock-mode "not available" error), flips to an `error` state
//      with a calm, code-aware message and does NOT navigate.
//
// NO Stripe.js, NO publishable key, NO price id — the browser only ever receives an
// opaque hosted `url` and navigates to it. On success the page is UNLOADED (we're leaving
// for Stripe), so there is no "success" resting state to model — `pending` simply stays
// until the navigation happens (or the tab is closed). Only `error` returns control here.

import { useCallback, useState } from 'react';
import type { CheckoutSessionDTO } from '@tennis/contracts';
import { getClientRepositories } from '@/lib/repositories.client';
import { AuthRequiredError, HttpError } from '@/lib/repositories';

/** The action's UI state. `idle` → `pending` → (`error` | navigates away). */
export type BillingActionStatus = 'idle' | 'pending' | 'error';

export interface UseBillingActionResult {
  /** Current status; drives the button's label/disabled state and any error copy. */
  status: BillingActionStatus;
  /** True while the request is in flight (convenience for `status === 'pending'`). */
  pending: boolean;
  /** A safe, user-facing error message when `status === 'error'`; null otherwise. */
  error: string | null;
  /** Start a checkout for the given edition slug (or `'all'` for the bundle): creates
   *  the session and navigates to the hosted URL. */
  startCheckout: (edition: string) => Promise<void>;
}

/**
 * The path (+ query) the user is currently on, used as `redirectTo` after sign-in.
 * Read from `window.location` at click time (client-only). Falls back to '/profile' if
 * somehow unavailable (SSR guard) — a sane private landing spot.
 */
function currentPath(): string {
  if (typeof window === 'undefined') return '/profile';
  return `${window.location.pathname}${window.location.search}`;
}

/** Navigate the whole browser to a hosted (Stripe) URL. Extracted for one call site. */
function navigateTo(url: string): void {
  window.location.assign(url);
}

/** Send the user to sign in, preserving where to return via `?redirectTo`. */
function redirectToSignIn(): void {
  const back = currentPath();
  window.location.assign(`/signin?redirectTo=${encodeURIComponent(back)}`);
}

/**
 * Pull the API's stable error `code` out of an `HttpError`'s raw body text, when the
 * body is the expected `{ message, code }` JSON shape (CLAUDE.md §13 Billing). Returns
 * `undefined` on anything else (missing body, malformed JSON, no `code` field) rather
 * than throwing — a parsing hiccup must never crash the error path itself.
 */
export function parseErrorCode(bodyText: string | undefined): string | undefined {
  if (!bodyText) return undefined;
  try {
    const parsed = JSON.parse(bodyText) as { code?: unknown };
    return typeof parsed.code === 'string' ? parsed.code : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Map a checkout failure to calm, user-facing copy. Known API error codes get their own
 * sentence; anything else (including a non-`HttpError`, like the mock-mode
 * `BillingNotAvailableError`) falls back to the caller-supplied generic message. The raw
 * API/Stripe error text is never surfaced.
 */
export function messageForError(err: unknown, fallback: string): string {
  if (err instanceof HttpError) {
    const code = parseErrorCode(err.bodyText);
    if (code === 'already_owned') return 'You already own this map.';
    if (code === 'edition_not_purchasable') return "This map isn't available to buy yet.";
  }
  return fallback;
}

/**
 * Drive a checkout redirect. Returns the current status + the action. Designed for a
 * button: disable while `pending`, show `error` inline when set.
 */
export function useBillingAction(): UseBillingActionResult {
  const [status, setStatus] = useState<BillingActionStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const startCheckout = useCallback(async (edition: string): Promise<void> => {
    // Enter the loading state; the button disables itself on `pending`, which is what
    // actually prevents a double-submit (a second click while the first is in flight).
    setStatus('pending');
    setError(null);
    try {
      // The browser repo set sends the session cookie via `credentials:'include'` in
      // `api` mode; in mock mode it throws `BillingNotAvailableError`, handled below.
      const session: CheckoutSessionDTO =
        await getClientRepositories().billing.createCheckout(edition);
      // Leaving the app for the hosted page — this unloads the page; no success state.
      navigateTo(session.url);
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        // Not signed in (or session expired) — go sign in and come back here.
        redirectToSignIn();
        return; // navigating away; leave status as-is (page is unloading)
      }
      // Any other failure: show a calm inline error and stay put. The raw detail is
      // never surfaced; known codes get their own copy.
      setStatus('error');
      setError(messageForError(err, 'We couldn’t start checkout just now. Please try again in a moment.'));
    }
  }, []);

  return {
    status,
    pending: status === 'pending',
    error,
    startCheckout,
  };
}
