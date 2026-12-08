-- TASK_96 — "coming soon" waiting list.
--
-- One new, fully additive table: a visitor on a `coming_soon` edition taps
-- "Notify me", which creates a row keyed by (editionId, email) — the unique
-- index below makes a second join a no-op, never a duplicate (CLAUDE.md §13).
-- `email` is always the signed-in user's account email; `userId` is nullable
-- with `ON DELETE SET NULL` so a deleted account's entries are KEPT (an admin
-- erase request deletes the row directly instead) rather than cascading away.
-- `editionId` is `ON DELETE RESTRICT`, the same guarantee every other Edition
-- FK in this schema carries — no endpoint ever deletes an Edition.

-- CreateTable
CREATE TABLE "EditionWaitlistEntry" (
    "id" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EditionWaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EditionWaitlistEntry_editionId_createdAt_idx" ON "EditionWaitlistEntry"("editionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EditionWaitlistEntry_editionId_email_key" ON "EditionWaitlistEntry"("editionId", "email");

-- AddForeignKey
ALTER TABLE "EditionWaitlistEntry" ADD CONSTRAINT "EditionWaitlistEntry_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditionWaitlistEntry" ADD CONSTRAINT "EditionWaitlistEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

