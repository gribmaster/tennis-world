import { BadRequestException, ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AdminEditionDTO } from '@tennis/contracts';
import { PrismaService } from '../../prisma/prisma.service';
import { logAdminMutation } from '../admin-mutation-logger';
import type { CreateEditionRequestDTO, UpdateEditionRequestDTO } from './admin-editions.dto';
import { validateEditionPatchShape } from './admin-editions.dto';

// ─────────────────────────────────────────────────────────────────────────────
// AdminEditionsService (TASK_85, decision 4) — list/create/patch the regional
// "map" editions a court belongs to (through its country). See CLAUDE.md §13.
// ─────────────────────────────────────────────────────────────────────────────

const PUBLISHED = 'published' as const;

type EditionAggregateRow = Prisma.EditionGetPayload<{
  include: {
    countries: {
      select: {
        courts: { select: { status: true; isLocked: true } };
      };
    };
  };
}>;

function toDTO(row: EditionAggregateRow, waitlistCount: number): AdminEditionDTO {
  let publishedCourtCount = 0;
  let freeCourtCount = 0;
  let lockedCourtCount = 0;
  let draftCourtCount = 0;
  let countryCount = 0;
  for (const country of row.countries) {
    countryCount += 1;
    for (const court of country.courts) {
      if (court.status !== PUBLISHED) {
        // `CourtStatus` has exactly two values ('draft' | 'published' —
        // packages/contracts/src/enums.ts), so "not published" means draft.
        draftCourtCount += 1;
        continue;
      }
      publishedCourtCount += 1;
      if (court.isLocked) lockedCourtCount += 1;
      else freeCourtCount += 1;
    }
  }
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    sortOrder: row.sortOrder,
    priceCents: row.priceCents,
    currency: row.currency,
    stripePriceId: row.stripePriceId,
    countryCount,
    publishedCourtCount,
    freeCourtCount,
    lockedCourtCount,
    draftCourtCount,
    totalCourtCount: publishedCourtCount + draftCourtCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    waitlistCount,
  };
}

const aggregateInclude = {
  countries: {
    select: {
      courts: { select: { status: true, isLocked: true } },
    },
  },
} satisfies Prisma.EditionInclude;

@Injectable()
export class AdminEditionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<AdminEditionDTO[]> {
    const [rows, waitlistCounts] = await Promise.all([
      this.prisma.edition.findMany({
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: aggregateInclude,
      }),
      this.waitlistCountsByEdition(),
    ]);
    return rows.map((row) => toDTO(row, waitlistCounts.get(row.id) ?? 0));
  }

  /** `{ editionId: count }` over every `EditionWaitlistEntry` — ONE grouped
   *  query (TASK_96 decision 5 — never N+1 per edition on the list). */
  private async waitlistCountsByEdition(): Promise<Map<string, number>> {
    const rows = await this.prisma.editionWaitlistEntry.groupBy({
      by: ['editionId'],
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.editionId, row._count._all]));
  }

  async create(dto: CreateEditionRequestDTO, adminId: string): Promise<AdminEditionDTO> {
    const existing = await this.prisma.edition.findUnique({ where: { slug: dto.slug }, select: { id: true } });
    if (existing) {
      throw new ConflictException(`Edition slug "${dto.slug}" already exists.`);
    }
    if (dto.name.trim().length < 2) {
      throw new BadRequestException('name must be 2-60 characters.');
    }

    const maxRow = await this.prisma.edition.aggregate({ _max: { sortOrder: true } });
    const sortOrder = (maxRow._max.sortOrder ?? 0) + 10;

    try {
      const created = await this.prisma.edition.create({
        data: { slug: dto.slug, name: dto.name, sortOrder, status: 'coming_soon' },
        include: aggregateInclude,
      });
      logAdminMutation({
        adminId,
        action: 'edition.create',
        targetType: 'Edition',
        targetId: created.id,
        changedFields: ['slug', 'name', 'sortOrder', 'status'],
      });
      // A brand-new edition always has zero waitlist entries.
      return toDTO(created, 0);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Edition slug "${dto.slug}" already exists.`);
      }
      throw err;
    }
  }

  async update(id: string, dto: UpdateEditionRequestDTO, adminId: string): Promise<AdminEditionDTO> {
    validateEditionPatchShape(dto);

    const fresh = await this.prisma.edition.findUnique({ where: { id } });
    if (!fresh) {
      throw new NotFoundException(`Edition "${id}" not found.`);
    }

    const status = dto.status ?? fresh.status;
    const priceCents = dto.priceCents !== undefined ? dto.priceCents : fresh.priceCents;
    const stripePriceId = dto.stripePriceId !== undefined ? dto.stripePriceId : fresh.stripePriceId;

    // "Going live, or editing a live edition so that price or Stripe price id
    // becomes empty, is rejected" — the migration's own Europe-live-without-
    // price initial state is exempt because this only fires on a WRITE that
    // would (re)set status to 'live' while either field is empty; leaving a
    // live edition's price/stripePriceId UNCHANGED never re-runs this check
    // against the write (it runs against the resulting `status`/`priceCents`/
    // `stripePriceId` regardless), so an already-live-without-price edition
    // can still be PATCHed for unrelated fields... except this rule is phrased
    // as a property of the RESULTING row, so it also blocks a no-op PATCH that
    // doesn't touch price while the edition is (still) live-without-price. To
    // honor the migration exemption literally, only enforce this when the
    // caller is actually touching status/priceCents/stripePriceId.
    const touchesGate = dto.status !== undefined || dto.priceCents !== undefined || dto.stripePriceId !== undefined;
    if (touchesGate && status === 'live' && (priceCents === null || stripePriceId === null)) {
      throw new UnprocessableEntityException('A live edition needs a price and a Stripe price id.');
    }

    const updated = await this.prisma.edition.update({
      where: { id },
      data: {
        name: dto.name ?? fresh.name,
        status,
        sortOrder: dto.sortOrder ?? fresh.sortOrder,
        priceCents,
        currency: dto.currency ?? fresh.currency,
        stripePriceId,
      },
      include: aggregateInclude,
    });

    logAdminMutation({
      adminId,
      action: 'edition.update',
      targetType: 'Edition',
      targetId: id,
      changedFields: Object.keys(dto),
    });
    const waitlistCount = await this.prisma.editionWaitlistEntry.count({ where: { editionId: id } });
    return toDTO(updated, waitlistCount);
  }
}
