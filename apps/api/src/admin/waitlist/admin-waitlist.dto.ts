import { BadRequestException } from '@nestjs/common';

// ─────────────────────────────────────────────────────────────────────────────
// Manually-parsed `GET /v1/admin/waitlist[/export.csv]` query (TASK_96) — same
// convention as `admin-courts.dto.ts#parseAdminCourtListQuery`: a GET's query
// params have no metatype for the global `ValidationPipe` to validate.
// ─────────────────────────────────────────────────────────────────────────────

function str(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function positiveInt(value: unknown, fallback: number, field: string): number {
  const s = str(value);
  if (s === undefined) return fallback;
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) {
    throw new BadRequestException(`Query param "${field}" must be a positive integer (got "${s}").`);
  }
  return n;
}

export interface AdminWaitlistFilterQuery {
  editionId?: string;
  q?: string;
}

export interface AdminWaitlistListQuery extends AdminWaitlistFilterQuery {
  page: number;
  pageSize: number;
}

/** Shared by both the list and the CSV export route — `editionId`/`q` only. */
export function parseAdminWaitlistFilterQuery(raw: Record<string, unknown>): AdminWaitlistFilterQuery {
  return {
    editionId: str(raw.editionId),
    q: str(raw.q),
  };
}

export function parseAdminWaitlistListQuery(raw: Record<string, unknown>): AdminWaitlistListQuery {
  const page = positiveInt(raw.page, 1, 'page');
  const pageSize = positiveInt(raw.pageSize, 25, 'pageSize');
  if (pageSize > 100) {
    throw new BadRequestException('Query param "pageSize" must be <= 100.');
  }
  return { ...parseAdminWaitlistFilterQuery(raw), page, pageSize };
}
