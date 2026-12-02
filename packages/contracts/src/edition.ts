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
