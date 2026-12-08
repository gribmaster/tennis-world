import { Controller, Delete, Get, Header, HttpCode, Param, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AdminWaitlistListResponseDTO } from '@tennis/contracts';
import { AdminOnly } from '../auth/admin-roles.guard';
import type { RequestWithAdmin } from '../auth/admin-auth.types';
import { AdminWaitlistService } from './admin-waitlist.service';
import { parseAdminWaitlistFilterQuery, parseAdminWaitlistListQuery } from './admin-waitlist.dto';

// ─────────────────────────────────────────────────────────────────────────────
// AdminWaitlistController (TASK_96):
//   GET    /v1/admin/waitlist              → AdminWaitlistListResponseDTO
//   DELETE /v1/admin/waitlist/:id          → 204 (GDPR erase-on-request)
//   GET    /v1/admin/waitlist/export.csv   → text/csv (no paging, 413 above
//                                             the row cap)
//
// `export.csv` is declared BEFORE `:id` for the same reason
// `AdminCourtsController` declares `import` before its other routes — it's a
// GET, `:id`'s route is DELETE, so there is no actual ambiguity, but the
// literal segment reads clearly first regardless.
// ─────────────────────────────────────────────────────────────────────────────

@Controller('admin/waitlist')
@AdminOnly('admin')
export class AdminWaitlistController {
  constructor(private readonly waitlist: AdminWaitlistService) {}

  @Get('export.csv')
  @Header('Cache-Control', 'no-store')
  async exportCsv(
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const filter = parseAdminWaitlistFilterQuery(query);
    const { csv, editionSlug } = await this.waitlist.exportCsv(filter);

    const date = new Date().toISOString().slice(0, 10);
    const filename = `waitlist${editionSlug ? `-${editionSlug}` : ''}-${date}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    // TASK_97 carry-over C — a UTF-8 BOM so Excel detects the encoding and
    // doesn't garble non-ASCII emails; only the HTTP response body gets it,
    // `buildWaitlistCsv`'s own return value stays BOM-free (its unit contract).
    const BOM = String.fromCharCode(0xfeff);
    return BOM + csv;
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: Record<string, unknown>): Promise<AdminWaitlistListResponseDTO> {
    return this.waitlist.list(parseAdminWaitlistListQuery(query));
  }

  @Delete(':id')
  @HttpCode(204)
  async delete(
    @Param('id') id: string,
    @Req() req: Request & RequestWithAdmin,
  ): Promise<void> {
    await this.waitlist.delete(id, req.admin!.adminId);
  }
}
