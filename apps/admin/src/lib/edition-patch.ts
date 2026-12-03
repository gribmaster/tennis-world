import type { AdminEditionDTO, EditionStatus } from '@tennis/contracts';
import { centsToEuros, eurosToCents } from './edition-price';

// ─────────────────────────────────────────────────────────────────────────────
// Pure diff helper for the Maps edit drawer (TASK_91), same convention as
// `court-patch.ts`'s `buildCourtPatch` — the form always holds the full set
// of values, the PATCH only sends what actually changed.
// ─────────────────────────────────────────────────────────────────────────────

/** Mirrors the API's own `stripePriceId` shape check (`admin-editions.dto.ts`). */
export const STRIPE_PRICE_ID_PATTERN = /^price_[A-Za-z0-9]+$/;

export interface EditionFormValues {
  name: string;
  status: EditionStatus;
  /** Euros, as shown in the InputNumber — `null` means "no price set". */
  priceEuros: number | null;
  /** Empty string means "no Stripe price id set". */
  stripePriceId: string;
  sortOrder: number;
}

export interface EditionPatchPayload {
  name?: string;
  status?: EditionStatus;
  sortOrder?: number;
  priceCents?: number | null;
  stripePriceId?: string | null;
}

export function editionDetailToFormValues(edition: AdminEditionDTO): EditionFormValues {
  return {
    name: edition.name,
    status: edition.status,
    priceEuros: centsToEuros(edition.priceCents),
    stripePriceId: edition.stripePriceId ?? '',
    sortOrder: edition.sortOrder,
  };
}

export function buildEditionPatch(original: AdminEditionDTO, values: EditionFormValues): EditionPatchPayload {
  const patch: EditionPatchPayload = {};

  if (values.name !== original.name) patch.name = values.name;
  if (values.status !== original.status) patch.status = values.status;
  if (values.sortOrder !== original.sortOrder) patch.sortOrder = values.sortOrder;

  const nextPriceCents = eurosToCents(values.priceEuros);
  if (nextPriceCents !== original.priceCents) patch.priceCents = nextPriceCents;

  const nextStripePriceId = values.stripePriceId.trim().length > 0 ? values.stripePriceId.trim() : null;
  if (nextStripePriceId !== original.stripePriceId) patch.stripePriceId = nextStripePriceId;

  return patch;
}
