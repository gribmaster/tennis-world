import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import type { CollectionDTO } from '@tennis/contracts';
import { CurrentUser } from '../auth/auth.guard';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import type { AuthContext } from '../auth/auth.types';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { parseCollectionListQuery } from './collections.dto';
import { CollectionsService } from './collections.service';

// ─────────────────────────────────────────────────────────────────────────────
// Collections controller — public discovery endpoints under the `v1` prefix:
//   GET /v1/collections
//   GET /v1/collections/:slug
//
// `:slug` returns CollectionDTO ONLY — courts are fetched separately via
// GET /v1/courts?collection=slug. There is intentionally no /with-courts route
// and no embedded courts (prompt task 3).
//
// No route-order hazard here: there is no static sibling route under
// `/collections`, so the single dynamic `:slug` never collides.
//
// VIEWER-AWARE (TASK_95) — `OptionalAuthGuard` (never 401s, same pattern as
// `EditionsController`/`CourtsController`) so a signed-out visitor still sees every
// collection, just with `viewerHasAccess` computed against `NO_ACCESS`.
// `Cache-Control`/`Vary` are set because the response depends on the viewer — no
// shared/CDN cache may serve one viewer's response to another.
// ─────────────────────────────────────────────────────────────────────────────

@Controller('collections')
@UseGuards(OptionalAuthGuard)
export class CollectionsController {
  constructor(
    private readonly collections: CollectionsService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** GET /v1/collections?featured=&limit= */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie, Authorization')
  async list(
    @Query() query: Record<string, unknown>,
    @CurrentUser() user: AuthContext | undefined,
  ): Promise<CollectionDTO[]> {
    const access = await this.entitlements.getAccess(user?.userId ?? null);
    return this.collections.list(parseCollectionListQuery(query), access);
  }

  /** GET /v1/collections/:slug — 404 if no collection matches. */
  @Get(':slug')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie, Authorization')
  async getBySlug(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthContext | undefined,
  ): Promise<CollectionDTO> {
    const access = await this.entitlements.getAccess(user?.userId ?? null);
    return this.collections.getBySlug(slug, access);
  }
}
