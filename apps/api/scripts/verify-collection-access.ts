/* eslint-disable no-console */
//
// TASK_95 decision A — collection-level `viewerHasAccess` verification.
//
// Covers the rule in `collection-access.ts`/`collections.mapper.ts`: a collection's
// `viewerHasAccess` is true iff every PUBLISHED member court satisfies `canOpenCourt`
// for the viewer, computed in ONE extra grouped query (never N+1), over:
//   - guest (no session),
//   - a signed-in free viewer (no entitlement rows),
//   - a viewer who owns ONE of two editions a spanning collection needs → false,
//   - a viewer who owns ALL editions → true,
//   - an empty collection → true,
//   - a free-only collection (every member court unlocked) → true.
// Also asserts `GET /v1/collections` and `GET /v1/collections/:slug` both send
// `Cache-Control: private, no-store`.
//
// Runs its OWN spawned API child instance (same `cleanEnv`/`spawnAndWait` idiom as
// `verify-edition-access.ts`'s DEV_FORCE_MEMBERSHIP section, copied not imported) with
// `DEV_FORCE_MEMBERSHIP` unset, so real per-user Entitlement rows — not the override —
// drive every scenario above.
//
// Fixtures are namespaced `f95-`: two throwaway Editions, two Countries/Regions, three
// Courts, and four Collections (the fourth, TASK_95B — an edition-A-ONLY collection,
// distinct from the two-edition spanning one). Cleaned up in a `finally`, defensively
// at the start too. Users are namespaced `f95-*@tennis.test` magic-link identities.
//
// TASK_95B item 4 adds a REPOSITORY-LEVEL proof at the end: the review found that two
// web pages read `CollectionDTO.viewerHasAccess` through the cookie-less `repositories`
// singleton, AND that the fix (switching those pages to the request-scoped
// `getRepositoriesForRequest()`) was by itself insufficient — `HttpCollectionRepository`
// never accepted or forwarded an auth transport at all, regardless of which `repositories`
// object constructed it. This file's last section imports that EXACT class (cross-package,
// pure TS, no Next.js dependency) and exercises it directly with a bearer token (the
// documented script-equivalent transport to a server component's `cookie`) against a new
// edition-A-only collection, proving the constructor fix holds.
//
// Run:
//   pnpm db:up
//   pnpm --filter @tennis/api prisma:generate
//   pnpm --filter @tennis/api build
//   pnpm --filter @tennis/api verify:collection-access

import 'dotenv/config';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
// TASK_95B item 4 — the ACTUAL web repository class the two fixed pages now call
// (`apps/web/src/domain/http/http-collection.repository.ts`), imported cross-package so
// this harness proves the repository-level auth fix (the `HttpCollectionRepository`
// constructor + `this.auth` forwarding), not just the raw HTTP endpoint the rest of this
// file already covers. Pure TS, no Next.js runtime dependency (only `fetch`/`process.env`
// via `http-client.ts`), so it runs fine outside the web app under `tsx`.
import { HttpCollectionRepository } from '../../web/src/domain/http/http-collection.repository';

const prisma = new PrismaClient();

const PORT = 18199;
const API_BASE = `http://127.0.0.1:${PORT}/v1`;

const EDITION_A_SLUG = 'f95-edition-a';
const EDITION_B_SLUG = 'f95-edition-b';
const COUNTRY_A_ISO = 'ZF';
const COUNTRY_B_ISO = 'ZG';
const COUNTRY_A_NAME = 'F95 Test Country A';
const COUNTRY_B_NAME = 'F95 Test Country B';
const COURT_A_LOCKED_SLUG = 'f95-court-a-locked';
const COURT_B_LOCKED_SLUG = 'f95-court-b-locked';
const COURT_FREE_SLUG = 'f95-court-free';
const COLLECTION_SPANNING_SLUG = 'f95-collection-spanning';
const COLLECTION_EMPTY_SLUG = 'f95-collection-empty';
const COLLECTION_FREE_SLUG = 'f95-collection-free';
// TASK_95B item 4 — a collection spanning ONLY edition A, distinct from the
// two-edition spanning fixture above: the owner-of-A-only viewer must read `true`
// here (unlike the spanning one, which still needs B too).
const COLLECTION_EDITION_A_ONLY_SLUG = 'f95-collection-edition-a-only';

const FREE_USER_EMAIL = 'f95-free@tennis.test';
const OWNER_ONE_EMAIL = 'f95-owner-one@tennis.test';
const OWNER_ALL_EMAIL = 'f95-owner-all@tennis.test';

// ── Tiny assertion harness (copied from the sibling verify-*.ts scripts) ──────
interface CheckResult {
  readonly name: string;
  readonly ok: boolean;
  readonly detail?: string;
}
const results: CheckResult[] = [];
function record(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok, detail });
  const tag = ok ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m';
  console.log(`  ${tag}  ${name}`);
  if (!ok && detail) for (const line of detail.split('\n')) console.log(`        ${line}`);
}
function expectTrue(name: string, ok: boolean, detail?: string): void {
  record(name, ok, ok ? undefined : detail);
}

// ── Spawn one child API instance with DEV_FORCE_MEMBERSHIP unset ──────────────

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const mainJs = path.join(repoRoot, 'apps', 'api', 'dist', 'main.js');

function cleanEnv(overrides: Record<string, string | undefined>): Record<string, string> {
  const base: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    DATABASE_URL: process.env.DATABASE_URL ?? '',
    DIRECT_URL: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '',
    HOST: '127.0.0.1',
    JWT_SECRET: 'f95-boot-test-secret-not-the-sentinel-value',
    ADMIN_JWT_SECRET: 'f95-boot-test-admin-secret-not-the-sentinel-value',
    WEB_APP_URL: 'http://127.0.0.1:18000',
    API_CORS_ORIGINS: 'http://127.0.0.1:18000',
    AUTH_COOKIE_SECURE: 'false',
    AUTH_COOKIE_SAME_SITE: 'lax',
    MAGIC_LINK_DEV_LOG: 'false',
    DEV_FORCE_MEMBERSHIP: '',
    STAGING_DEMO_AUTH_ENABLED: '',
    GOOGLE_AUTH_ENABLED: '',
    STRIPE_SECRET_KEY: '',
    STRIPE_WEBHOOK_SECRET: '',
    TRUST_PROXY_HOPS: '',
    ALL_EDITIONS_PRICE_CENTS: '',
    STRIPE_PRICE_ALL_EDITIONS: '',
    COURT_IMAGE_STORAGE: 'local',
  };
  const merged: Record<string, string> = { ...base };
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined) merged[k] = v;
  }
  return merged;
}

interface SpawnOutcome {
  listened: boolean;
  child?: import('node:child_process').ChildProcess;
  output: string;
}
function spawnAndWait(env: Record<string, string>, port: number, timeoutMs = 10000): Promise<SpawnOutcome> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [mainJs], {
      cwd: repoRoot,
      env: { ...env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let settled = false;
    let output = '';
    const finishListening = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ listened: true, child, output });
    };
    const finishNotListening = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        /* already gone */
      }
      resolve({ listened: false, output });
    };
    const onData = (chunk: Buffer): void => {
      output += chunk.toString('utf8');
      if (output.includes('listening on')) finishListening();
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('exit', finishNotListening);
    const timer = setTimeout(finishNotListening, timeoutMs);
  });
}

// ── HTTP helpers ────────────────────────────────────────────────────────────

interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
}
async function getJson(pathSuffix: string, token?: string): Promise<HttpResult> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${pathSuffix}`, { headers });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text.length > 0 ? JSON.parse(text) : undefined };
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Mints a real bearer token through the genuine `/v1/auth/verify` path (same idiom
 *  as `ci-issue-token.ts`) — never a hand-signed JWT. */
async function mintUserToken(email: string): Promise<string> {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + 15 * 60_000);
  await prisma.magicLinkToken.deleteMany({ where: { email } });
  await prisma.magicLinkToken.create({ data: { email, tokenHash, expiresAt } });
  const res = await fetch(`${API_BASE}/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ token: rawToken }),
  });
  if (!res.ok) {
    throw new Error(`verify failed for ${email}: ${res.status} ${await res.text()}`);
  }
  const session = (await res.json()) as { accessToken?: string };
  if (!session.accessToken) throw new Error(`verify for ${email} returned no accessToken`);
  return session.accessToken;
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

interface Fixtures {
  editionAId: string;
  editionBId: string;
}

async function createFixtures(): Promise<Fixtures> {
  const editionA = await prisma.edition.upsert({
    where: { slug: EDITION_A_SLUG },
    create: { slug: EDITION_A_SLUG, name: 'F95 Test Edition A', status: 'live', sortOrder: 9001 },
    update: {},
  });
  const editionB = await prisma.edition.upsert({
    where: { slug: EDITION_B_SLUG },
    create: { slug: EDITION_B_SLUG, name: 'F95 Test Edition B', status: 'live', sortOrder: 9002 },
    update: {},
  });

  const countryA = await prisma.country.upsert({
    where: { isoCode: COUNTRY_A_ISO },
    create: { name: COUNTRY_A_NAME, isoCode: COUNTRY_A_ISO, continent: 'Europe', editionId: editionA.id },
    update: { editionId: editionA.id },
  });
  const countryB = await prisma.country.upsert({
    where: { isoCode: COUNTRY_B_ISO },
    create: { name: COUNTRY_B_NAME, isoCode: COUNTRY_B_ISO, continent: 'Europe', editionId: editionB.id },
    update: { editionId: editionB.id },
  });

  const regionA =
    (await prisma.region.findFirst({ where: { countryId: countryA.id, name: 'F95 Region A' } })) ??
    (await prisma.region.create({ data: { countryId: countryA.id, name: 'F95 Region A', lat: 1, lng: 1 } }));
  const regionB =
    (await prisma.region.findFirst({ where: { countryId: countryB.id, name: 'F95 Region B' } })) ??
    (await prisma.region.create({ data: { countryId: countryB.id, name: 'F95 Region B', lat: 2, lng: 2 } }));

  const maxRow = await prisma.court.aggregate({ _max: { seedOrder: true } });
  let nextSeedOrder = (maxRow._max.seedOrder ?? 0) + 2000;

  async function ensureCourt(
    slug: string,
    name: string,
    countryId: string,
    regionId: string,
    isLocked: boolean,
  ): Promise<string> {
    const existing = await prisma.court.findUnique({ where: { slug } });
    if (existing) return existing.id;
    const created = await prisma.court.create({
      data: {
        slug,
        name,
        countryId,
        regionId,
        lat: 1,
        lng: 1,
        approxLat: 1,
        approxLng: 1,
        mapX: 50,
        mapY: 50,
        surface: 'Hard',
        setting: 'Test setting',
        access: 'Club',
        indoorOutdoor: 'Outdoor',
        status: 'published',
        blurb: 'A TASK_95 fixture court.',
        isLocked,
        seedOrder: nextSeedOrder++,
        images: { create: [{ url: '/placeholders/fixture.jpg', isHero: true, sortOrder: 0 }] },
      },
    });
    return created.id;
  }

  const courtALockedId = await ensureCourt(COURT_A_LOCKED_SLUG, 'F95 Court A (locked)', countryA.id, regionA.id, true);
  const courtBLockedId = await ensureCourt(COURT_B_LOCKED_SLUG, 'F95 Court B (locked)', countryB.id, regionB.id, true);
  const courtFreeId = await ensureCourt(COURT_FREE_SLUG, 'F95 Court (free)', countryA.id, regionA.id, false);

  async function ensureCollection(slug: string, name: string, courtIds: string[]): Promise<void> {
    const collection = await prisma.collection.upsert({
      where: { slug },
      create: { slug, name, type: 'editorial', coverImageUrl: '/placeholders/fixture.jpg' },
      update: {},
    });
    await prisma.collectionCourt.deleteMany({ where: { collectionId: collection.id } });
    for (const [index, courtId] of courtIds.entries()) {
      await prisma.collectionCourt.create({
        data: { collectionId: collection.id, courtId, sortOrder: index },
      });
    }
  }

  await ensureCollection(COLLECTION_SPANNING_SLUG, 'F95 Spanning Collection', [courtALockedId, courtBLockedId]);
  await ensureCollection(COLLECTION_EMPTY_SLUG, 'F95 Empty Collection', []);
  await ensureCollection(COLLECTION_FREE_SLUG, 'F95 Free-only Collection', [courtFreeId]);
  await ensureCollection(COLLECTION_EDITION_A_ONLY_SLUG, 'F95 Edition-A-only Collection', [courtALockedId]);

  return { editionAId: editionA.id, editionBId: editionB.id };
}

async function grantEditionUnlock(email: string, editionId: string): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.entitlement.create({
    data: {
      userId: user.id,
      kind: 'edition_unlock',
      status: 'active',
      source: 'admin',
      editionId,
    },
  });
}

async function grantAllAccess(email: string): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.entitlement.create({
    data: { userId: user.id, kind: 'manual_grant', status: 'active', source: 'admin', editionId: null },
  });
}

async function cleanup(): Promise<void> {
  await prisma.collectionCourt.deleteMany({
    where: { collection: { slug: { startsWith: 'f95-' } } },
  });
  await prisma.collection.deleteMany({ where: { slug: { startsWith: 'f95-' } } });
  await prisma.courtImage.deleteMany({ where: { court: { slug: { startsWith: 'f95-' } } } });
  await prisma.court.deleteMany({ where: { slug: { startsWith: 'f95-' } } });
  await prisma.region.deleteMany({ where: { name: { startsWith: 'F95 ' } } });
  await prisma.country.deleteMany({ where: { name: { startsWith: 'F95 ' } } });
  await prisma.entitlement.deleteMany({
    where: { user: { email: { startsWith: 'f95-' } } },
  });
  await prisma.magicLinkToken.deleteMany({ where: { email: { startsWith: 'f95-' } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: 'f95-' } } });
  await prisma.edition.deleteMany({ where: { slug: { startsWith: 'f95-' } } });
}

// ── Checks ──────────────────────────────────────────────────────────────────

function cacheControlOk(headers: Headers): boolean {
  return (headers.get('cache-control') ?? '').toLowerCase() === 'private, no-store';
}

async function main(): Promise<void> {
  console.log('TASK_95 — Collection access (viewerHasAccess) verification');
  console.log(`API base: ${API_BASE}\n`);

  await cleanup();

  const outcome = await spawnAndWait(cleanEnv({}), PORT);
  if (!outcome.listened) {
    console.error('\n\x1b[31mSpawned API instance did not boot.\x1b[0m');
    console.error(outcome.output.slice(-2000));
    process.exit(2);
  }

  try {
    const { editionAId } = await createFixtures();

    const freeToken = await mintUserToken(FREE_USER_EMAIL);
    const ownerOneToken = await mintUserToken(OWNER_ONE_EMAIL);
    const ownerAllToken = await mintUserToken(OWNER_ALL_EMAIL);
    await grantEditionUnlock(OWNER_ONE_EMAIL, editionAId);
    await grantAllAccess(OWNER_ALL_EMAIL);

    async function spanningAccessFor(token?: string): Promise<boolean | undefined> {
      const res = await getJson(`/collections/${COLLECTION_SPANNING_SLUG}`, token);
      const body = res.body as { viewerHasAccess?: boolean };
      return body.viewerHasAccess;
    }

    console.log('\n── Spanning collection (court in Edition A + court in Edition B) ──');
    expectTrue('guest: spanning collection is NOT fully accessible', (await spanningAccessFor(undefined)) === false);
    expectTrue('free viewer (no entitlements): spanning collection is NOT fully accessible', (await spanningAccessFor(freeToken)) === false);
    expectTrue('owner of Edition A only: spanning collection is STILL NOT fully accessible (needs B too)', (await spanningAccessFor(ownerOneToken)) === false);
    expectTrue('owner of ALL editions: spanning collection IS fully accessible', (await spanningAccessFor(ownerAllToken)) === true);

    console.log('\n── Empty collection ──');
    const emptyRes = await getJson(`/collections/${COLLECTION_EMPTY_SLUG}`);
    expectTrue(
      'guest: empty collection is accessible (vacuously true)',
      (emptyRes.body as { viewerHasAccess?: boolean }).viewerHasAccess === true,
      JSON.stringify(emptyRes.body),
    );

    console.log('\n── Free-only collection ──');
    const freeOnlyRes = await getJson(`/collections/${COLLECTION_FREE_SLUG}`);
    expectTrue(
      'guest: free-only collection is accessible',
      (freeOnlyRes.body as { viewerHasAccess?: boolean }).viewerHasAccess === true,
      JSON.stringify(freeOnlyRes.body),
    );

    console.log('\n── Edition-A-only collection (TASK_95B item 4) ──');
    async function editionAOnlyAccessFor(token?: string): Promise<boolean | undefined> {
      const res = await getJson(`/collections/${COLLECTION_EDITION_A_ONLY_SLUG}`, token);
      return (res.body as { viewerHasAccess?: boolean }).viewerHasAccess;
    }
    expectTrue('guest: edition-A-only collection is NOT accessible', (await editionAOnlyAccessFor(undefined)) === false);
    expectTrue(
      'owner of Edition A: edition-A-only collection IS fully accessible (unlike the two-edition spanning one)',
      (await editionAOnlyAccessFor(ownerOneToken)) === true,
    );

    console.log('\n── Cache-Control ──');
    const listRes = await getJson('/collections');
    expectTrue('GET /v1/collections sends Cache-Control: private, no-store', cacheControlOk(listRes.headers));
    const detailRes = await getJson(`/collections/${COLLECTION_SPANNING_SLUG}`);
    expectTrue('GET /v1/collections/:slug sends Cache-Control: private, no-store', cacheControlOk(detailRes.headers));

    console.log('\n── List endpoint carries the same flag as getBySlug (no N+1 drift) ──');
    const listBody = listRes.body as Array<{ slug: string; viewerHasAccess: boolean }>;
    const spanningInList = listBody.find((c) => c.slug === COLLECTION_SPANNING_SLUG);
    expectTrue(
      'GET /v1/collections list entry for the spanning collection agrees with getBySlug (guest)',
      spanningInList?.viewerHasAccess === false,
      JSON.stringify(spanningInList),
    );

    // ── TASK_95B item 4: the SAME check, through the web repository class ──────────
    // `app/collections/page.tsx` and `app/collections/[slug]/page.tsx` now read through
    // `getRepositoriesForRequest()`'s `collections` repo, i.e. this exact class
    // (`HttpCollectionRepository`), with a `cookie` auth transport. A script has no
    // ambient cookie jar, so it uses the documented script-equivalent transport
    // (`bearerToken` — same `requestJson` header-building code, see http-client.ts) to
    // prove the SAME regression class (an unauthenticated repository instance always
    // reading as a guest) cannot return. `NEXT_PUBLIC_API_BASE_URL` is set so
    // `http-client.ts`'s `resolveBaseUrl()` points at THIS spawned instance, not whatever
    // default/dev API might also be running.
    console.log('\n── Repository-level proof (TASK_95B item 4): HttpCollectionRepository itself ──');
    process.env.NEXT_PUBLIC_API_BASE_URL = API_BASE;

    const guestRepo = new HttpCollectionRepository();
    const ownerOneRepo = new HttpCollectionRepository({ bearerToken: ownerOneToken });
    const ownerAllRepo = new HttpCollectionRepository({ bearerToken: ownerAllToken });

    const guestViaRepo = await guestRepo.getBySlug(COLLECTION_EDITION_A_ONLY_SLUG);
    expectTrue(
      'HttpCollectionRepository with NO auth: edition-A-only collection reads as a guest → viewerHasAccess === false',
      guestViaRepo?.viewerHasAccess === false,
      JSON.stringify(guestViaRepo),
    );

    const ownerOneViaRepo = await ownerOneRepo.getBySlug(COLLECTION_EDITION_A_ONLY_SLUG);
    expectTrue(
      'HttpCollectionRepository with the Edition-A owner\'s bearer token: viewerHasAccess === true ' +
        '(this is the exact regression TASK_95B fixed — the constructor used to ignore any auth)',
      ownerOneViaRepo?.viewerHasAccess === true,
      JSON.stringify(ownerOneViaRepo),
    );

    const ownerOneSpanningViaRepo = await ownerOneRepo.getBySlug(COLLECTION_SPANNING_SLUG);
    expectTrue(
      'HttpCollectionRepository with the Edition-A owner\'s token: the two-edition spanning collection is STILL false (needs B too)',
      ownerOneSpanningViaRepo?.viewerHasAccess === false,
      JSON.stringify(ownerOneSpanningViaRepo),
    );

    const ownerAllViaRepo = await ownerAllRepo.list();
    const spanningForOwnerAll = ownerAllViaRepo.find((c) => c.slug === COLLECTION_SPANNING_SLUG);
    expectTrue(
      'HttpCollectionRepository.list() with the all-access token: spanning collection is accessible',
      spanningForOwnerAll?.viewerHasAccess === true,
      JSON.stringify(spanningForOwnerAll),
    );
  } finally {
    await cleanup();
    outcome.child?.kill();
    await prisma.$disconnect();
  }

  console.log('\n──────────────────────────────────────────────');
  const failed = results.filter((r) => !r.ok);
  console.log(`Total checks: ${results.length}   Passed: ${results.length - failed.length}   Failed: ${failed.length}`);
  if (failed.length) {
    console.log('\nFailing checks:');
    for (const f of failed) console.log(`  - ${f.name}`);
    console.log('\n\x1b[31mCOLLECTION ACCESS VERIFICATION FAILED\x1b[0m\n');
    process.exit(1);
  }
  console.log('\n\x1b[32mCOLLECTION ACCESS VERIFIED.\x1b[0m\n');
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exit(1);
});
