import { z } from 'zod';
import { EditionStatus } from './enums';

// ─────────────────────────────────────────────────────────────────────────────
// Edition admin DTOs (TASK_85) — `/v1/admin/editions`. SHAPES ONLY, same
// admin-surface convention as `admin.ts` (see its header comment): imported
// `type`-only by apps/api, validated at the API boundary with local
// class-validator DTOs (`apps/api/src/admin/editions/admin-editions.dto.ts`).
//
// `stripePriceId` is admin-only — NEVER on any public response (CLAUDE.md §13).
// The public surface only ever sees `editionSlug` on a court (see `court.ts`).
// ─────────────────────────────────────────────────────────────────────────────

/** One row of `GET /v1/admin/editions`, and the response of the create/patch
 *  writes — every stored field plus the admin-only aggregate counts. */
export const AdminEditionSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: EditionStatus,
  sortOrder: z.number().int(),
  priceCents: z.number().int().nullable(),
  currency: z.string(),
  /** Admin-only — never appears on any public response. */
  stripePriceId: z.string().nullable(),
  countryCount: z.number().int(),
  publishedCourtCount: z.number().int(),
  /** Published AND `isLocked = false`. */
  freeCourtCount: z.number().int(),
  /** Published AND `isLocked = true`. */
  lockedCourtCount: z.number().int(),
  /** ISO-8601. */
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminEditionDTO = z.infer<typeof AdminEditionSchema>;

/** `{ id, slug, name }` reference — the read-only `edition` field the admin
 *  court list/detail DTOs derive from the court's country. */
export const AdminEditionRefSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
});
export type AdminEditionRefDTO = z.infer<typeof AdminEditionRefSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Public edition DTOs (TASK_86) — `GET /v1/editions`. Unlike the admin shapes
// above, these NEVER carry `stripePriceId` (CLAUDE.md §13 "Access" — checked by
// `verify:edition-access`'s recursive key scan). `price.label` is formatted
// SERVER-SIDE (no locale-dependent client formatting).
// ─────────────────────────────────────────────────────────────────────────────

/** A display price: amount + currency + a server-formatted label (e.g. "€49"). */
export const EditionPriceSchema = z.object({
  amountCents: z.number().int(),
  currency: z.string(),
  label: z.string(),
});
export type EditionPriceDTO = z.infer<typeof EditionPriceSchema>;

/** Published-court counts for one edition's countries. */
export const EditionCourtCountsSchema = z.object({
  total: z.number().int(),
  /** `!isLocked`, or `isLocked` but the viewer owns this edition. */
  open: z.number().int(),
  locked: z.number().int(),
});
export type EditionCourtCountsDTO = z.infer<typeof EditionCourtCountsSchema>;

/** One row of `GET /v1/editions` — viewer-aware (`owned`/`purchasable`/`courts.open`). */
export const EditionSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: EditionStatus,
  sortOrder: z.number().int(),
  /** `allEditions || id ∈ editionIds` for the current viewer. */
  owned: z.boolean(),
  /** `status === 'live' && price+stripePriceId set && !owned`. */
  purchasable: z.boolean(),
  /** `null` when no price is set yet (a live-but-priceless edition). */
  price: EditionPriceSchema.nullable(),
  courts: EditionCourtCountsSchema,
  /** The edition's first published FREE court's hero image, by `seedOrder`; `null` if none. */
  previewImageUrl: z.string().nullable(),
});
export type EditionDTO = z.infer<typeof EditionSchema>;

/** The "own every edition" one-time bundle. Absent (not merely `null`) from the
 *  response unless both the bundle env is configured AND ≥2 editions are `live`. */
export const BundleSchema = z.object({
  /** True iff the viewer's access already covers every edition. */
  owned: z.boolean(),
  /** `!owned` (the bundle config is already known-present whenever this DTO exists). */
  purchasable: z.boolean(),
  price: EditionPriceSchema,
});
export type BundleDTO = z.infer<typeof BundleSchema>;

/** `GET /v1/editions` response. */
export const EditionsResponseSchema = z.object({
  editions: z.array(EditionSchema),
  bundle: BundleSchema.nullable(),
});
export type EditionsResponseDTO = z.infer<typeof EditionsResponseSchema>;
