-- TASK_86 — Access by edition.
--
-- Adds `Entitlement.editionId`, nullable, FK → Edition (`onDelete: Restrict` —
-- no endpoint ever deletes an Edition, CLAUDE.md §13). A CHECK constraint
-- enforces BOTH directions of the rule (decision 1 in docs/TASK_86_EDITION_ACCESS.md):
--   - kind = 'edition_unlock'  ⇒  editionId IS NOT NULL
--   - kind <> 'edition_unlock' ⇒  editionId IS NULL
-- `editionId = NULL` on every other kind means "all editions, including
-- editions created later" — the "allEditions" branch of EditionAccess.
--
-- Safe to run in the same transaction as this ADD COLUMN/FK/INDEX/CHECK
-- because the enum value this CHECK references ('edition_unlock') was
-- committed by the PRIOR migration's own transaction.

-- AlterTable
ALTER TABLE "Entitlement" ADD COLUMN "editionId" TEXT;

-- AddForeignKey
ALTER TABLE "Entitlement" ADD CONSTRAINT "Entitlement_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Entitlement_editionId_idx" ON "Entitlement"("editionId");

-- CheckConstraint — editionId is required for edition_unlock, forbidden otherwise.
ALTER TABLE "Entitlement" ADD CONSTRAINT "Entitlement_kind_editionId_check"
  CHECK ((kind = 'edition_unlock') = ("editionId" IS NOT NULL));
