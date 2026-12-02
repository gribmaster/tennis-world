import { z } from 'zod';
import { EntitlementSource } from './enums';
import { MembershipStatus } from './user';

// ─────────────────────────────────────────────────────────────────────────────
// Billing / entitlement wire DTOs — Phase-5 groundwork (Feature 61), rewritten for
// TASK_87/88's one-time per-edition purchase model. SHAPES ONLY: no endpoint, no
// repo, no behavior is added here. These exist so the API and the web billing wiring
// share a single source of truth (imported `type`-only — the
// [[api-contracts-type-only-import]] rule; the zod schema is the structural source of
// truth and is NEVER imported into the API runtime).
//
// HARD PRIVACY RULE: no provider internals ever appear on the wire — no Stripe
// `cus_`/`sub_`/`pi_`/`cs_` id, no client/webhook secret, no price id. Those live on
// the server (`Entitlement.provider*`, `User.stripeCustomerId`, server-only env). A
// DTO carries only the EFFECTIVE projection + redirect URLs. All dates are ISO-8601
// strings (mobile-friendly flat JSON, same convention as the rest of @tennis/contracts).
//
// The old recurring-plan shapes (`BillingPlanKey`/`BillingPlanSchema`/
// `CheckoutRequestSchema`, and the Customer Portal's `CustomerPortalSessionSchema`)
// were removed in TASK_88 once the web app finished migrating off them — neither the
// API nor the web imports any of them any more (confirmed by a monorepo-wide grep).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The PUBLIC projection of the server-internal effective-entitlement result
 * (intake §3.1) — what a `/v1/billing/status` read (or a folded-in `/v1/me` field)
 * would surface. Deliberately carries NO row id and NO provider id: just the derived
 * membership badge, the one `isEntitled` boolean every gate reads, the ISO expiry
 * (null = lifetime/none), and where the winning entitlement came from (null = none).
 */
export const EntitlementStatusSchema = z.object({
  membership: MembershipStatus,
  isEntitled: z.boolean(),
  /** ISO-8601 expiry of the effective entitlement; null for lifetime or no entitlement. */
  activeUntil: z.string().nullable(),
  /** Where the effective entitlement originated; null when not entitled. */
  source: EntitlementSource.nullable(),
});
export type EntitlementStatusDTO = z.infer<typeof EntitlementStatusSchema>;

/**
 * Body for `POST /v1/billing/checkout` (TASK_87 — one-time purchase model). `edition`
 * is either an Edition **slug**, or the literal `'all'` for the "every edition" bundle.
 * The client never sends a price id or amount — the server resolves the Stripe Price id
 * from the DB (per-edition `Edition.stripePriceId`) or from server-only env (the bundle's
 * `STRIPE_PRICE_ALL_EDITIONS`) and creates a one-time (`mode: 'payment'`) Checkout Session.
 */
export const EditionCheckoutRequestSchema = z.object({
  edition: z.string().min(1),
});
export type EditionCheckoutRequestDTO = z.infer<typeof EditionCheckoutRequestSchema>;

/**
 * Response of `POST /v1/billing/checkout` — the hosted Checkout redirect URL only.
 * No session id, no secret; the client just navigates to `url`.
 */
export const CheckoutSessionSchema = z.object({
  url: z.string(),
});
export type CheckoutSessionDTO = z.infer<typeof CheckoutSessionSchema>;
