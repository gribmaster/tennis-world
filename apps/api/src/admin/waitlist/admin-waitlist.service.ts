import { NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AdminWaitlistEntryDTO, AdminWaitlistListResponseDTO } from '@tennis/contracts';
import { PrismaService } from '../../prisma/prisma.service';
import { logAdminMutation } from '../admin-mutation-logger';
import { buildWaitlistCsv, exceedsWaitlistCsvExportCap } from './admin-waitlist-csv';
import type { AdminWaitlistFilterQuery, AdminWaitlistListQuery } from './admin-waitlist.dto';

// ─────────────────────────────────────────────────────────────────────────────
// AdminWaitlistService (TASK_96) — the admin view of the "notify me" waiting
// list: `GET /v1/admin/waitlist` (filter + paginate), `DELETE
// /v1/admin/waitlist/:id` (GDPR erase), `GET /v1/admin/waitlist/export.csv`
// (the one and only export format — CSV, never JSON/XLSX). See CLAUDE.md §13
// "Waiting list (TASK_96)" — we send nothing ourselves; this is list + export
// only, for an operator to hand to whatever mailing tool is eventually chosen.
// ─────────────────────────────────────────────────────────────────────────────

const entrySelect = {
  id: true,
  email: true,
  userId: true,
  createdAt: true,
  edition: { select: { id: true, slug: true, name: true } },
} satisfies Prisma.EditionWaitlistEntrySelect;

type EntryRow = Prisma.EditionWaitlistEntryGetPayload<{ select: typeof entrySelect }>;

function toDTO(row: EntryRow): AdminWaitlistEntryDTO {
  return {
    id: row.id,
    email: row.email,
    edition: row.edition,
    hasAccount: row.userId !== null,
    createdAt: row.createdAt.toISOString(),
  };
}

function whereFor(query: AdminWaitlistFilterQuery): Prisma.EditionWaitlistEntryWhereInput {
  const where: Prisma.EditionWaitlistEntryWhereInput = {};
  if (query.editionId) where.editionId = query.editionId;
  if (query.q) where.email = { contains: query.q, mode: Prisma.QueryMode.insensitive };
  return where;
}

@Injectable()
export class AdminWaitlistService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: AdminWaitlistListQuery): Promise<AdminWaitlistListResponseDTO> {
    const where = whereFor(query);
    const [rows, total] = await Promise.all([
      this.prisma.editionWaitlistEntry.findMany({
        where,
        select: entrySelect,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.editionWaitlistEntry.count({ where }),
    ]);

    return {
      items: rows.map(toDTO),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** GDPR erase-on-request — removes exactly one entry. Unknown id → 404. */
  async delete(id: string, adminId: string): Promise<void> {
    const existing = await this.prisma.editionWaitlistEntry.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException(`Waitlist entry "${id}" not found.`);
    }
    await this.prisma.editionWaitlistEntry.delete({ where: { id } });
    logAdminMutation({
      adminId,
      action: 'waitlist.delete',
      targetType: 'EditionWaitlistEntry',
      targetId: id,
    });
  }

  /**
   * CSV for every row matching the filter (no paging) — `email,map,joined_at`.
   * Above `WAITLIST_CSV_EXPORT_MAX_ROWS` matching rows, refuses with 413
   * instead of building an unbounded file. When `editionId` is given, also
   * resolves that edition's slug for the caller's filename.
   */
  async exportCsv(
    query: AdminWaitlistFilterQuery,
  ): Promise<{ csv: string; editionSlug: string | null }> {
    const where = whereFor(query);
    const total = await this.prisma.editionWaitlistEntry.count({ where });
    if (exceedsWaitlistCsvExportCap(total)) {
      throw new PayloadTooLargeException(
        `${total} rows match this filter — narrow it before exporting (max 50,000).`,
      );
    }

    const [rows, edition] = await Promise.all([
      this.prisma.editionWaitlistEntry.findMany({
        where,
        select: entrySelect,
        orderBy: { createdAt: 'desc' },
      }),
      query.editionId
        ? this.prisma.edition.findUnique({ where: { id: query.editionId }, select: { slug: true } })
        : Promise.resolve(null),
    ]);

    const csv = buildWaitlistCsv(
      rows.map((row) => ({
        email: row.email,
        mapName: row.edition.name,
        joinedAt: row.createdAt.toISOString(),
      })),
    );
    return { csv, editionSlug: edition?.slug ?? null };
  }
}
