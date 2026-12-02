import type { EditionDTO } from '@tennis/contracts';

/** The `/courts` page's `?edition=<slug>` filter — just `{ slug, name }`, enough to
 *  render the clear chip. */
export interface ActiveEdition {
  slug: string;
  name: string;
}

/**
 * Validate a raw `?edition=` value against the real editions list (TASK_89). An
 * absent/empty param, or one naming no known edition, resolves to `null` — never an
 * error (same convention as every other filter on this screen: an unknown value is
 * silently ignored, not rejected). Pure, so the verify harness can exercise it
 * directly without a running API.
 */
export function resolveActiveEdition(
  rawEdition: string | undefined,
  editions: readonly EditionDTO[],
): ActiveEdition | null {
  if (!rawEdition) return null;
  const match = editions.find((edition) => edition.slug === rawEdition);
  return match ? { slug: match.slug, name: match.name } : null;
}
