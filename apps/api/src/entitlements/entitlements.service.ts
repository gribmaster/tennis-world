import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  type EffectiveEntitlement,
  NOT_ENTITLED,
} from './entitlements.types';
import {
  buildOverrideEntitlement,
  DEV_MEMBERSHIP_OVERRIDE,
  type DevMembershipOverride,
} from './dev-membership-override';
import { ALL_ACCESS, NO_ACCESS, type EditionAccess } from './edition-access';

// ─────────────────────────────────────────────────────────────────────────────
// EntitlementsService — the ONE place "is this user currently premium?" is decided
// (Feature 62, intake §3). Every consumer (the user-profile mapper today; the future
// exact-location gate) calls this — the backlog's explicit instruction NOT to spread
// `status === 'active' && …` checks across controllers (intake §3, §3.4).
//
// Effective access is TIME-DEPENDENT (`expiresAt > now`, `startsAt <= now`) and
// MULTI-ROW (a user may hold a lapsed subscription row AND a later lifetime row), so
// it is computed on read — never a denormalized `User.isPremium` boolean that would
// drift the moment a subscription lapsed without a write (intake §3.4). One indexed
// query (`@@index([userId, status])`), then a cheap in-code time-window filter.
//
// PRIVACY: the returned `EffectiveEntitlement` carries NO row id and NO provider id —
// only the derived membership/boolean + coarse enum labels (intake §6). Provider
// columns (`providerCustomerId`/…) are never selected here.
// ─────────────────────────────────────────────────────────────────────────────

/** The shared select behind both `getEffectiveEntitlement` and `getAccess`. */
const activeRowSelect = {
  id: true,
  kind: true,
  source: true,
  startsAt: true,
  expiresAt: true,
  metadata: true,
  editionId: true,
} satisfies Prisma.EntitlementSelect;

type ActiveRow = Prisma.EntitlementGetPayload<{ select: typeof activeRowSelect }>;

@Injectable()
export class EntitlementsService {
  private readonly logger = new Logger(EntitlementsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(DEV_MEMBERSHIP_OVERRIDE)
    private readonly devMembershipOverride: DevMembershipOverride,
  ) {
    // One boot-time line when the override is active — never per-request (Task 65).
    if (this.devMembershipOverride !== null) {
      this.logger.warn(
        `[DEV] DEV_FORCE_MEMBERSHIP=${this.devMembershipOverride} — every user is ` +
          'treated as ' +
          `${this.devMembershipOverride}; real entitlements are ignored`,
      );
    }
  }

  /**
   * Collapse the user's `Entitlement` rows into the single effective answer.
   *
   * Effective rule (intake §3.2 — exactly one definition):
   *   status === 'active'  AND  startsAt <= now  AND  (expiresAt === null OR expiresAt > now)
   *
   * The user is entitled iff ANY row is effective. When several are effective, pick the
   * "strongest" deterministically for `reason`/`source`/`activeUntil`:
   *   1. prefer a NON-expiring row (`expiresAt === null` — lifetime/promo-forever),
   *   2. otherwise the one with the LATEST `expiresAt`,
   *   3. final tie-break on `id` so the result is fully deterministic.
   *
   * `membership` is derived from the winning row's `kind`: not entitled → 'free';
   * `kind=subscription` → 'subscription'; any other kind (lifetime_unlock/promo_unlock/
   * manual_grant) → 'lifetime'. If effective rows of both kinds exist, the "strongest"
   * pick above already prefers a non-expiring (lifetime-shaped) row, so lifetime takes
   * precedence over subscription when both are present.
   *
   * DEV OVERRIDE (Task 65): when `DEV_FORCE_MEMBERSHIP` is set, this short-circuits
   * BEFORE the Prisma query — no DB read at all, and no real entitlement row (even an
   * active one) can change the answer. This is the ONLY place the override is applied
   * for the display-oriented "is this user premium?" answer; `getAccess` (TASK_86)
   * applies the SAME override independently for the edition-access answer.
   */
  async getEffectiveEntitlement(userId: string): Promise<EffectiveEntitlement> {
    if (this.devMembershipOverride !== null) {
      return buildOverrideEntitlement(this.devMembershipOverride);
    }

    const effective = await this.queryActiveRows(userId);
    if (effective.length === 0) {
      return NOT_ENTITLED;
    }

    // Deterministic "strongest" pick: non-expiring beats expiring; among expiring the
    // latest expiry wins; ties broken on id. `reduce` keeps the single winner without
    // mutating/sorting the array.
    const winner = effective.reduce((best, row) =>
      this.isStronger(row, best) ? row : best,
    );

    return {
      isEntitled: true,
      membership: winner.kind === 'subscription' ? 'subscription' : 'lifetime',
      reason: winner.kind,
      source: winner.source,
      activeUntil: winner.expiresAt === null ? null : winner.expiresAt.toISOString(),
      cancelAtPeriodEnd:
        winner.kind === 'subscription' && readCancelAtPeriodEnd(winner.metadata),
    };
  }

  /**
   * TASK_86 — the ONE place "which editions can this viewer open?" is decided.
   * Replaces the old binary `isEntitled` (removed): every court-access gate in
   * this codebase now calls this, then `canOpenCourt`/`ownsEdition`
   * (edition-access.ts) — never a re-implemented check.
   *
   * `userId === null` (anonymous viewer) short-circuits to `NO_ACCESS` with no DB
   * read. Otherwise shares the EXACT same "active row" query + time-window filter
   * as `getEffectiveEntitlement` (`queryActiveRows`) — not a re-implementation —
   * and the SAME `DEV_FORCE_MEMBERSHIP` short-circuit (`subscribed` → every
   * edition, `free` → none), checked BEFORE the DB read, same as above.
   *
   * Rule (decision 1/2, docs/TASK_86_EDITION_ACCESS.md): `allEditions` is true iff
   * any active row has `editionId === null` (every kind other than
   * `edition_unlock` — lifetime/promo/manual/subscription — grants every edition,
   * including ones created later). `editionIds` collects the `editionId` of every
   * active `edition_unlock` row (the only kind the DB CHECK constraint allows to
   * carry a non-null `editionId`).
   */
  async getAccess(userId: string | null): Promise<EditionAccess> {
    if (userId === null) {
      return NO_ACCESS;
    }
    if (this.devMembershipOverride !== null) {
      return this.devMembershipOverride === 'subscribed' ? ALL_ACCESS : NO_ACCESS;
    }

    const effective = await this.queryActiveRows(userId);
    if (effective.length === 0) {
      return NO_ACCESS;
    }

    const allEditions = effective.some((r) => r.editionId === null);
    const editionIds = new Set(
      effective
        .map((r) => r.editionId)
        .filter((id): id is string => id !== null),
    );
    return { allEditions, editionIds };
  }

  /**
   * The shape `UserProfileDTO.ownedEditionSlugs`/`ownsAllEditions` need, resolved
   * from an already-computed `EditionAccess`. Shared by `auth.service.ts`
   * (verify/Google callback) and `me.service.ts` (GET/PATCH /v1/me) so neither
   * re-derives "which editions does this access cover". Lives here (rather than
   * on `EditionsService`) so those two modules need only their EXISTING
   * `EntitlementsModule` import — no new edge to `EditionsModule`.
   */
  async resolveOwnedEditionSlugs(
    access: EditionAccess,
  ): Promise<{ ownedEditionSlugs: string[]; ownsAllEditions: boolean }> {
    if (access.allEditions) {
      const all = await this.prisma.edition.findMany({ select: { slug: true } });
      return { ownedEditionSlugs: all.map((e) => e.slug), ownsAllEditions: true };
    }
    if (access.editionIds.size === 0) {
      return { ownedEditionSlugs: [], ownsAllEditions: false };
    }
    const owned = await this.prisma.edition.findMany({
      where: { id: { in: [...access.editionIds] } },
      select: { slug: true },
    });
    return { ownedEditionSlugs: owned.map((e) => e.slug), ownsAllEditions: false };
  }

  /**
   * The SHARED "active row" query + effective-window filter behind both
   * `getEffectiveEntitlement` and `getAccess` (decision 2 — must not be
   * re-implemented). One indexed read (covered by `@@index([userId, status])`);
   * the time window (`startsAt <= now`, not yet `expiresAt`) is filtered in code,
   * not SQL, so the rule lives in ONE readable place and `now` is a single
   * consistent instant across all rows. Provider/audit columns are NOT selected —
   * callers of this result never carry them (privacy, intake §6).
   */
  private async queryActiveRows(userId: string): Promise<ActiveRow[]> {
    const now = new Date();
    const rows = await this.prisma.entitlement.findMany({
      where: { userId, status: 'active' },
      select: activeRowSelect,
    });
    return rows.filter(
      (r) => r.startsAt <= now && (r.expiresAt === null || r.expiresAt > now),
    );
  }

  /**
   * Is `candidate` a strictly "stronger" effective row than `incumbent`? Encodes the
   * deterministic tie-break (intake §3.2):
   *   - a non-expiring row outranks any expiring row;
   *   - between two expiring rows, the LATER `expiresAt` wins;
   *   - exact ties (both non-expiring, or equal `expiresAt`) fall back to a stable id
   *     compare so the chosen row never depends on DB row order.
   */
  private isStronger(
    candidate: { id: string; expiresAt: Date | null },
    incumbent: { id: string; expiresAt: Date | null },
  ): boolean {
    const candForever = candidate.expiresAt === null;
    const incForever = incumbent.expiresAt === null;
    if (candForever !== incForever) {
      // Exactly one is non-expiring → that one is stronger.
      return candForever;
    }
    if (candForever && incForever) {
      // Both non-expiring → deterministic id tie-break (smaller id wins).
      return candidate.id < incumbent.id;
    }
    // Both expiring → later expiry wins; equal expiry → id tie-break.
    const candMs = candidate.expiresAt!.getTime();
    const incMs = incumbent.expiresAt!.getTime();
    if (candMs !== incMs) return candMs > incMs;
    return candidate.id < incumbent.id;
  }
}

/**
 * Read the `cancelAtPeriodEnd` flag stashed in `Entitlement.metadata` by
 * `StripeWebhookService.onSubscriptionUpdated` (a display-only boolean set alongside
 * `subscriptionStatus`; see that class's header). Defensive on shape — `metadata` is an
 * untyped `Json?` column, so anything other than a literal `true` reads as `false`
 * (never-cancelling is the safe default, and this value is only surfaced when
 * `membership === 'subscription'` in the first place).
 */
function readCancelAtPeriodEnd(metadata: Prisma.JsonValue | null): boolean {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
  return (metadata as Record<string, unknown>).cancelAtPeriodEnd === true;
}
