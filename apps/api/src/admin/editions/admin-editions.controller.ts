import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AdminEditionDTO } from '@tennis/contracts';
import { AdminOnly } from '../auth/admin-roles.guard';
import type { RequestWithAdmin } from '../auth/admin-auth.types';
import { AdminEditionsService } from './admin-editions.service';
import { CreateEditionRequestDTO, UpdateEditionRequestDTO } from './admin-editions.dto';

// ─────────────────────────────────────────────────────────────────────────────
// AdminEditionsController (TASK_85, decision 4):
//   GET   /v1/admin/editions      → AdminEditionDTO[]
//   POST  /v1/admin/editions      → 201 AdminEditionDTO
//   PATCH /v1/admin/editions/:id  → 200 AdminEditionDTO
// ─────────────────────────────────────────────────────────────────────────────

@Controller('admin/editions')
@AdminOnly('admin')
export class AdminEditionsController {
  constructor(private readonly editions: AdminEditionsService) {}

  @Get()
  list(): Promise<AdminEditionDTO[]> {
    return this.editions.list();
  }

  @Post()
  create(
    @Body() body: CreateEditionRequestDTO,
    @Req() req: Request & RequestWithAdmin,
  ): Promise<AdminEditionDTO> {
    return this.editions.create(body, req.admin!.adminId);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: UpdateEditionRequestDTO,
    @Req() req: Request & RequestWithAdmin,
  ): Promise<AdminEditionDTO> {
    return this.editions.update(id, body, req.admin!.adminId);
  }
}
