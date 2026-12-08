import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EditionWaitlistJoinDTO } from '@tennis/contracts';
import { PrismaService } from '../prisma/prisma.service';

// ─────────────────────────────────────────────────────────────────────────────
// EditionWaitlistService (TASK_96) — the "notify me" waiting list for a
// `coming_soon` edition. Backs:
//   - `POST`/`DELETE /v1/editions/:slug/waitlist` (this service's `join`/`leave`)
//   - `GET /v1/editions`'s per-viewer `waitlisted` field (`waitlistedEditionIds`)
//
// `email` is ALWAYS the signed-in account's own email (lower-cased + trimmed) —
// callers never accept one from a request body. See CLAUDE.md §13 "Waiting
// list (TASK_96)".
// ─────────────────────────────────────────────────────────────────────────────

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

@Injectable()
export class EditionWaitlistService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Join the waiting list for a `coming_soon` edition. Idempotent — a second
   * join for the same (edition, email) is a no-op, never a duplicate row (the
   * `@@unique([editionId, email])` constraint backs this; the lookup-then-
   * upsert below is a convenience, not what makes it safe under a race — the
   * DB constraint is). Unknown slug → 404; non-`coming_soon` edition → 409.
   */
  async join(userId: string, email: string, slug: string): Promise<EditionWaitlistJoinDTO> {
    const edition = await this.prisma.edition.findUnique({
      where: { slug },
      select: { id: true, status: true },
    });
    if (!edition) {
      throw new NotFoundException(`Edition "${slug}" not found.`);
    }
    if (edition.status !== 'coming_soon') {
      throw new ConflictException('This map is already available.');
    }

    const normalizedEmail = normalizeEmail(email);
    await this.prisma.editionWaitlistEntry.upsert({
      where: { editionId_email: { editionId: edition.id, email: normalizedEmail } },
      create: { editionId: edition.id, email: normalizedEmail, userId },
      // Already on the list — nothing to change (idempotent; never re-attaches
      // a possibly-different userId on a conflict, which can't happen anyway
      // since the unique key is per-edition-per-email and `userId` only ever
      // identifies the SAME signed-in account that owns this email).
      update: {},
    });
    return { joined: true };
  }

  /**
   * Leave the waiting list. Idempotent (a second leave, or leaving an entry
   * that never existed, is still a clean 200). Deliberately NOT gated on
   * `status` — entries are KEPT once an edition goes live (CLAUDE.md §13), and
   * a user must still be able to remove their own stale entry at any time.
   * Unknown slug → 404.
   */
  async leave(userId: string, email: string, slug: string): Promise<EditionWaitlistJoinDTO> {
    const edition = await this.prisma.edition.findUnique({ where: { slug }, select: { id: true } });
    if (!edition) {
      throw new NotFoundException(`Edition "${slug}" not found.`);
    }

    const normalizedEmail = normalizeEmail(email);
    await this.prisma.editionWaitlistEntry.deleteMany({
      where: { editionId: edition.id, email: normalizedEmail, userId },
    });
    return { joined: false };
  }

  /**
   * The set of edition ids the given viewer is already on the waiting list
   * for — one grouped query, used by `EditionsService.list()` to fill each
   * row's `waitlisted` field. `userId === null` (anonymous) short-circuits to
   * an empty set with no DB read, matching `EntitlementsService.getAccess`'s
   * anonymous short-circuit.
   */
  async waitlistedEditionIds(userId: string | null): Promise<ReadonlySet<string>> {
    if (userId === null) {
      return new Set();
    }
    const rows = await this.prisma.editionWaitlistEntry.findMany({
      where: { userId },
      select: { editionId: true },
    });
    return new Set(rows.map((row) => row.editionId));
  }
}
