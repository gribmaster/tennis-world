import { BadRequestException } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import type { EditionStatus } from '@tennis/contracts';

// ─────────────────────────────────────────────────────────────────────────────
// Admin edition request DTOs (TASK_85, decision 4). Same class-validator +
// global ValidationPipe idiom as the other admin DTOs (whitelist +
// forbidNonWhitelisted → an unknown field is a clean 400).
// ─────────────────────────────────────────────────────────────────────────────

export const EDITION_STATUSES = ['coming_soon', 'live'] as const;
export const EDITION_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export class CreateEditionRequestDTO {
  @IsString()
  @Matches(EDITION_SLUG_PATTERN)
  @MaxLength(40)
  slug!: string;

  @IsString()
  @MaxLength(60)
  name!: string;
}

export class UpdateEditionRequestDTO {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsIn(EDITION_STATUSES)
  status?: EditionStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;

  /** Integer 1..1,000,000, or `null` to clear. */
  @IsOptional()
  priceCents?: number | null;

  @IsOptional()
  @IsIn(['EUR'])
  currency?: string;

  /** `price_...`, or `null` to clear. */
  @IsOptional()
  stripePriceId?: string | null;
}

/** Validate the few rules a plain decorator can't express cleanly on an
 *  optional-nullable field: `priceCents` and `stripePriceId`'s shapes. Thrown
 *  errors are 400s, same as every other admin field-validation failure. */
export function validateEditionPatchShape(dto: UpdateEditionRequestDTO): void {
  if (dto.priceCents !== undefined && dto.priceCents !== null) {
    if (!Number.isInteger(dto.priceCents) || dto.priceCents < 1 || dto.priceCents > 1_000_000) {
      throw new BadRequestException('priceCents must be an integer between 1 and 1,000,000, or null.');
    }
  }
  if (dto.stripePriceId !== undefined && dto.stripePriceId !== null) {
    if (typeof dto.stripePriceId !== 'string' || !/^price_[A-Za-z0-9]+$/.test(dto.stripePriceId)) {
      throw new BadRequestException('stripePriceId must match "price_..." , or be null.');
    }
  }
  // NOTE: cannot use `Object.keys(dto).length === 0` here — with this
  // tsconfig's `target: ES2022` (→ `useDefineForClassFields` defaults to
  // true), every declared class field is defined as an OWN property
  // (value `undefined`) at construction regardless of whether the caller
  // sent it, so `Object.keys` on an empty `{}` PATCH is never empty. Check
  // each field explicitly instead.
  const touchedNothing =
    dto.name === undefined &&
    dto.status === undefined &&
    dto.sortOrder === undefined &&
    dto.priceCents === undefined &&
    dto.currency === undefined &&
    dto.stripePriceId === undefined;
  if (touchedNothing) {
    throw new BadRequestException('PATCH body must set at least one field.');
  }
}
