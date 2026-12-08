import { Inject, Injectable } from '@nestjs/common';
import type { BundleDTO, EditionDTO, EditionsResponseDTO } from '@tennis/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { ownsEdition, type EditionAccess } from '../entitlements/edition-access';
import { BUNDLE_CONFIG, type BundleConfig } from './bundle.config';
import { EditionWaitlistService } from './edition-waitlist.service';

// ─────────────────────────────────────────────────────────────────────────────
// EditionsService (TASK_86) — the PUBLIC edition surface:
//   - `GET /v1/editions` (viewer-aware: owned/purchasable/price/counts/preview)
//   - `resolveOwnedSlugs` — the small shared helper `auth.service.ts` and
//     `me.service.ts` use to fill `UserProfileDTO.ownedEditionSlugs`/
//     `ownsAllEditions` from an already-resolved `EditionAccess`, so the
//     "resolve owned edition ids → slugs" logic lives in exactly one place.
//
// Distinct from `AdminEditionsService` (admin/editions/*, TASK_85): that surface
// is privileged (`/v1/admin/editions`, carries `stripePriceId`); this one is
// public/viewer-aware and NEVER returns `stripePriceId` on any shape.
//
// PREVIEW IMAGE / COUNTS (decision 7, docs/TASK_86_EDITION_ACCESS.md): computed
// with ONE grouped query each — never one query per edition — because the
// edition list is small but this runs on every `/v1/editions` hit.
// ─────────────────────────────────────────────────────────────────────────────

const PUBLISHED = 'published' as const;

/** Format a price the same way for both an edition and the bundle (decision 7):
 *  whole euros with no decimals ("€49"), otherwise two decimals ("€49.90"). No
 *  locale-dependent formatting — this is authored server-side, once. */
function formatPriceLabel(amountCents: number, currency: string): string {
  const symbol = currency === 'EUR' ? '€' : `${currency} `;
  const whole = amountCents % 100 === 0;
  const amount = amountCents / 100;
  return `${symbol}${whole ? amount.toFixed(0) : amount.toFixed(2)}`;
}

@Injectable()
export class EditionsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BUNDLE_CONFIG) private readonly bundleConfig: BundleConfig,
    private readonly waitlist: EditionWaitlistService,
  ) {}

  /**
   * GET /v1/editions — every edition (sortOrder, name) + the bundle, viewer-aware.
   * `userId` (TASK_96) is the signed-in viewer's id, or `null` for a guest — used
   * ONLY to fill each row's `waitlisted` field; `null` never reads the waitlist
   * table (same anonymous short-circuit as `EntitlementsService.getAccess`).
   */
  async list(access: EditionAccess, userId: string | null = null): Promise<EditionsResponseDTO> {
    const [editions, courtCountsByEdition, previewByEdition, waitlistedIds] = await Promise.all([
      this.prisma.edition.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.courtCountsByEdition(),
      this.previewImageByEdition(),
      this.waitlist.waitlistedEditionIds(userId),
    ]);

    const liveCount = editions.filter((e) => e.status === 'live').length;

    const dtos: EditionDTO[] = editions.map((edition) => {
      const owned = ownsEdition(access, edition.id);
      const counts = courtCountsByEdition.get(edition.id) ?? { total: 0, locked: 0 };
      const hasPrice = edition.priceCents !== null && edition.stripePriceId !== null;
      return {
        id: edition.id,
        slug: edition.slug,
        name: edition.name,
        status: edition.status,
        sortOrder: edition.sortOrder,
        owned,
        purchasable: edition.status === 'live' && hasPrice && !owned,
        price:
          edition.priceCents !== null
            ? {
                amountCents: edition.priceCents,
                currency: edition.currency,
                label: formatPriceLabel(edition.priceCents, edition.currency),
              }
            : null,
        courts: {
          total: counts.total,
          open: owned ? counts.total : counts.total - counts.locked,
          locked: owned ? 0 : counts.locked,
        },
        previewImageUrl: previewByEdition.get(edition.id) ?? null,
        // Only a coming_soon edition ever accepts a sign-up, so this is also
        // implicitly false on every live edition even if a stale entry exists
        // (an edition that went live keeps its entries, per CLAUDE.md §13, but
        // nothing about "already launched" should still read as "waiting").
        waitlisted: edition.status === 'coming_soon' && waitlistedIds.has(edition.id),
      };
    });

    const bundle = this.buildBundle(access, liveCount);

    return { editions: dtos, bundle };
  }

  /** The bundle DTO, or `null` when not configured or fewer than 2 editions are `live`. */
  private buildBundle(access: EditionAccess, liveCount: number): BundleDTO | null {
    if (this.bundleConfig.priceCents === null || liveCount < 2) {
      return null;
    }
    return {
      owned: access.allEditions,
      purchasable: !access.allEditions,
      price: {
        amountCents: this.bundleConfig.priceCents,
        currency: this.bundleConfig.currency,
        label: formatPriceLabel(this.bundleConfig.priceCents, this.bundleConfig.currency),
      },
    };
  }

  /** `{ editionId: { total, locked } }` over PUBLISHED courts — one grouped query. */
  private async courtCountsByEdition(): Promise<
    Map<string, { total: number; locked: number }>
  > {
    const rows = await this.prisma.court.findMany({
      where: { status: PUBLISHED },
      select: { isLocked: true, country: { select: { editionId: true } } },
    });
    const byEdition = new Map<string, { total: number; locked: number }>();
    for (const row of rows) {
      const bucket = byEdition.get(row.country.editionId) ?? { total: 0, locked: 0 };
      bucket.total += 1;
      if (row.isLocked) bucket.locked += 1;
      byEdition.set(row.country.editionId, bucket);
    }
    return byEdition;
  }

  /**
   * `{ editionId: heroImageUrl }` — the FIRST published FREE court (by
   * `seedOrder`) of each edition's countries. Free courts are public, so this
   * never leaks a locked court's image. One query (ordered, grouped in code) —
   * not a query per edition.
   */
  private async previewImageByEdition(): Promise<Map<string, string>> {
    const rows = await this.prisma.court.findMany({
      where: { status: PUBLISHED, isLocked: false },
      orderBy: { seedOrder: 'asc' },
      select: {
        country: { select: { editionId: true } },
        images: { where: { isHero: true }, select: { url: true }, take: 1 },
      },
    });
    const preview = new Map<string, string>();
    for (const row of rows) {
      if (preview.has(row.country.editionId)) continue;
      const url = row.images[0]?.url;
      if (url) preview.set(row.country.editionId, url);
    }
    return preview;
  }
}
