import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { BUNDLE_CONFIG, loadBundleConfig } from './bundle.config';
import { EditionsController } from './editions.controller';
import { EditionsService } from './editions.service';
import { EditionWaitlistController } from './edition-waitlist.controller';
import { EditionWaitlistService } from './edition-waitlist.service';

// ─────────────────────────────────────────────────────────────────────────────
// EditionsModule (TASK_86) — the PUBLIC edition surface: GET /v1/editions only.
//
// Imports AuthModule (for OptionalAuthGuard) and EntitlementsModule (for
// `getAccess`) — same one-directional pattern as CourtsModule. PrismaService is
// global, so no import needed. `resolveOwnedEditionSlugs` (the helper
// `auth.service.ts`/`me.service.ts` need for `UserProfileDTO.ownedEditionSlugs`/
// `ownsAllEditions`) deliberately lives on `EntitlementsService` instead of here
// — AuthModule and MeModule already import EntitlementsModule, so this module is
// imported ONLY by AppModule and never needs to be imported back by Auth/Me
// (no cycle to manage).
//
// BUNDLE_CONFIG is ALSO exported (TASK_87): `BillingModule` imports this module to
// read the bundle's price/Stripe-price-id for `POST /v1/billing/checkout {edition:'all'}`
// — the SAME config instance `GET /v1/editions`'s `bundle` field reads, so the two
// surfaces can never disagree about whether the bundle is configured.
// ─────────────────────────────────────────────────────────────────────────────

@Module({
  imports: [AuthModule, EntitlementsModule],
  controllers: [EditionsController, EditionWaitlistController],
  providers: [
    { provide: BUNDLE_CONFIG, useFactory: () => loadBundleConfig() },
    EditionsService,
    EditionWaitlistService,
  ],
  exports: [EditionsService, BUNDLE_CONFIG],
})
export class EditionsModule {}
