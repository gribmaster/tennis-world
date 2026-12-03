// ─────────────────────────────────────────────────────────────────────────────
// Pure euro <-> cents helpers for the Maps edit form (TASK_91). Kept separate
// from EditionsPage.tsx so `verify-admin-ui.ts` can assert the float-safe
// conversion without rendering anything.
// ─────────────────────────────────────────────────────────────────────────────

/** `49 -> 4900`, `49.9 -> 4990`, `null/undefined -> null`. Rounds to the
 *  nearest cent so float noise (e.g. `0.1 + 0.2`) never off-by-ones the result. */
export function eurosToCents(value: number | null | undefined): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return Math.round(value * 100);
}

/** `4900 -> 49`, `4990 -> 49.9`, `null -> null`. The inverse of `eurosToCents`,
 *  used to populate the InputNumber from the stored integer cents. */
export function centsToEuros(cents: number | null | undefined): number | null {
  if (cents === null || cents === undefined) return null;
  return Math.round(cents) / 100;
}

/** `(4900, "EUR") -> "€49"`, `(4990, "EUR") -> "€49.90"`, `(null, _) -> "—"`. */
export function formatPriceCents(cents: number | null, currency: string): string {
  if (cents === null) return '—';
  const symbol = currency === 'EUR' ? '€' : `${currency} `;
  const isWhole = cents % 100 === 0;
  const amount = (cents / 100).toFixed(isWhole ? 0 : 2);
  return `${symbol}${amount}`;
}
