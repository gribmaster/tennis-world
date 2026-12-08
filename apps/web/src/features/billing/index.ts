// Billing feature — real payment wiring (Feature 67; TASK_87/88 — one-time per-edition
// purchases).
//
// Wires the paywall/court-detail/membership-page CTAs to the live billing endpoint:
// POST /v1/billing/checkout (hosted Stripe Checkout), through the BillingRepository
// seam. NO Stripe.js, NO publishable key, NO price id in the browser — the client sends
// only an edition slug (or `'all'` for the bundle) and navigates to an opaque hosted
// `url`. `POST /v1/billing/portal` was removed (TASK_87B) — there is no Customer
// Portal button or hook action any more.
//
// Public surface:
//   • PaywallCheckoutButton — starts checkout for one edition slug (or the bundle).
//   • EditionPurchaseList   — the shared "pick a map to unlock" list (modal + /membership).
//   • useBillingAction      — the shared hook both use (loading/error/auth states).

export { PaywallCheckoutButton } from './PaywallCheckoutButton';
export type { PaywallCheckoutButtonProps } from './PaywallCheckoutButton';

export { EditionPurchaseList } from './EditionPurchaseList';
export type { EditionPurchaseListProps } from './EditionPurchaseList';

// Exported from the plain (non-`'use client'`) module directly — TASK_89: a Server
// Component (`app/map/page.tsx`) needs to call these, and re-exporting a `'use
// client'` file's bindings does not lift the RSC client-reference boundary; importing
// from their own original, directive-free module does. See `edition-row-state.ts`.
export { resolveEditionRowState, shouldShowBundleRow } from './edition-row-state';
export type { EditionRowState } from './edition-row-state';

export { BillingReturn } from './BillingReturn';
export type { BillingReturnProps } from './BillingReturn';

export {
  CheckoutStatusBanner,
  parseCheckoutStatus,
} from './CheckoutStatusBanner';
export type {
  CheckoutStatus,
  CheckoutStatusBannerProps,
} from './CheckoutStatusBanner';

export { useBillingAction, messageForError, parseErrorCode } from './use-billing-action';
export type {
  BillingActionStatus,
  UseBillingActionResult,
} from './use-billing-action';

// TASK_96 — the "notify me" waiting list for a `coming_soon` edition.
export { WaitlistButton } from './WaitlistButton';
export type { WaitlistButtonProps } from './WaitlistButton';
export { WaitlistAutoJoin } from './WaitlistAutoJoin';
export type { WaitlistAutoJoinProps } from './WaitlistAutoJoin';
export { useWaitlistAction } from './use-waitlist-action';
export type { UseWaitlistActionResult } from './use-waitlist-action';
export {
  buildWaitlistSignupRedirect,
  resolveWaitlistButtonState,
  waitlistAutoJoinPath,
} from './waitlist-button-state';
export type { WaitlistButtonState } from './waitlist-button-state';
