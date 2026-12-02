-- TASK_85 — Editions (regional maps): data model.
--
-- Adds the `Edition` table + `EditionStatus` enum, seeds the six fixed editions,
-- and backfills every existing `Country` to the edition matching its `continent`
-- before making `Country.editionId` NOT NULL. Back-safe (CLAUDE.md §8): the new
-- FK column is added NULLABLE, backfilled, THEN tightened to NOT NULL — so this
-- applies cleanly to a database that already has Country rows (the backfill step)
-- and to a brand-new empty database (the backfill UPDATEs simply match zero rows).
--
-- Fixed ids (never re-derive these — CLAUDE.md §13): edition_europe, edition_asia,
-- edition_middle_east, edition_americas, edition_africa, edition_oceania. Only
-- Europe is `live` at launch; the rest are `coming_soon`. Middle East starts with
-- no countries — an admin moves countries into it later via
-- `PATCH /v1/admin/countries/:id/edition`. `priceCents`/`stripePriceId` start null
-- (including for the live Europe edition — "live but not purchasable" until an
-- admin sets a price, per the admin PATCH rule's documented exemption for the
-- migration's own initial state).

-- CreateEnum
CREATE TYPE "EditionStatus" AS ENUM ('coming_soon', 'live');

-- CreateTable
CREATE TABLE "Edition" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "EditionStatus" NOT NULL DEFAULT 'coming_soon',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "priceCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "stripePriceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Edition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Edition_slug_key" ON "Edition"("slug");

-- Seed the six fixed editions. Only Europe is live; the rest are coming_soon
-- (the column default). sortOrder leaves gaps of 10 for later manual reordering.
-- `updatedAt` is set explicitly (no DB default — Prisma's `@updatedAt` is managed
-- client-side; this raw INSERT supplies it directly instead).
INSERT INTO "Edition" ("id", "slug", "name", "status", "sortOrder", "updatedAt") VALUES
  ('edition_europe', 'europe', 'Europe', 'live', 10, CURRENT_TIMESTAMP),
  ('edition_asia', 'asia', 'Asia', 'coming_soon', 20, CURRENT_TIMESTAMP),
  ('edition_middle_east', 'middle-east', 'Middle East', 'coming_soon', 30, CURRENT_TIMESTAMP),
  ('edition_americas', 'americas', 'Americas', 'coming_soon', 40, CURRENT_TIMESTAMP),
  ('edition_africa', 'africa', 'Africa', 'coming_soon', 50, CURRENT_TIMESTAMP),
  ('edition_oceania', 'oceania', 'Oceania', 'coming_soon', 60, CURRENT_TIMESTAMP);

-- AlterTable: add the FK column NULLABLE first (back-safe on a populated table).
ALTER TABLE "Country" ADD COLUMN "editionId" TEXT;

-- Backfill every existing country from its continent. Middle East has no
-- continent of its own (it is carved out of Asia by an admin, later) so no
-- country backfills there by this migration.
UPDATE "Country" SET "editionId" = 'edition_europe' WHERE "continent" = 'Europe';
UPDATE "Country" SET "editionId" = 'edition_asia' WHERE "continent" = 'Asia';
UPDATE "Country" SET "editionId" = 'edition_americas' WHERE "continent" = 'Americas';
UPDATE "Country" SET "editionId" = 'edition_africa' WHERE "continent" = 'Africa';
UPDATE "Country" SET "editionId" = 'edition_oceania' WHERE "continent" = 'Oceania';

-- Tighten to NOT NULL now that every row (if any) has been backfilled.
ALTER TABLE "Country" ALTER COLUMN "editionId" SET NOT NULL;

-- AddForeignKey: never allow a Country's Edition to be deleted out from under it
-- (no endpoint ever deletes an Edition anyway — CLAUDE.md §13).
ALTER TABLE "Country" ADD CONSTRAINT "Country_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Country_editionId_idx" ON "Country"("editionId");
