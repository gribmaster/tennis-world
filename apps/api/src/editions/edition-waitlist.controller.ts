import { Controller, Delete, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { EditionWaitlistJoinDTO } from '@tennis/contracts';
import { AuthGuard, CurrentUser } from '../auth/auth.guard';
import type { AuthContext } from '../auth/auth.types';
import { EditionWaitlistService } from './edition-waitlist.service';

// ─────────────────────────────────────────────────────────────────────────────
// EditionWaitlistController (TASK_96) — the "notify me" sign-up for a
// `coming_soon` edition. A SEPARATE controller from `EditionsController`
// (which stays `OptionalAuthGuard`, never 401s) even though both sit under
// the same `editions` prefix — the same one-prefix-two-controllers idiom
// `MeController`/`CollectionsController` already use under `me`.
//
//   POST   /v1/editions/:slug/waitlist  → 200 { joined: true }  (idempotent)
//   DELETE /v1/editions/:slug/waitlist  → 200 { joined: false } (idempotent)
//
// SESSION REQUIRED — not optional. No request body on either route: the
// email is always the signed-in account's own email, never taken from the
// client. No rate limiter is applied — there is no existing throttling
// idiom for plain `/v1/me/*`-style authed mutations (billing/reviews each
// built their own because of Stripe/abuse-prone free text; this endpoint is
// not that), so none was invented here (CLAUDE.md §9 — don't add guards the
// task doesn't call for). No separate mutation-log line either — the
// `AdminMutationLogger` pattern is admin-only; this authed user route relies
// on the same request logging every other `/v1/me/*`-style write does.
// ─────────────────────────────────────────────────────────────────────────────

@Controller('editions')
@UseGuards(AuthGuard)
export class EditionWaitlistController {
  constructor(private readonly waitlist: EditionWaitlistService) {}

  @Post(':slug/waitlist')
  @HttpCode(200)
  join(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthContext,
  ): Promise<EditionWaitlistJoinDTO> {
    return this.waitlist.join(user.userId, user.email, slug);
  }

  @Delete(':slug/waitlist')
  @HttpCode(200)
  leave(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthContext,
  ): Promise<EditionWaitlistJoinDTO> {
    return this.waitlist.leave(user.userId, user.email, slug);
  }
}
