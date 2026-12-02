import { z } from 'zod';
import { EntitlementKind, EntitlementSource } from './enums';
import { MembershipStatus } from './user';

// ─────────────────────────────────────────────────────────────────────────────
// Billing / entitlement wire DTOs — Phase-5 groundwork (Feature 61). SHAPES ONLY:
// no endpoint, no repo, no Stripe, no behavior is added here. These exist so the
// Phase-5 features (62/63/65/67) and the web billing wiring share a single source of
// truth, and so the API can derive class-validator request classes from these types
// (imported `type`-only — the [[api-contracts-type-only-import]] rule; the zod schema
// is the structural source of truth and is NEVER imported into the API runtime).
//
// HARD PRIVACY RULE: no provider internals ever appear on the wire — no Stripe
// `cus_`/`sub_`/`pi_`/`cs_` id, no client/webhook secret, no price id. Those live on
// the server (`Entitlement.provider*`, `User.stripeCustomerId`, server-only env). A
// DTO carries only the EFFECTIVE projection + redirect URLs. All dates are ISO-8601
// strings (mobile-friendly flat JSON, same convention as the rest of @tennis/contracts).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @deprecated TASK_87 — subscriptions are removed (one-time per-edition/bundle
 * purchases replace them; there were no paying users yet). Kept exported ONLY so
 * `BillingPlanSchema`/`CheckoutRequestSchema` below (also deprecated) — and the web
 * code that still imports them — keep compiling until TASK_88 migrates the web to
 * `EditionCheckoutRequestSchema`. The API no longer reads or produces this type.
 */
export const BillingPlanKey = z.enum(['monthly', 'quarterly', 'yearly']);
/** @deprecated see {@link BillingPlanKey}. */
export type BillingPlanKey = z.infer<typeof BillingPlanKey>;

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
 * @deprecated TASK_87 — no plan is purchasable any more (see {@link BillingPlanKey}).
 * Unused by the API; kept so nothing that still imports it fails to compile.
 */
export const BillingPlanSchema = z.object({
  plan: BillingPlanKey,
  priceLabel: z.string(),
  kind: EntitlementKind,
});
/** @deprecated see {@link BillingPlanSchema}. */
export type BillingPlanDTO = z.infer<typeof BillingPlanSchema>;

/**
 * @deprecated TASK_87 — the old plan-based checkout body. The API now accepts
 * {@link EditionCheckoutRequestSchema} (`{ edition }`) instead. Kept exported,
 * UNCHANGED shape, only because the web app still constructs a `{ plan }` body
 * against this exact type until TASK_88 migrates it — do not repurpose this name.
 */
export const CheckoutRequestSchema = z.object({
  plan: BillingPlanKey,
});
/** @deprecated see {@link CheckoutRequestSchema}. */
export type CheckoutRequestDTO = z.infer<typeof CheckoutRequestSchema>;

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

/**
 * @deprecated TASK_87B — `POST /v1/billing/portal` was removed (nothing to manage in
 * the one-time-purchase model; no cancel-subscription endpoint ever existed either).
 * Kept exported, UNCHANGED shape, only because the web app still imports this type
 * until TASK_88 removes `ManageBillingButton`/`createPortalSession` from the web. The
 * API no longer has a route that produces this shape.
 */
export const CustomerPortalSessionSchema = z.object({
  url: z.string(),
});
/** @deprecated see {@link CustomerPortalSessionSchema}. */
export type CustomerPortalSessionDTO = z.infer<typeof CustomerPortalSessionSchema>;
