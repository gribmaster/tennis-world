// ─────────────────────────────────────────────────────────────────────────────
// buildCheckoutSuccessUrl — TASK_87B decision 1. A pure function so it is unit-
// testable without a running API: the web's `/billing/return` (TASK_88) needs to
// know WHICH edition a returning checkout was for, so the success URL carries
// `edition=<slug|'all'>` as a query param. `edition` is always the validated
// `CheckoutTarget.edition` (a real Edition slug, or the literal `'all'`) — NEVER
// client-supplied text — so there is no injection surface here; `URLSearchParams`
// still encodes it as any query value would be.
//
// Built with the `URL` API (not string concatenation) so it correctly handles a
// configured success URL that already carries a query string and/or a fragment —
// `edition` is added as one more query param, the rest of the URL (including an
// existing fragment) is left exactly as configured.
// ─────────────────────────────────────────────────────────────────────────────

/** Append `edition=<slug|'all'>` to `successUrl`, preserving its existing query/fragment. */
export function buildCheckoutSuccessUrl(successUrl: string, edition: string): string {
  const url = new URL(successUrl);
  url.searchParams.set('edition', edition);
  return url.toString();
}
