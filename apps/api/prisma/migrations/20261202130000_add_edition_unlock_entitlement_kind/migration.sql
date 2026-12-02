-- TASK_86 — Access by edition.
--
-- Adds the `edition_unlock` value to the `EntitlementKind` enum. Split into its
-- own migration (own transaction) because Postgres refuses to let a transaction
-- USE a newly-added enum value it also ADDED (CLAUDE.md §8 "ALTER TYPE … ADD
-- VALUE in a migration that also uses the value must be a separate migration" —
-- the next migration, 20261202140000_add_entitlement_edition_id, adds the CHECK
-- constraint that references this value, and runs as a separate transaction).

-- AlterEnum
ALTER TYPE "EntitlementKind" ADD VALUE 'edition_unlock';
