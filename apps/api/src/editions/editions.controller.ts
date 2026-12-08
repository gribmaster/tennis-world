import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import type { EditionsResponseDTO } from '@tennis/contracts';
import { CurrentUser } from '../auth/auth.guard';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import type { AuthContext } from '../auth/auth.types';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { EditionsService } from './editions.service';

// ─────────────────────────────────────────────────────────────────────────────
// EditionsController (TASK_86) — GET /v1/editions, the ONE public edition-listing
// route this task adds. `OptionalAuthGuard` (never 401s, same pattern as
// `CourtsController`) so an anonymous visitor still sees every edition's status/
// price/counts/preview, just with `owned`/`purchasable` computed for `NO_ACCESS`.
// `Cache-Control`/`Vary` are set because the response depends on the viewer
// (decision 7) — no shared/CDN cache may serve a member's response to a guest.
// ─────────────────────────────────────────────────────────────────────────────

@Controller('editions')
@UseGuards(OptionalAuthGuard)
export class EditionsController {
  constructor(
    private readonly editions: EditionsService,
    private readonly entitlements: EntitlementsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Cookie, Authorization')
  async list(@CurrentUser() user: AuthContext | undefined): Promise<EditionsResponseDTO> {
    const userId = user?.userId ?? null;
    const access = await this.entitlements.getAccess(userId);
    return this.editions.list(access, userId);
  }
}
