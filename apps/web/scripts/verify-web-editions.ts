/* eslint-disable no-console */
//
// TASK_88 — Web edition-access and one-time-checkout verification (NO real Stripe, NO
// browser automation). Same style/tooling as the existing `verify-web-*.ts` scripts.
//
// WHAT IT PROVES, ALWAYS-ON (no API, no Stripe, deterministic — safe for CI):
//   1. `courtDisplay` / `courtHasPublicGeo` / `courtToMarker` truth table over
//      `{ isLocked, viewerHasAccess }` — masking/pin-exclusion is driven ENTIRELY by the
//      court's own `viewerHasAccess` field now, matching `isLocked && !viewerHasAccess`.
//   2. `resolveEditionRowState` truth table over `{ owned, status, purchasable }`, and
//      `shouldShowBundleRow` over `{ bundle, showBundle }` — the two pure decisions
//      `EditionPurchaseList` renders from. NOT a DOM/render test: no script in this repo
//      renders a React tree (see each existing verify-web-*.ts's own "no DOM harness"
//      note) and `EditionPurchaseList.tsx` is a `'use client'` component whose JSX this
//      repo's `tsx`/esbuild script runner cannot transform standalone — these two pure
//      helpers are what the component's render output actually branches on, so testing
//      them directly covers the same decisions without inventing a new DOM harness.
//   3. `use-billing-action.ts`'s `messageForError`/`parseErrorCode` helpers.
//   4. `BillingReturn.tsx`'s exported `resolvesToSuccess` pure ownership check.
//   5. A repo-wide guard: `apps/web/src` must contain NONE of `viewerIsEntitled`,
//      `BillingPlanKey`, `createPortalSession`, `ManageBillingButton`, or the strings
//      "Subscription", "Billed monthly", "Quarterly", "Yearly", "/mo" outside comments.
//      The scanner is proven NOT vacuous by first running it against a seeded fixture
//      directory that DOES contain a violation (expected to be flagged), then against
//      the real source (expected clean).
//
// TOKEN-GATED (need a running API + minted sessions; SKIPPED when absent):
//   6. `GET /v1/me`'s `ownedEditionSlugs`/`ownsAllEditions` shape for a free user and an
//      entitled user (same tokens `verify-web-billing.ts` reads).
//
// ── How to run ─────────────────────────────────────────────────────────────────────
//   pnpm --filter @tennis/web verify:web-editions
//   NEXT_PUBLIC_DATA_SOURCE=api FREE_BEARER_TOKEN=<jwt> ENTITLED_BEARER_TOKEN=<jwt> \
//     pnpm --filter @tennis/web verify:web-editions
//
// Repos/components are imported by RELATIVE path (tsx doesn't read the Next tsconfig
// `paths`); the handful of `@/` imports those files make resolve via `apps/web/tsconfig.json`
// which `tsx` DOES read for path aliases used inside the imported files themselves (only
// THIS script's own imports must be relative).

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { BundleDTO, CourtSummaryDTO, EditionDTO, UserProfileDTO } from '@tennis/contracts';
import { courtDisplay } from '../src/components/court/court-display';
import { courtHasPublicGeo, courtToMarker } from '../src/features/map/map-markers';
import { resolveEditionRowState, shouldShowBundleRow } from '../src/features/billing/EditionPurchaseList';
import { messageForError, parseErrorCode } from '../src/features/billing/use-billing-action';
import { resolvesToSuccess } from '../src/features/billing/BillingReturn';
import { AuthRequiredError, HttpError } from '../src/domain/http/http-client';
import { HttpUserRepository } from '../src/domain/http/http-user.repository';

process.env.NEXT_PUBLIC_API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(HERE, '..');
const REPO_ROOT = join(WEB_ROOT, '..', '..');
const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

// ── Tiny assertion harness (matches the other verify-web-*.ts scripts) ────────────────
interface CheckResult {
  readonly name: string;
  readonly ok: boolean;
  readonly detail?: string;
}
const results: CheckResult[] = [];
let skipped = 0;

function record(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok, detail });
  const tag = ok ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m';
  console.log(`  ${tag}  ${name}`);
  if (!ok && detail) for (const line of detail.split('\n')) console.log(`        ${line}`);
}
function expectTrue(name: string, ok: boolean, detail?: string): void {
  record(name, ok, ok ? undefined : detail);
}
function skip(name: string, why: string): void {
  skipped += 1;
  console.log(`  \x1b[33mSKIP\x1b[0m  ${name}`);
  console.log(`        ${why}`);
}
function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ── Fixtures ────────────────────────────────────────────────────────────────────────

function court(overrides: Partial<CourtSummaryDTO> = {}): CourtSummaryDTO {
  return {
    id: 'c1',
    slug: 'c1',
    name: 'Real Name',
    country: 'Country',
    region: 'Region',
    surface: 'Clay',
    setting: 'Park',
    access: 'Club',
    indoorOutdoor: 'Outdoor',
    isScenic: false,
    isFeatured: false,
    isLocked: false,
    editionSlug: 'europe',
    viewerHasAccess: true,
    tags: [],
    heroImageUrl: '/placeholders/ben-hershey-K9HgyI3qmqA-unsplash.jpg',
    mapCoords: [0.5, 0.5],
    approxLat: 10,
    approxLng: 10,
    ...overrides,
  };
}

function edition(overrides: Partial<EditionDTO> = {}): EditionDTO {
  return {
    id: 'edition_europe',
    slug: 'europe',
    name: 'Europe',
    status: 'live',
    sortOrder: 10,
    owned: false,
    purchasable: true,
    price: { amountCents: 4900, currency: 'EUR', label: '€49' },
    courts: { total: 10, open: 2, locked: 8 },
    previewImageUrl: null,
    waitlisted: false,
    ...overrides,
  };
}

async function main(): Promise<void> {
  console.log('TASK_88 — Web edition-access and checkout verification (no real Stripe)');
  console.log(`API base (token-gated checks): ${API_BASE}\n`);

  console.log('1. courtDisplay / courtHasPublicGeo / courtToMarker truth table');
  truthTableChecks();

  console.log('\n2. resolveEditionRowState / shouldShowBundleRow truth tables');
  editionRowStateChecks();

  console.log('\n3. use-billing-action error-message mapping');
  errorMappingChecks();

  console.log('\n4. BillingReturn.resolvesToSuccess');
  resolvesToSuccessChecks();

  console.log('\n5. Repo-wide guard — no leftover plan/portal/entitlement-boolean traces');
  guardChecks();

  console.log('\nToken-gated: GET /v1/me ownership shape');
  const apiReachable = await preflight();
  await ownershipShapeCheck(apiReachable, process.env.FREE_BEARER_TOKEN?.trim(), 'FREE_BEARER_TOKEN', false);
  await ownershipShapeCheck(apiReachable, process.env.ENTITLED_BEARER_TOKEN?.trim(), 'ENTITLED_BEARER_TOKEN', true);

  summarize();
}

// ── 1. courtDisplay / courtHasPublicGeo / courtToMarker ────────────────────────────────

function truthTableChecks(): void {
  for (const isLocked of [false, true]) {
    for (const viewerHasAccess of [false, true]) {
      const c = court({ isLocked, viewerHasAccess });
      const display = courtDisplay(c);
      const expectMasked = isLocked && !viewerHasAccess;
      expectTrue(
        `courtDisplay: isLocked=${isLocked} viewerHasAccess=${viewerHasAccess} → masked=${expectMasked}`,
        display.masked === expectMasked && display.locked === isLocked,
        `got masked=${display.masked} locked=${display.locked}`,
      );

      const hasGeo = courtHasPublicGeo(c);
      const expectGeo = !expectMasked; // court() fixture always carries approx geo
      expectTrue(
        `courtHasPublicGeo: isLocked=${isLocked} viewerHasAccess=${viewerHasAccess} → ${expectGeo}`,
        hasGeo === expectGeo,
        `got ${hasGeo}`,
      );

      const marker = courtToMarker(c);
      expectTrue(
        `courtToMarker: isLocked=${isLocked} viewerHasAccess=${viewerHasAccess} → ${expectGeo ? 'a marker' : 'null'}`,
        expectGeo ? marker !== null : marker === null,
        `got ${marker === null ? 'null' : JSON.stringify(marker)}`,
      );
    }
  }

  // No approx geo at all ⇒ excluded regardless of lock/access state.
  const noGeo = court({ approxLat: undefined, approxLng: undefined });
  expectTrue('courtHasPublicGeo: no approx geo at all → false', courtHasPublicGeo(noGeo) === false);
  expectTrue('courtToMarker: no approx geo at all → null', courtToMarker(noGeo) === null);
}

// ── 2. resolveEditionRowState / shouldShowBundleRow ────────────────────────────────────

function editionRowStateChecks(): void {
  expectTrue(
    'owned edition → owned (regardless of status/purchasable)',
    resolveEditionRowState(edition({ owned: true, status: 'coming_soon', purchasable: false })) === 'owned',
  );
  expectTrue(
    'live + purchasable, not owned → purchasable',
    resolveEditionRowState(edition({ owned: false, status: 'live', purchasable: true })) === 'purchasable',
  );
  expectTrue(
    'live, priceless/not purchasable, not owned → live_not_purchasable',
    resolveEditionRowState(edition({ owned: false, status: 'live', purchasable: false })) === 'live_not_purchasable',
  );
  expectTrue(
    'coming_soon, not owned → coming_soon',
    resolveEditionRowState(edition({ owned: false, status: 'coming_soon', purchasable: false })) === 'coming_soon',
  );

  const bundle = (overrides: Partial<BundleDTO> = {}): BundleDTO => ({
    owned: false,
    purchasable: true,
    price: { amountCents: 9900, currency: 'EUR', label: '€99' },
    ...overrides,
  });
  expectTrue('bundle=null → never shown, even with showBundle=true', shouldShowBundleRow(null, true) === false);
  expectTrue('bundle present, unowned, showBundle=false → hidden', shouldShowBundleRow(bundle(), false) === false);
  expectTrue('bundle present, unowned, showBundle=true → shown', shouldShowBundleRow(bundle(), true) === true);
  expectTrue(
    'bundle present but already owned, showBundle=true → hidden',
    shouldShowBundleRow(bundle({ owned: true }), true) === false,
  );
}

// ── 3. use-billing-action error mapping ────────────────────────────────────────────────

function errorMappingChecks(): void {
  const fallback = 'generic fallback message';
  expectTrue(
    'already_owned code → "You already own this map."',
    messageForError(new HttpError(409, '/billing/checkout', JSON.stringify({ code: 'already_owned' })), fallback) ===
      'You already own this map.',
  );
  expectTrue(
    'edition_not_purchasable code → "This map isn\'t available to buy yet."',
    messageForError(new HttpError(409, '/billing/checkout', JSON.stringify({ code: 'edition_not_purchasable' })), fallback) ===
      "This map isn't available to buy yet.",
  );
  expectTrue(
    'unknown code → falls back to the generic message',
    messageForError(new HttpError(500, '/billing/checkout', JSON.stringify({ code: 'something_else' })), fallback) === fallback,
  );
  expectTrue(
    'malformed JSON body → falls back, never throws',
    messageForError(new HttpError(500, '/billing/checkout', '{not json'), fallback) === fallback,
  );
  expectTrue(
    'non-HttpError (e.g. mock BillingNotAvailableError) → falls back',
    messageForError(new Error('mock mode'), fallback) === fallback,
  );
  expectTrue('parseErrorCode: missing body → undefined', parseErrorCode(undefined) === undefined);
  expectTrue('parseErrorCode: malformed JSON → undefined (no throw)', parseErrorCode('{broken') === undefined);
  expectTrue(
    'parseErrorCode: well-formed body → the code field',
    parseErrorCode(JSON.stringify({ message: 'x', code: 'already_owned' })) === 'already_owned',
  );
}

// ── 4. BillingReturn.resolvesToSuccess ─────────────────────────────────────────────────

function resolvesToSuccessChecks(): void {
  const owner = (slugs: string[], all: boolean): Pick<UserProfileDTO, 'ownedEditionSlugs' | 'ownsAllEditions'> => ({
    ownedEditionSlugs: slugs,
    ownsAllEditions: all,
  });

  expectTrue('exact owned slug → success', resolvesToSuccess(owner(['europe'], false), 'europe') === true);
  expectTrue('different owned slug → NOT success', resolvesToSuccess(owner(['asia'], false), 'europe') === false);
  expectTrue("'all' param + ownsAllEditions → success", resolvesToSuccess(owner([], true), 'all') === true);
  expectTrue("'all' param without ownsAllEditions → NOT success", resolvesToSuccess(owner(['europe'], false), 'all') === false);
  expectTrue('ownsAllEditions covers any specific slug too', resolvesToSuccess(owner([], true), 'europe') === true);
  expectTrue('no param + some access → success (any access)', resolvesToSuccess(owner(['europe'], false), null) === true);
  expectTrue('no param + zero access → NOT success', resolvesToSuccess(owner([], false), null) === false);
  // A param this function can't recognize (not 'all', not owned) is treated the same as
  // "owns a different edition" — there is no editions list here to tell "unknown slug"
  // apart from "a real slug not owned yet", and collapsing them is what keeps the
  // "never success just because of a different edition" rule honest. See the
  // function's own doc comment in BillingReturn.tsx.
  expectTrue(
    "a param owning nothing matching → NOT success (never success by coincidence)",
    resolvesToSuccess(owner(['europe'], false), 'not-a-real-slug') === false,
  );
}

// ── 5. Repo-wide guard ──────────────────────────────────────────────────────────────────

const FORBIDDEN_IDENTIFIERS = ['viewerIsEntitled', 'BillingPlanKey', 'createPortalSession', 'ManageBillingButton'];

// Plain substrings would false-positive on unrelated code — e.g. "/mo" as a bare
// substring matches the "/mo" inside a relative import path like `'./mock-court...'`.
// Each pattern below is a real regex so "/mo" can require a word boundary after it
// (so "$9/mo" matches but "./mock-" does not); the rest are specific enough as exact
// substrings that a regex is just belt-and-braces.
const FORBIDDEN_STRING_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'Subscription', pattern: /Subscription/ },
  { label: 'Billed monthly', pattern: /Billed monthly/ },
  { label: 'Quarterly', pattern: /Quarterly/ },
  { label: 'Yearly', pattern: /Yearly/ },
  { label: '/mo', pattern: /\/mo\b/ },
];

/** Strip line comments and block comments (best-effort, not a real parser — matches
 *  the text-scan granularity `verify-web-billing.ts` already uses elsewhere). */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function listTsFiles(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listTsFiles(full, acc);
    else if (/\.tsx?$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function scanForForbiddenText(dir: string): Array<{ file: string; pattern: string }> {
  const findings: Array<{ file: string; pattern: string }> = [];
  for (const file of listTsFiles(dir)) {
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const identifier of FORBIDDEN_IDENTIFIERS) {
      if (code.includes(identifier)) findings.push({ file, pattern: identifier });
    }
    for (const { label, pattern } of FORBIDDEN_STRING_PATTERNS) {
      if (pattern.test(code)) findings.push({ file, pattern: label });
    }
  }
  return findings;
}

function guardChecks(): void {
  // Prove the scanner is not vacuous: a seeded fixture directory WITH a violation must
  // be flagged. Built in the OS temp dir (never under apps/web/src), cleaned up after.
  const fixtureDir = mkdtempSync(join(tmpdir(), 'tennis-guard-fixture-'));
  try {
    writeFileSync(
      join(fixtureDir, 'bad.ts'),
      "export type Plan = BillingPlanKey;\nexport const label = 'Billed monthly';\n",
    );
    const seededFindings = scanForForbiddenText(fixtureDir);
    expectTrue(
      'guard scanner detects a seeded violation (BillingPlanKey, Billed monthly)',
      seededFindings.length === 2,
      `found: ${JSON.stringify(seededFindings)}`,
    );

    // And a comment-only mention must NOT be flagged (the guard excludes comments by
    // design — a historical "we removed ManageBillingButton" note stays legal).
    writeFileSync(join(fixtureDir, 'bad.ts'), '// ManageBillingButton no longer exists\nexport const x = 1;\n');
    const commentOnlyFindings = scanForForbiddenText(fixtureDir);
    expectTrue(
      'guard scanner ignores a comment-only mention of a forbidden identifier',
      commentOnlyFindings.filter((f) => f.file.endsWith('bad.ts')).length === 0,
      `found: ${JSON.stringify(commentOnlyFindings)}`,
    );

    writeFileSync(join(fixtureDir, 'clean.ts'), "export const x = 1; // a harmless comment\n");
    rmSync(join(fixtureDir, 'bad.ts'));
    const cleanFindings = scanForForbiddenText(fixtureDir);
    expectTrue('guard scanner reports clean once the violation is removed', cleanFindings.length === 0);
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }

  // The real check: apps/web/src must be clean.
  const realFindings = scanForForbiddenText(join(WEB_ROOT, 'src'));
  expectTrue(
    'apps/web/src has NO viewerIsEntitled / BillingPlanKey / createPortalSession / ManageBillingButton / Subscription / Billed monthly / Quarterly / Yearly / /mo outside comments',
    realFindings.length === 0,
    realFindings.length
      ? realFindings.map((f) => `${f.file.replace(REPO_ROOT, '.')}: ${f.pattern}`).join('\n')
      : undefined,
  );
}

// ── Token-gated: GET /v1/me ownership shape ───────────────────────────────────────────

async function preflight(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/courts`, { headers: { accept: 'application/json' } });
    return res.ok;
  } catch {
    return false;
  }
}

async function ownershipShapeCheck(
  apiReachable: boolean,
  token: string | undefined,
  envName: string,
  expectAnyAccess: boolean,
): Promise<void> {
  const name = `GET /v1/me ownership shape via ${envName} (expect ${expectAnyAccess ? 'some' : 'no'} access)`;
  if (!token) {
    skip(name, `set ${envName} to a signed-in user's bearer token.`);
    return;
  }
  if (!apiReachable) {
    skip(name, `API not reachable at ${API_BASE}; start it to run this.`);
    return;
  }
  try {
    const user = await new HttpUserRepository({ bearerToken: token }).getCurrentUser();
    const slugsOk = user.ownedEditionSlugs === undefined || Array.isArray(user.ownedEditionSlugs);
    const allOk = user.ownsAllEditions === undefined || typeof user.ownsAllEditions === 'boolean';
    const owns = (user.ownsAllEditions ?? false) || (user.ownedEditionSlugs ?? []).length > 0;
    expectTrue(
      name,
      slugsOk && allOk && owns === expectAnyAccess,
      `ownedEditionSlugs=${JSON.stringify(user.ownedEditionSlugs)} ownsAllEditions=${String(user.ownsAllEditions)}`,
    );
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      expectTrue(name, false, `unexpected 401 — token may be invalid/expired: ${describeError(err)}`);
      return;
    }
    expectTrue(name, false, `read /v1/me threw: ${describeError(err)}`);
  }
}

function summarize(): void {
  const failed = results.filter((r) => !r.ok);
  console.log('\n──────────────────────────────────────────────');
  console.log(
    `Total checks: ${results.length}   Passed: ${results.length - failed.length}   Failed: ${failed.length}   Skipped: ${skipped}`,
  );
  if (failed.length) {
    console.log('\nFailing checks:');
    for (const f of failed) console.log(`  - ${f.name}`);
    console.log('\n\x1b[31mVERIFICATION FAILED\x1b[0m\n');
    process.exit(1);
  }
  console.log(
    '\n\x1b[32mVERIFICATION PASSED — per-court access reads viewerHasAccess, edition checkout wired, no subscription-era traces left.\x1b[0m\n',
  );
  if (skipped) {
    console.log(
      `\x1b[33mNote:\x1b[0m ${skipped} token-gated check(s) skipped. Supply FREE_BEARER_TOKEN / ENTITLED_BEARER_TOKEN to run the full matrix.\n`,
    );
  }
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exitCode = 1;
});
