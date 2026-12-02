// ─────────────────────────────────────────────────────────────────────────────
// Billing configuration — a single typed read of the Stripe-relevant environment
// (Feature 65, intake §5.1/§5.4; TASK_87 reworked checkout to one-time per-edition/
// bundle purchases — subscriptions removed). Same lightweight idiom as
// `auth.config.ts`: a plain function (not a Nest provider) that reads `process.env`
// once at module wiring, so the service never re-parses env and the defaults live in
// ONE place.
//
// SECRETS LIVE HERE ONLY (intake §5.4 / §12). `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
// are server-only — NEVER behind a `NEXT_PUBLIC_*` prefix (they'd ship in the web
// bundle). The web app needs NONE of them: the redirect-to-Checkout flow hands the
// browser a hosted Stripe URL, so no publishable key and no client Stripe.js exist.
//
// WEBHOOK GATE (Feature 66): `STRIPE_WEBHOOK_SECRET` (+ the secret key) enable the
// signature-verified `POST /v1/webhooks/stripe`. It is INDEPENDENT of the checkout gate:
// the API boots with neither, and the webhook fails cleanly at request time when unset
// (§9), never at boot. Checkout still works if only the checkout config is present.
//
// PRICE IDS LIVE ELSEWHERE NOW (TASK_87): a per-edition Price id is
// `Edition.stripePriceId` (admin-set, DB column — `apps/api/src/editions`); the "all
// editions" bundle's Price id is `STRIPE_PRICE_ALL_EDITIONS`
// (`apps/api/src/editions/bundle.config.ts`). This config no longer carries any
// plan→price map — `BillingConfig.prices` / `isPlanConfigured` / `STRIPE_PRICE_MONTHLY`
// / `_QUARTERLY` / `_YEARLY` are gone. `configuredForCheckout` is now purely the
// ACCOUNT-level gate (secret key + both return URLs); the per-purchase eligibility
// (edition live? priced? already owned?) is decided in `BillingService` against the DB.
//
// TEST-ONLY STUB OVERRIDE (`STRIPE_API_BASE_URL`, TASK_87): points the Stripe SDK at a
// LOCAL stub HTTP server instead of `api.stripe.com`, via the SDK's own built-in
// `host`/`port`/`protocol` constructor options (no new dependency). Exists so
// `verify:billing-checkout` can assert the EXACT arguments `BillingService` sends to
// Stripe (mode, price id, metadata) without any live network call. Unset in every real
// environment; refused outright in production (same posture as `DEV_FORCE_MEMBERSHIP`)
// so a stray value can never silently redirect real checkout traffic.
// ─────────────────────────────────────────────────────────────────────────────

/** Where to send Stripe SDK calls — `api.stripe.com`, or (test-only) a local stub. */
export interface StripeApiBase {
  host: string;
  port: number;
  protocol: 'http' | 'https';
}

/** Parsed, defaulted billing configuration derived from `process.env`. */
export interface BillingConfig {
  /** Stripe secret API key (`sk_test_…` / `sk_live_…`). Empty string when unset. */
  stripeSecretKey: string;
  /**
   * Stripe webhook signing secret (`whsec_…`) for `POST /v1/webhooks/stripe` (Feature
   * 66). Server-only, NEVER `NEXT_PUBLIC_*`. Empty string when unset — the webhook then
   * fails SAFELY at request time (500 "webhook not configured"), never at boot, so
   * lint/typecheck/build/dev and the non-Stripe harnesses still run with no Stripe env.
   */
  stripeWebhookSecret: string;
  /**
   * Where Stripe redirects after a successful Checkout. Falls back to
   * `${webAppUrl}/profile?checkout=success` when `STRIPE_SUCCESS_URL` is unset.
   */
  successUrl: string;
  /**
   * Where Stripe redirects after a cancelled Checkout. Falls back to
   * `${webAppUrl}/profile?checkout=cancelled` when `STRIPE_CANCEL_URL` is unset.
   */
  cancelUrl: string;
  /** The web origin (shared with auth config); the URL fallbacks derive from it. */
  webAppUrl: string;
  /**
   * True when the account-level checkout prerequisites are present: secret key + both
   * return URLs (success/cancel). Derived, not an env var. Per-purchase eligibility
   * (is THIS edition/bundle currently purchasable, does the viewer already own it) is
   * decided separately in `BillingService` against the DB — this gate only catches a
   * server-side misconfiguration (missing secret/URLs), surfaced as a 500.
   */
  configuredForCheckout: boolean;
  /**
   * True when the webhook can be processed (secret key + webhook signing secret). The
   * webhook needs the SECRET KEY too (constructing a client for signature verification),
   * plus the signing secret to verify `Stripe-Signature`. Derived; the webhook service
   * reads it and returns a safe 500 when false — checkout config is independent (either
   * surface can be configured without the other).
   */
  configuredForWebhook: boolean;
  /**
   * TEST-ONLY (`STRIPE_API_BASE_URL`): overrides where the Stripe SDK sends requests.
   * `null` in every real environment — the SDK then uses its normal `api.stripe.com`
   * default. See the class header; `loadBillingConfig` refuses to boot if this is set
   * under `NODE_ENV=production`.
   */
  stripeApiBase: StripeApiBase | null;
  /**
   * Per-user rate limiting for the billing endpoints (Feature 69, intake §10). Governs
   * the lightweight IN-MEMORY limiter that guards ONLY `POST /v1/billing/checkout` — no
   * public/discovery/auth/webhook route is touched (the `POST /v1/billing/portal` budget
   * it used to also cover was removed along with that route in TASK_87B). Independent of
   * the Stripe config above (the limiter runs even with no Stripe env). Defaults are the
   * intake's suggested values.
   */
  rateLimit: BillingRateLimitConfig;
}

/** In-memory billing rate-limit knobs (Feature 69). */
export interface BillingRateLimitConfig {
  /** Fixed-window length in SECONDS. Default 600 (10 minutes, intake §10). */
  windowSeconds: number;
  /** Max `POST /v1/billing/checkout` attempts per user per window. Default 5 (intake §10). */
  checkoutMax: number;
}

/** Read + trim an env var; returns undefined for absent OR whitespace-only values. */
function strEnv(raw: string | undefined): string | undefined {
  const v = raw?.trim();
  return v && v.length > 0 ? v : undefined;
}

/**
 * Parse a positive-integer env var (rate-limit knobs), falling back to `fallback` for
 * absent / non-numeric / non-positive values. A misconfigured limit must never DISABLE
 * the limiter (0 or negative would let unlimited requests through) or crash boot — an
 * invalid value silently uses the safe default. Fractional values are floored.
 */
function positiveIntEnv(raw: string | undefined, fallback: number): number {
  const v = strEnv(raw);
  if (v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

/**
 * Parse `STRIPE_API_BASE_URL` (e.g. `http://127.0.0.1:18099`) into `{host,port,protocol}`
 * for the Stripe SDK's own constructor override. Throws (refusing boot) on a malformed
 * URL or a protocol other than http/https — a silently-ignored bad value would leave the
 * operator thinking the stub is wired up when it isn't.
 */
function parseStripeApiBase(raw: string): StripeApiBase {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`STRIPE_API_BASE_URL="${raw}" is not a valid URL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`STRIPE_API_BASE_URL="${raw}" must be http(s).`);
  }
  const protocol = url.protocol === 'https:' ? 'https' : 'http';
  const port = url.port ? Number(url.port) : protocol === 'https' ? 443 : 80;
  return { host: url.hostname, port, protocol };
}

/**
 * Build the {@link BillingConfig} from `process.env`. Reads once at module wiring
 * (BillingModule provider factory) — env is already loaded by `dotenv` in main.ts.
 * The `webAppUrl` default mirrors `auth.config.ts` so the redirect fallbacks match
 * the origin the magic link points at.
 */
export function loadBillingConfig(env: NodeJS.ProcessEnv = process.env): BillingConfig {
  const stripeSecretKey = strEnv(env.STRIPE_SECRET_KEY) ?? '';
  const stripeWebhookSecret = strEnv(env.STRIPE_WEBHOOK_SECRET) ?? '';
  const webAppUrl = strEnv(env.WEB_APP_URL) ?? 'http://localhost:3000';
  const successUrl = strEnv(env.STRIPE_SUCCESS_URL) ?? `${webAppUrl}/profile?checkout=success`;
  const cancelUrl = strEnv(env.STRIPE_CANCEL_URL) ?? `${webAppUrl}/profile?checkout=cancelled`;

  const rawStripeApiBase = strEnv(env.STRIPE_API_BASE_URL);
  if (rawStripeApiBase && env.NODE_ENV === 'production') {
    throw new Error(
      'STRIPE_API_BASE_URL is set in production — this test-only Stripe stub override ' +
        'must never run against production. Unset it.',
    );
  }
  const stripeApiBase = rawStripeApiBase ? parseStripeApiBase(rawStripeApiBase) : null;

  return {
    stripeSecretKey,
    stripeWebhookSecret,
    successUrl,
    cancelUrl,
    webAppUrl,
    configuredForCheckout:
      stripeSecretKey.length > 0 && successUrl.length > 0 && cancelUrl.length > 0,
    configuredForWebhook:
      stripeSecretKey.length > 0 && stripeWebhookSecret.length > 0,
    stripeApiBase,
    rateLimit: {
      windowSeconds: positiveIntEnv(env.BILLING_RATE_LIMIT_WINDOW_SECONDS, 600),
      checkoutMax: positiveIntEnv(env.BILLING_CHECKOUT_RATE_LIMIT_MAX, 5),
    },
  };
}

/** DI token for the singleton {@link BillingConfig} provided by BillingModule. */
export const BILLING_CONFIG = 'BILLING_CONFIG';
