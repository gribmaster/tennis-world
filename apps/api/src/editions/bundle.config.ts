// ─────────────────────────────────────────────────────────────────────────────
// Bundle config (TASK_86) — the "all editions" one-time-purchase bundle's price,
// read from env exactly once at module wiring (same lightweight idiom as
// `billing.config.ts` / `auth.config.ts`: a plain function, not a Nest provider
// class, so the service never re-parses env and the defaults live in ONE place).
//
// `ALL_EDITIONS_PRICE_CENTS` + `STRIPE_PRICE_ALL_EDITIONS` MUST be set TOGETHER —
// either both present or both absent. A boot-time refusal (not a request-time
// error) catches a half-configured bundle immediately, the same safety posture
// `loadDevMembershipOverride`/`loadTrustProxyHops` use for a misconfiguration
// that must never silently do the wrong thing.
//
// `STRIPE_PRICE_ALL_EDITIONS` is server-only — the web app NEVER sees it (same
// rule as every other Stripe Price id in this codebase, CLAUDE.md §7). `GET
// /v1/editions`'s `bundle.purchasable` is computed from this WITHOUT ever leaking
// the id itself; TASK_87 additionally injects this exact config into
// `BillingService` (via `EditionsModule`'s export) so `POST /v1/billing/checkout
// {edition:'all'}` resolves the SAME price id for the real Checkout Session.
// ─────────────────────────────────────────────────────────────────────────────

export interface BundleConfig {
  /** Display price in minor units (cents), or `null` when the bundle isn't configured. */
  priceCents: number | null;
  currency: string;
  /** Server-only — never read by any public DTO. `null` when not configured. */
  stripePriceId: string | null;
}

/** Read + trim an env var; `undefined` for absent OR whitespace-only values. */
function strEnv(raw: string | undefined): string | undefined {
  const v = raw?.trim();
  return v && v.length > 0 ? v : undefined;
}

/**
 * Build the {@link BundleConfig} from `process.env`. Throws (refusing boot) when
 * exactly one of the two env vars is set, or when `ALL_EDITIONS_PRICE_CENTS` is
 * set but not a positive integer — a half-configured or malformed bundle must
 * never silently read as "configured" or "not configured".
 */
export function loadBundleConfig(env: NodeJS.ProcessEnv = process.env): BundleConfig {
  const rawPriceCents = strEnv(env.ALL_EDITIONS_PRICE_CENTS);
  const stripePriceId = strEnv(env.STRIPE_PRICE_ALL_EDITIONS) ?? null;

  if ((rawPriceCents === undefined) !== (stripePriceId === null)) {
    throw new Error(
      'ALL_EDITIONS_PRICE_CENTS and STRIPE_PRICE_ALL_EDITIONS must be set together ' +
        '(both present, or both unset) — one is set without the other.',
    );
  }

  if (rawPriceCents === undefined) {
    return { priceCents: null, currency: 'EUR', stripePriceId: null };
  }

  const priceCents = Number(rawPriceCents);
  if (!Number.isInteger(priceCents) || priceCents < 1 || priceCents > 1_000_000) {
    throw new Error(
      `ALL_EDITIONS_PRICE_CENTS="${rawPriceCents}" must be an integer between 1 and 1,000,000.`,
    );
  }

  return { priceCents, currency: 'EUR', stripePriceId };
}

/** DI token for the singleton {@link BundleConfig} provided by EditionsModule. */
export const BUNDLE_CONFIG = 'BUNDLE_CONFIG';
