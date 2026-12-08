import { z } from 'zod';
import { CollectionType } from './enums';
import { CourtSummarySchema } from './court';

// Collection DTOs (Architecture Plan §2). `count` is DERIVED from the
// CollectionCourt membership mapping, never authored as a standalone number
// (Architecture Plan §9 Risk #19).

export const CollectionSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().optional(),
  coverImageUrl: z.string(),
  type: CollectionType,
  count: z.number().int(),
  // TASK_95 — additive, required, viewer-aware: true iff every PUBLISHED court in the
  // collection satisfies `canOpenCourt` for this viewer (an empty collection is `true`).
  // Computed server-side per request from the session, same optional-auth pattern as
  // `EditionDTO.owned`/`purchasable` — NEVER authored client-side. A teaser signal only:
  // it does not change which courts a collection page shows or masks (TASK_88's
  // per-court `viewerHasAccess` is unchanged).
  viewerHasAccess: z.boolean(),
});
export type CollectionDTO = z.infer<typeof CollectionSchema>;

export const CollectionWithCourtsSchema = CollectionSchema.extend({
  courts: z.array(CourtSummarySchema),
});
export type CollectionWithCourtsDTO = z.infer<typeof CollectionWithCourtsSchema>;
