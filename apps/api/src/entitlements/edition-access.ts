// ─────────────────────────────────────────────────────────────────────────────
// Edition access (TASK_86) — the pure "can this viewer open this court?" rule.
//
// Replaces the old binary "entitled or not" gate with "which editions does this
// user own". `EditionAccess` is the server-internal result of
// `EntitlementsService.getAccess` (NOT a wire DTO): `allEditions` is true when any
// active entitlement row carries a null `editionId` (lifetime/promo/manual/
// subscription — see CLAUDE.md §13 "Access"), and `editionIds` holds the id of
// every Edition an `edition_unlock` row grants, INCLUDING when `allEditions` is
// also true (a caller that only cares about "all" reads that field; `ownsEdition`/
// `canOpenCourt` handle the OR themselves either way).
//
// Every court-access gate in this codebase MUST go through `canOpenCourt` — never
// an inlined copy of `!isLocked || <own check>`. This is the ONE place the rule
// lives (mirrors `EntitlementsService.getEffectiveEntitlement`'s header comment
// for the pre-existing "is this user premium?" rule).
// ─────────────────────────────────────────────────────────────────────────────

/** Which editions a viewer can open. Anonymous viewers get `NO_ACCESS`. */
export interface EditionAccess {
  /** True when the viewer owns EVERY edition, including ones created later. */
  readonly allEditions: boolean;
  /** Ids of the individual editions the viewer owns (via `edition_unlock` rows). */
  readonly editionIds: ReadonlySet<string>;
}

/** No active entitlement at all (anonymous, or a signed-in free user). */
export const NO_ACCESS: EditionAccess = { allEditions: false, editionIds: new Set() };

/** Every edition, including ones created later (lifetime/promo/manual/subscription). */
export const ALL_ACCESS: EditionAccess = { allEditions: true, editionIds: new Set() };

/** Does `access` grant `editionId` specifically (directly, or via `allEditions`)? */
export function ownsEdition(access: EditionAccess, editionId: string): boolean {
  return access.allEditions || access.editionIds.has(editionId);
}

/**
 * Can a viewer with `access` open this court? A free (`!isLocked`) court is always
 * openable, regardless of access. A premium (`isLocked`) court requires the viewer
 * to own its edition (directly, or via `allEditions`). This is `CourtSummaryDTO`'s
 * `viewerHasAccess` — the single rule every court-gating call site in this
 * codebase shares.
 */
export function canOpenCourt(
  access: EditionAccess,
  court: { readonly isLocked: boolean; readonly editionId: string },
): boolean {
  return !court.isLocked || ownsEdition(access, court.editionId);
}
