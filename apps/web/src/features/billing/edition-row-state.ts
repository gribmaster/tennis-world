import type { BundleDTO, EditionDTO } from '@tennis/contracts';

// Pure edition-row classification (TASK_88, split out in TASK_89) — deliberately NOT
// in `EditionPurchaseList.tsx` ('use client'): a React Server Components boundary
// treats every export of a `'use client'` file as a client reference, so a SERVER
// component (`app/map/page.tsx`, the editions picker) cannot call a function defined
// there even though it has no React/DOM in it at all. This plain module has no
// directive, so it is callable from both server and client code; `EditionPurchaseList`
// re-exports these for its own internal use and for existing client call sites.

export type EditionRowState = 'owned' | 'purchasable' | 'coming_soon' | 'live_not_purchasable';

/**
 * Pure classification of one edition row — no React, so this is directly unit
 * testable (see `verify-web-editions.ts`). `purchasable`/`live_not_purchasable` are
 * both "live" but only the former has a price+Stripe-id set; both read the same
 * "Coming soon" copy, so callers that only need display state can treat the two as
 * one case and callers that need to know whether a price exists can still tell them
 * apart.
 */
export function resolveEditionRowState(edition: EditionDTO): EditionRowState {
  if (edition.owned) return 'owned';
  if (edition.status !== 'live') return 'coming_soon';
  return edition.purchasable ? 'purchasable' : 'live_not_purchasable';
}

/**
 * Whether the "own every edition" bundle row should render — only when the caller
 * opted in (`showBundle`), the API actually offers one (`bundle !== null`, meaning the
 * bundle config is set AND ≥2 editions are live, per `GET /v1/editions`), and the
 * viewer doesn't already own it. Pure, so it's unit-testable without rendering
 * anything (see `verify-web-editions.ts`).
 */
export function shouldShowBundleRow(bundle: BundleDTO | null, showBundle: boolean): boolean {
  return showBundle && bundle !== null && !bundle.owned;
}
