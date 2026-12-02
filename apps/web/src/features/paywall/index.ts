// Paywall feature — shared, cross-screen UI (Home / Court Detail / Profile / Footer).
//
// Opens an accessible modal describing the one-time per-edition purchase model
// (TASK_87/88). Its edition rows (via the billing feature's `EditionPurchaseList`)
// start a REAL hosted Stripe Checkout: the browser navigates to a hosted `url`. There
// is still NO Stripe.js, NO publishable key, NO price id in the browser, and NO
// client-side entitlement mutation — only an edition slug is sent; fulfillment happens
// server-side via the webhook. The modal chrome (copy/benefits) stays presentational;
// prices come from `GET /v1/editions`.
//
// Public surface: drop a <PaywallTrigger> wherever an "Unlock the map" CTA is needed.
// It owns its own open/close state and renders the <PaywallModal>.
export { PaywallTrigger } from './PaywallTrigger';
export type { PaywallTriggerProps } from './PaywallTrigger';

export { PaywallModal } from './PaywallModal';
export type { PaywallModalProps } from './PaywallModal';

export { PAYWALL_COPY } from './paywall-copy';
export type { PaywallCopy, PaywallBenefit } from './paywall-copy';
