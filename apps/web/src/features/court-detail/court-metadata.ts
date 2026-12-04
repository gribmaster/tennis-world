import type { Metadata } from 'next';

// court-metadata — the pure derivation behind Court Detail's `generateMetadata`
// (TASK_93 item 14). Kept framework-free (no `next/headers`, no repository import) so
// it is unit-testable without a request context — the page's `generateMetadata` is the
// only caller that resolves WHICH branch applies (see `app/courts/[slug]/page.tsx`'s
// `loadCourtForViewer`); this module only shapes the `Metadata` object once that
// decision is made.
//
// A locked court's real name must not leak into the tab title or any search/share
// snippet — `openGraph`/`twitter` are set EXPLICITLY to the generic title rather than
// left unset, so no later default/template can surface the real name through them.

const GENERIC_LOCKED_TITLE = 'Premium Court — The Tennis Map';
const GENERIC_LOCKED_DESCRIPTION =
  'Unlock the map to see this court’s name, exact location and contact details.';

export interface CourtMetadataInput {
  name: string;
  country: string;
  region: string;
  surface: string;
}

/**
 * `court === null` → the generic "not found" title (the page itself still calls
 * `notFound()`). `canOpen === false` → the generic locked title/description, with NO
 * court name anywhere, including `openGraph`/`twitter`. Otherwise → the real, unchanged
 * title/description Feature 78 always built.
 */
export function buildCourtDetailMetadata(
  court: CourtMetadataInput | null,
  canOpen: boolean,
): Metadata {
  if (!court) return { title: 'Court — The Tennis Map' };

  if (!canOpen) {
    return {
      title: GENERIC_LOCKED_TITLE,
      description: GENERIC_LOCKED_DESCRIPTION,
      openGraph: { title: GENERIC_LOCKED_TITLE, description: GENERIC_LOCKED_DESCRIPTION },
      twitter: { title: GENERIC_LOCKED_TITLE, description: GENERIC_LOCKED_DESCRIPTION },
    };
  }

  const where = [court.country, court.region].filter(Boolean).join(', ');
  return {
    title: `${court.name} — The Tennis Map`,
    description: where
      ? `${court.name} — a ${court.surface.toLowerCase()} court in ${where}, from The Tennis Map atlas.`
      : `${court.name} — a ${court.surface.toLowerCase()} court from The Tennis Map atlas.`,
  };
}
