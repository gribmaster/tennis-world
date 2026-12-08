import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { CollectionsController } from './collections.controller';
import { CollectionsService } from './collections.service';

// PrismaService is provided globally (PrismaModule is @Global), so
// CollectionsService can inject it without importing PrismaModule here.
//
// TASK_95 — imports AuthModule (for `OptionalAuthGuard`/`CurrentUser`) and
// EntitlementsModule (for `getAccess`), same one-directional pattern as
// `EditionsModule`, so `CollectionsController` can compute each viewer's
// `viewerHasAccess` per collection.
@Module({
  imports: [AuthModule, EntitlementsModule],
  controllers: [CollectionsController],
  providers: [CollectionsService],
})
export class CollectionsModule {}
