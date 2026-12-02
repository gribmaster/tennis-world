// Billing domain — HTTP repository implementation (Feature 67, `api` data source;
// TASK_87/88 — one-time per-edition purchases).
//
// Implements the SAME `BillingRepository` interface as `MockBillingRepository`, backed
// by the PROTECTED authed billing endpoint:
//   createCheckout(edition)  → POST /v1/billing/checkout  { edition }  → { url }
//
// Thin adapter over the shared http-client's `postJson` (same as every other HTTP repo —
// it never calls `fetch` directly). The response is ONLY a hosted redirect `url` (no
// session id, no provider id, no secret — the HARD PRIVACY RULE). The web app never sees
// a Stripe price id or publishable key; it sends only the edition slug (or `'all'` for
// the bundle) and navigates to `url`.
//
// AUTH TRANSPORT: the constructor takes optional `HttpAuthOptions` and forwards them on
// every request. A browser island passes `auth: 'include'` (send the httpOnly session
// cookie — the browser can't read it from JS, so it lets fetch attach it); a server
// caller would pass `cookie`; the verification script a `bearerToken`. With NO auth the
// endpoint 401s → `AuthRequiredError`.
//
// 401 BEHAVIOR: a 401 throws `AuthRequiredError` (from the http-client) — NOT swallowed
// into a fake redirect. The client action helper catches it and routes to
// /signin?redirectTo=<current path>. Any OTHER non-2xx (404 `edition_not_found`, 409
// `edition_not_purchasable`/`already_owned`, or a 500 when the API's Stripe env is
// unconfigured) throws `HttpError`, which the caller surfaces as a safe error state
// WITHOUT navigating — `use-billing-action.ts` maps the error's `code` to calm copy.
//
// Response typing follows the "type assertion, not zod" choice documented in the other
// HTTP repositories; the DTO TYPES come from `@tennis/contracts`.
//
// `POST /v1/billing/portal` was removed (TASK_87B) — there is no portal-session method
// on this repository any more.

import type { CheckoutSessionDTO, EditionCheckoutRequestDTO } from '@tennis/contracts';
import type { BillingRepository } from '../billing/billing.repository';
import { postJson, type HttpAuthOptions } from './http-client';

export class HttpBillingRepository implements BillingRepository {
  constructor(private readonly auth: HttpAuthOptions = {}) {}

  /**
   * POST /v1/billing/checkout with `{ edition }` — start a hosted Stripe Checkout for
   * one edition (a slug), or the whole bundle (`'all'`). Returns `{ url }` (the hosted
   * redirect). Throws `AuthRequiredError` on 401, `HttpError` on any other non-2xx.
   * Only the edition SLUG is sent — never a price id.
   */
  async createCheckout(edition: string): Promise<CheckoutSessionDTO> {
    // Typed as the contract request body so the payload can't drift from `{ edition }`.
    const body: EditionCheckoutRequestDTO = { edition };
    return postJson<CheckoutSessionDTO>('/billing/checkout', body, this.auth);
  }
}
