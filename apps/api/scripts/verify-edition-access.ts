/* eslint-disable no-console */
//
// TASK_86 — Access by edition verification (DETERMINISTIC, no Stripe).
//
// Same `record()`/`skip()` harness idiom as `verify-editions.ts`/
// `verify-effective-entitlement.ts` (copied, not imported). Proves the
// "which editions does this user own" rule end-to-end: the pure
// `canOpenCourt` truth table, the public court endpoints' `viewerHasAccess`/
// redaction, the protected exact-location gate, collections/saved-courts,
// `GET /v1/me`'s `ownedEditionSlugs`/`ownsAllEditions`, `GET /v1/editions`
// (owned/purchasable/price/counts/previewImageUrl/bundle), the DB CHECK/FK
// constraints, and the `DEV_FORCE_MEMBERSHIP` mapping (via spawned child
// instances with a from-scratch env, same technique as
// `verify-admin-courts.ts`'s trust-proxy/boot-guard section).
//
// FIXTURES are namespaced `f86-`: a throwaway Edition ("F86 Edition B", live,
// priced) with its own Country (isoCode `ZF`) + Region + three courts (one
// free, two premium); users under `f86-*@tennis.test` covering every access
// shape (none/free/ownsA/ownsB/ownsA+B/allEditions/expired/revoked/refunded).
// Cleaned up in a `finally`, defensively at the start too.
//
// Run (after the API is up and migrated/seeded, COURT_IMAGE_STORAGE=local,
// DEV_FORCE_MEMBERSHIP unset — see CLAUDE.md §2's skip policy note):
//   pnpm db:up
//   pnpm --filter @tennis/api prisma:migrate:deploy && pnpm --filter @tennis/api db:seed
//   pnpm --filter @tennis/api build
//   COURT_IMAGE_STORAGE=local node apps/api/dist/main.js
//   pnpm --filter @tennis/api verify:edition-access

import 'dotenv/config';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import {
  ALL_ACCESS,
  NO_ACCESS,
  canOpenCourt,
  ownsEdition,
  type EditionAccess,
} from '../src/entitlements/edition-access';
import { approxFromExact, mapCoordsFromSeed } from '../src/courts/court-derived-fields';

const prisma = new PrismaClient();

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

const EMAIL_PREFIX = 'f86-';
const EMAIL_DOMAIN = '@tennis.test';
const FIXTURE_EDITION_SLUG = 'f86-edition-b';
const FIXTURE_COUNTRY_ISO = 'ZF';
const FIXTURE_COUNTRY_NAME = 'F86 Edition B Country';
const FIXTURE_REGION_NAME = 'F86 Edition B Region';

function email(local: string): string {
  return `${EMAIL_PREFIX}${local}${EMAIL_DOMAIN}`;
}

// ── Tiny assertion harness ───────────────────────────────────────────────────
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
interface SkipResult {
  readonly name: string;
  readonly reason: string;
}
const skips: SkipResult[] = [];
function skip(name: string, reason: string): void {
  skips.push({ name, reason });
  console.log(`  \x1b[33mSKIP\x1b[0m  ${name} — ${reason}`);
}

/** SHA-256 hex — mirrors AuthService.sha256. */
function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Recursively collect every object-key name appearing anywhere in `value`. */
function collectKeys(value: unknown, acc: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const v of value) collectKeys(v, acc);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      acc.add(k);
      collectKeys(v, acc);
    }
  }
  return acc;
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────
interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
}
async function httpFetch(
  base: string,
  pathSuffix: string,
  opts: { method?: string; token?: string } = {},
): Promise<HttpResult> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${base}${pathSuffix}`, { method: opts.method ?? 'GET', headers });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    parsed = text;
  }
  return { status: res.status, headers: res.headers, body: parsed };
}
async function get(pathSuffix: string, token?: string): Promise<HttpResult> {
  return httpFetch(API_BASE, pathSuffix, { token });
}
async function post(pathSuffix: string, token: string, json?: unknown): Promise<HttpResult> {
  const headers: Record<string, string> = {
    accept: 'application/json',
    authorization: `Bearer ${token}`,
  };
  let body: BodyInit | undefined;
  if (json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(`${API_BASE}${pathSuffix}`, { method: 'POST', headers, body });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text.length > 0 ? JSON.parse(text) : undefined };
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

interface FixtureIds {
  editionBId: string;
  editionAId: string; // the real seeded Europe edition
  countryId: string;
  freeCourtSlug: string;
  premiumBCourtSlug: string;
  premiumACourtSlug: string; // a real premium Europe court
}

async function ensureFixtures(): Promise<FixtureIds> {
  const editionA = await prisma.edition.findUniqueOrThrow({ where: { id: 'edition_europe' } });

  const editionB = await prisma.edition.upsert({
    where: { slug: FIXTURE_EDITION_SLUG },
    create: {
      slug: FIXTURE_EDITION_SLUG,
      name: 'F86 Edition B',
      status: 'live',
      sortOrder: 9000,
      priceCents: 3900,
      stripePriceId: 'price_f86editionb',
    },
    update: { status: 'live', priceCents: 3900, stripePriceId: 'price_f86editionb' },
  });

  const country = await prisma.country.upsert({
    where: { isoCode: FIXTURE_COUNTRY_ISO },
    create: {
      name: FIXTURE_COUNTRY_NAME,
      isoCode: FIXTURE_COUNTRY_ISO,
      continent: 'Oceania',
      editionId: editionB.id,
    },
    update: { editionId: editionB.id },
  });

  const region =
    (await prisma.region.findFirst({ where: { countryId: country.id, name: FIXTURE_REGION_NAME } })) ??
    (await prisma.region.create({ data: { countryId: country.id, name: FIXTURE_REGION_NAME, lat: -10, lng: 10 } }));

  const maxSeedOrder = (await prisma.court.aggregate({ _max: { seedOrder: true } }))._max.seedOrder ?? 0;

  async function ensureCourt(slug: string, name: string, isLocked: boolean, seedOffset: number): Promise<string> {
    const existing = await prisma.court.findUnique({ where: { slug } });
    if (existing) return existing.slug;
    const { approxLat, approxLng } = approxFromExact(-10, 10, slug);
    const { mapX, mapY } = mapCoordsFromSeed(slug);
    await prisma.court.create({
      data: {
        slug,
        name,
        countryId: country.id,
        regionId: region.id,
        lat: -10,
        lng: 10,
        approxLat,
        approxLng,
        mapX,
        mapY,
        surface: 'Hard',
        setting: 'F86 fixture setting',
        access: 'Club',
        indoorOutdoor: 'Outdoor',
        status: 'published',
        blurb: 'A fixture court for TASK_86 verification.',
        isLocked,
        seedOrder: maxSeedOrder + seedOffset,
        images: { create: [{ url: '/placeholders/fixture.jpg', isHero: true, sortOrder: 0 }] },
      },
    });
    return slug;
  }

  const freeCourtSlug = await ensureCourt('f86-free-court', 'F86 Free Court', false, 1000);
  const premiumBCourtSlug = await ensureCourt('f86-premium-court-b', 'F86 Premium Court B', true, 1001);

  // A real, already-seeded premium Europe court (edition A) — reused, not created.
  const premiumA = await prisma.court.findFirst({
    where: { status: 'published', isLocked: true, country: { editionId: editionA.id } },
    select: { slug: true },
  });
  if (!premiumA) {
    throw new Error('No premium (isLocked) published court found under edition_europe — is the DB seeded?');
  }

  return {
    editionBId: editionB.id,
    editionAId: editionA.id,
    countryId: country.id,
    freeCourtSlug,
    premiumBCourtSlug,
    premiumACourtSlug: premiumA.slug,
  };
}

interface UserSession {
  userId: string;
  token: string;
}

/** Create (or reuse) a user, seed its Entitlement rows, then mint a real session via /v1/auth/verify. */
async function seedUserAndSignIn(
  local: string,
  rows: ReadonlyArray<{
    kind: 'lifetime_unlock' | 'subscription' | 'promo_unlock' | 'manual_grant' | 'edition_unlock';
    status?: 'active' | 'revoked' | 'refunded' | 'expired';
    editionId?: string | null;
    expiresAt?: Date | null;
  }>,
): Promise<UserSession> {
  const userEmail = email(local);
  const user = await prisma.user.upsert({
    where: { email: userEmail },
    create: { email: userEmail, authProvider: 'magic' },
    update: {},
    select: { id: true },
  });

  for (const r of rows) {
    await prisma.entitlement.create({
      data: {
        userId: user.id,
        kind: r.kind,
        status: r.status ?? 'active',
        source: 'admin',
        editionId: r.editionId ?? null,
        expiresAt: r.expiresAt ?? null,
      },
    });
  }

  const rawToken = randomBytes(32).toString('hex');
  await prisma.magicLinkToken.create({
    data: { email: userEmail, tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() + 15 * 60_000) },
  });
  const res = await fetch(`${API_BASE}/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ token: rawToken }),
  });
  if (!res.ok) {
    throw new Error(`POST /auth/verify for ${userEmail} → ${res.status} ${await res.text()}`);
  }
  const session = (await res.json()) as { accessToken: string };
  return { userId: user.id, token: session.accessToken };
}

async function cleanup(): Promise<void> {
  await prisma.savedCourt.deleteMany({ where: { user: { email: { startsWith: EMAIL_PREFIX } } } });
  await prisma.userCollectionCourt.deleteMany({
    where: { userCollection: { user: { email: { startsWith: EMAIL_PREFIX } } } },
  });
  await prisma.userCollection.deleteMany({ where: { user: { email: { startsWith: EMAIL_PREFIX } } } });
  await prisma.entitlement.deleteMany({ where: { user: { email: { startsWith: EMAIL_PREFIX } } } });
  await prisma.magicLinkToken.deleteMany({ where: { email: { startsWith: EMAIL_PREFIX } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: EMAIL_PREFIX } } });
  await prisma.courtImage.deleteMany({ where: { court: { slug: { startsWith: 'f86-' } } } });
  await prisma.court.deleteMany({ where: { slug: { startsWith: 'f86-' } } });
  await prisma.region.deleteMany({ where: { name: FIXTURE_REGION_NAME } });
  await prisma.country.deleteMany({ where: { isoCode: FIXTURE_COUNTRY_ISO } });
  await prisma.edition.deleteMany({ where: { slug: FIXTURE_EDITION_SLUG } });
}

// ── 1. Pure canOpenCourt truth table ──────────────────────────────────────────

function checkTruthTable(f: FixtureIds): void {
  console.log('\n── canOpenCourt truth table (pure function) ────────────────────');

  const free = { isLocked: false, editionId: f.editionBId };
  const premiumB = { isLocked: true, editionId: f.editionBId };
  const premiumA = { isLocked: true, editionId: f.editionAId };

  const ownsBOnly: EditionAccess = { allEditions: false, editionIds: new Set([f.editionBId]) };
  const ownsAOnly: EditionAccess = { allEditions: false, editionIds: new Set([f.editionAId]) };
  const ownsBoth: EditionAccess = {
    allEditions: false,
    editionIds: new Set([f.editionAId, f.editionBId]),
  };

  const cases: Array<[string, EditionAccess, typeof free, boolean]> = [
    ['NO_ACCESS vs free court', NO_ACCESS, free, true],
    ['NO_ACCESS vs premium B', NO_ACCESS, premiumB, false],
    ['NO_ACCESS vs premium A', NO_ACCESS, premiumA, false],
    ['ALL_ACCESS vs premium B', ALL_ACCESS, premiumB, true],
    ['ALL_ACCESS vs premium A', ALL_ACCESS, premiumA, true],
    ['ownsBOnly vs premium B', ownsBOnly, premiumB, true],
    ['ownsBOnly vs premium A', ownsBOnly, premiumA, false],
    ['ownsBOnly vs free court', ownsBOnly, free, true],
    ['ownsAOnly vs premium B', ownsAOnly, premiumB, false],
    ['ownsAOnly vs premium A', ownsAOnly, premiumA, true],
    ['ownsBoth vs premium B', ownsBoth, premiumB, true],
    ['ownsBoth vs premium A', ownsBoth, premiumA, true],
  ];
  for (const [label, access, court, expected] of cases) {
    expectTrue(`canOpenCourt: ${label} → ${expected}`, canOpenCourt(access, court) === expected);
  }

  expectTrue('ownsEdition: ALL_ACCESS owns an arbitrary unknown edition id', ownsEdition(ALL_ACCESS, 'anything'));
  expectTrue('ownsEdition: NO_ACCESS owns nothing', !ownsEdition(NO_ACCESS, f.editionBId));
  expectTrue('ownsEdition: ownsBOnly does not own editionA', !ownsEdition(ownsBOnly, f.editionAId));
}

// ── 2. Public court endpoints: viewerHasAccess + redaction ───────────────────

async function checkPublicCourts(f: FixtureIds, sessions: Record<string, UserSession>): Promise<void> {
  console.log('\n── GET /v1/courts — viewerHasAccess + redaction by edition ─────');

  interface Viewer {
    label: string;
    token?: string;
    expectB: boolean;
    expectA: boolean;
  }
  const viewers: Viewer[] = [
    { label: 'anonymous', expectB: false, expectA: false },
    { label: 'free', token: sessions.free.token, expectB: false, expectA: false },
    { label: 'ownsB', token: sessions.ownsB.token, expectB: true, expectA: false },
    { label: 'ownsA', token: sessions.ownsA.token, expectB: false, expectA: true },
    { label: 'ownsAplusB', token: sessions.ownsAplusB.token, expectB: true, expectA: true },
    { label: 'allAccess', token: sessions.allAccess.token, expectB: true, expectA: true },
    { label: 'expiredB', token: sessions.expiredB.token, expectB: false, expectA: false },
    { label: 'revokedB', token: sessions.revokedB.token, expectB: false, expectA: false },
  ];

  for (const viewer of viewers) {
    const list = await get('/courts', viewer.token);
    const courts = list.body as Array<Record<string, unknown>>;
    const premiumB = courts.find((c) => c.slug === f.premiumBCourtSlug);
    const premiumA = courts.find((c) => c.slug === f.premiumACourtSlug);
    const freeCourt = courts.find((c) => c.slug === f.freeCourtSlug);

    expectTrue(`[${viewer.label}] GET /courts: premium B viewerHasAccess === ${viewer.expectB}`, premiumB?.viewerHasAccess === viewer.expectB, JSON.stringify(premiumB));
    expectTrue(`[${viewer.label}] GET /courts: premium A viewerHasAccess === ${viewer.expectA}`, premiumA?.viewerHasAccess === viewer.expectA, JSON.stringify(premiumA));
    expectTrue(`[${viewer.label}] GET /courts: free court viewerHasAccess === true`, freeCourt?.viewerHasAccess === true);

    const premiumBHasApprox = typeof premiumB?.approxLat === 'number';
    expectTrue(
      `[${viewer.label}] GET /courts: premium B approxLat present iff viewerHasAccess`,
      premiumBHasApprox === viewer.expectB,
    );

    // Detail + exact-location + map pin, per viewer.
    const detail = await get(`/courts/${f.premiumBCourtSlug}`, viewer.token);
    expectTrue(`[${viewer.label}] GET /courts/:slug premiumB: viewerHasAccess === ${viewer.expectB}`, (detail.body as Record<string, unknown>).viewerHasAccess === viewer.expectB);

    const mapPins = await get('/courts/map', viewer.token);
    const pins = mapPins.body as Array<{ slug: string }>;
    const hasPremiumBPin = pins.some((p) => p.slug === f.premiumBCourtSlug);
    expectTrue(`[${viewer.label}] GET /courts/map: premium B pin present === ${viewer.expectB}`, hasPremiumBPin === viewer.expectB);

    if (viewer.token) {
      const exact = await get(`/me/courts/${f.premiumBCourtSlug}/exact-location`, viewer.token);
      if (viewer.expectB) {
        expectTrue(`[${viewer.label}] exact-location premiumB → 200`, exact.status === 200, String(exact.status));
      } else {
        expectTrue(`[${viewer.label}] exact-location premiumB → 403`, exact.status === 403, String(exact.status));
        expectTrue(`[${viewer.label}] exact-location premiumB 403 body carries no lat/lng`, !collectKeys(exact.body).has('lat'));
      }
    } else {
      const exact = await get(`/me/courts/${f.premiumBCourtSlug}/exact-location`);
      expectTrue('[anonymous] exact-location premiumB → 401', exact.status === 401, String(exact.status));
    }
  }
}

// ── 3. Collections + saved-courts: edition-scoped locking ────────────────────

async function checkCollectionsAndSaved(f: FixtureIds, sessions: Record<string, UserSession>): Promise<void> {
  console.log('\n── Collections / saved-courts — edition-scoped locking ──────────');

  // ownsA (owns edition A, NOT B): premium B court stays locked/redacted there.
  {
    const token = sessions.ownsA.token;
    const saveRes = await post('/me/saved-courts', token, { courtId: (await prisma.court.findUniqueOrThrow({ where: { slug: f.premiumBCourtSlug } })).id });
    expectTrue('ownsA: POST /me/saved-courts premiumB → 201', saveRes.status === 201, String(saveRes.status));
    const list = await get('/me/saved-courts', token);
    const saved = (list.body as Array<Record<string, unknown>>).find((c) => c.slug === f.premiumBCourtSlug);
    expectTrue('ownsA: saved premiumB has viewerHasAccess === false', saved?.viewerHasAccess === false);
    expectTrue('ownsA: saved premiumB has NO approxLat (redacted)', !('approxLat' in (saved ?? {})));
  }

  // ownsB: premium B court is unlocked in a collection.
  {
    const token = sessions.ownsB.token;
    const create = await post('/me/collections', token, { name: 'F86 Collection' });
    const collectionId = (create.body as { id: string }).id;
    const courtId = (await prisma.court.findUniqueOrThrow({ where: { slug: f.premiumBCourtSlug } })).id;
    const add = await post(`/me/collections/${collectionId}/courts`, token, { courtId });
    const member = (add.body as { courts: Array<Record<string, unknown>> }).courts.find(
      (c) => c.slug === f.premiumBCourtSlug,
    );
    expectTrue('ownsB: collection member premiumB has viewerHasAccess === true', member?.viewerHasAccess === true);
    expectTrue('ownsB: collection member premiumB carries approxLat (unlocked for this owner)', typeof member?.approxLat === 'number');
  }
}

// ── 4. GET /v1/me — ownedEditionSlugs / ownsAllEditions ───────────────────────

async function checkMe(f: FixtureIds, sessions: Record<string, UserSession>): Promise<void> {
  console.log('\n── GET /v1/me — ownedEditionSlugs / ownsAllEditions ─────────────');

  const editionBSlug = FIXTURE_EDITION_SLUG;

  {
    const me = (await get('/me', sessions.free.token)).body as { ownedEditionSlugs?: string[]; ownsAllEditions?: boolean };
    expectTrue('free: ownedEditionSlugs === []', JSON.stringify(me.ownedEditionSlugs) === '[]', JSON.stringify(me));
    expectTrue('free: ownsAllEditions === false', me.ownsAllEditions === false);
  }
  {
    const me = (await get('/me', sessions.ownsB.token)).body as { ownedEditionSlugs?: string[]; ownsAllEditions?: boolean };
    expectTrue('ownsB: ownedEditionSlugs === [editionBSlug]', JSON.stringify(me.ownedEditionSlugs) === JSON.stringify([editionBSlug]), JSON.stringify(me));
    expectTrue('ownsB: ownsAllEditions === false', me.ownsAllEditions === false);
  }
  {
    const me = (await get('/me', sessions.allAccess.token)).body as { ownedEditionSlugs?: string[]; ownsAllEditions?: boolean; membership?: string };
    const allSlugs = (await prisma.edition.findMany({ select: { slug: true } })).map((e) => e.slug);
    expectTrue('allAccess: ownsAllEditions === true', me.ownsAllEditions === true);
    expectTrue(
      'allAccess: ownedEditionSlugs contains every edition slug',
      allSlugs.every((s) => me.ownedEditionSlugs?.includes(s)),
      `got: ${JSON.stringify(me.ownedEditionSlugs)}`,
    );
    expectTrue("allAccess: membership === 'lifetime'", me.membership === 'lifetime');
  }
}

// ── 5. GET /v1/editions — viewer-aware fields ─────────────────────────────────

async function checkEditionsEndpoint(f: FixtureIds, sessions: Record<string, UserSession>): Promise<void> {
  console.log('\n── GET /v1/editions — owned/purchasable/price/counts/preview ────');

  const anon = await get('/editions');
  expectTrue('GET /editions anonymous: Cache-Control: private, no-store', anon.headers.get('cache-control') === 'private, no-store');
  expectTrue('GET /editions anonymous: Vary carries Cookie, Authorization', (anon.headers.get('vary') ?? '').includes('Cookie') && (anon.headers.get('vary') ?? '').includes('Authorization'));
  expectTrue('GET /editions: response JSON never contains "stripePriceId"', !JSON.stringify(anon.body).includes('stripePriceId'));

  const anonBody = anon.body as { editions: Array<Record<string, unknown>>; bundle: unknown };
  const sorted = [...anonBody.editions].sort((a, b) => (a.sortOrder as number) - (b.sortOrder as number));
  expectTrue('GET /editions: ordered by sortOrder ascending', JSON.stringify(anonBody.editions.map((e) => e.id)) === JSON.stringify(sorted.map((e) => e.id)));

  const editionB = anonBody.editions.find((e) => e.slug === FIXTURE_EDITION_SLUG);
  expectTrue('GET /editions: fixture edition B present, status live', editionB?.status === 'live', JSON.stringify(editionB));
  expectTrue('GET /editions anonymous: edition B owned === false', editionB?.owned === false);
  expectTrue('GET /editions anonymous: edition B purchasable === true (live, priced, not owned)', editionB?.purchasable === true, JSON.stringify(editionB));
  expectTrue('GET /editions: edition B price.label === "€39"', (editionB?.price as { label?: string } | null)?.label === '€39', JSON.stringify(editionB?.price));
  expectTrue(
    'GET /editions: edition B courts.total === 2 (one free, one premium)',
    (editionB?.courts as { total?: number } | undefined)?.total === 2,
    JSON.stringify(editionB?.courts),
  );
  expectTrue(
    'GET /editions anonymous: edition B courts.open === 1, locked === 1',
    (editionB?.courts as { open?: number; locked?: number } | undefined)?.open === 1 &&
      (editionB?.courts as { open?: number; locked?: number } | undefined)?.locked === 1,
    JSON.stringify(editionB?.courts),
  );
  expectTrue('GET /editions: edition B previewImageUrl is the free court hero image', editionB?.previewImageUrl === '/placeholders/fixture.jpg', JSON.stringify(editionB?.previewImageUrl));

  const comingSoon = anonBody.editions.find((e) => e.slug === 'middle-east');
  expectTrue('GET /editions: a coming_soon edition (middle-east) is present with status coming_soon', comingSoon?.status === 'coming_soon', JSON.stringify(comingSoon));

  expectTrue('GET /editions anonymous: bundle is absent (no bundle env configured)', anonBody.bundle === null);

  // Owner of edition B sees owned=true, purchasable=false; counts.open includes the premium court too.
  const ownedRes = await get('/editions', sessions.ownsB.token);
  const ownedBody = ownedRes.body as { editions: Array<Record<string, unknown>> };
  const ownedEditionB = ownedBody.editions.find((e) => e.slug === FIXTURE_EDITION_SLUG);
  expectTrue('GET /editions [ownsB]: edition B owned === true', ownedEditionB?.owned === true, JSON.stringify(ownedEditionB));
  expectTrue('GET /editions [ownsB]: edition B purchasable === false (already owned)', ownedEditionB?.purchasable === false);
  expectTrue(
    'GET /editions [ownsB]: edition B courts.open === 2 (owner sees the premium court as open too), locked === 0',
    (ownedEditionB?.courts as { open?: number; locked?: number } | undefined)?.open === 2 &&
      (ownedEditionB?.courts as { open?: number; locked?: number } | undefined)?.locked === 0,
    JSON.stringify(ownedEditionB?.courts),
  );

  // allAccess (lifetime, editionId null) owns every edition including edition B.
  const allRes = await get('/editions', sessions.allAccess.token);
  const allBody = allRes.body as { editions: Array<Record<string, unknown>> };
  expectTrue('GET /editions [allAccess]: every edition owned === true', allBody.editions.every((e) => e.owned === true), JSON.stringify(allBody.editions.map((e) => e.owned)));
  expectTrue('GET /editions [allAccess]: every edition purchasable === false', allBody.editions.every((e) => e.purchasable === false));
}

// ── 6. DB constraints ─────────────────────────────────────────────────────────

async function checkDbConstraints(f: FixtureIds, userIdForConstraintTest: string): Promise<void> {
  console.log('\n── DB constraints (CHECK + FK) ───────────────────────────────────');

  // edition_unlock WITHOUT editionId → rejected.
  try {
    await prisma.$executeRaw`INSERT INTO "Entitlement" (id, "userId", kind, status, source, "startsAt", "updatedAt")
      VALUES ('f86-bad-1', ${userIdForConstraintTest}, 'edition_unlock', 'active', 'admin', NOW(), NOW())`;
    expectTrue('edition_unlock without editionId is rejected', false, 'insert unexpectedly succeeded');
    await prisma.$executeRaw`DELETE FROM "Entitlement" WHERE id = 'f86-bad-1'`;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    expectTrue('edition_unlock without editionId is rejected', /Entitlement_kind_editionId_check|violates check constraint/i.test(message), message);
  }

  // lifetime_unlock WITH editionId → rejected.
  try {
    await prisma.$executeRaw`INSERT INTO "Entitlement" (id, "userId", kind, status, source, "startsAt", "updatedAt", "editionId")
      VALUES ('f86-bad-2', ${userIdForConstraintTest}, 'lifetime_unlock', 'active', 'admin', NOW(), NOW(), ${f.editionBId})`;
    expectTrue('lifetime_unlock WITH editionId is rejected', false, 'insert unexpectedly succeeded');
    await prisma.$executeRaw`DELETE FROM "Entitlement" WHERE id = 'f86-bad-2'`;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    expectTrue('lifetime_unlock WITH editionId is rejected', /Entitlement_kind_editionId_check|violates check constraint/i.test(message), message);
  }

  // Deleting an Edition that has an Entitlement row → rejected (FK Restrict).
  try {
    await prisma.edition.delete({ where: { id: f.editionBId } });
    expectTrue('deleting an edition with entitlements is rejected', false, 'delete unexpectedly succeeded');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    expectTrue(
      'deleting an edition with entitlements is rejected',
      /foreign key constraint|violates foreign key/i.test(message),
      message,
    );
  }
}

// ── 7. DEV_FORCE_MEMBERSHIP + bundle: spawned child instances ─────────────────

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const mainJs = path.join(repoRoot, 'apps', 'api', 'dist', 'main.js');

function cleanEnv(overrides: Record<string, string | undefined>): Record<string, string> {
  const base: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    DATABASE_URL: process.env.DATABASE_URL ?? '',
    DIRECT_URL: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '',
    HOST: '127.0.0.1',
    JWT_SECRET: 'f86-boot-test-secret-not-the-sentinel-value',
    ADMIN_JWT_SECRET: 'f86-boot-test-admin-secret-not-the-sentinel-value',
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
function spawnAndWait(env: Record<string, string>, port: number, timeoutMs = 8000): Promise<SpawnOutcome> {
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

async function checkDevForceMembership(f: FixtureIds): Promise<void> {
  console.log('\n── DEV_FORCE_MEMBERSHIP mapping (spawned child instance) ────────');

  const port = 18197;
  const outcome = await spawnAndWait(cleanEnv({ DEV_FORCE_MEMBERSHIP: 'subscribed' }), port);
  if (!outcome.listened || !outcome.child) {
    skip('DEV_FORCE_MEMBERSHIP=subscribed: every user owns every edition', `spawned instance did not boot: ${outcome.output.slice(-300)}`);
    return;
  }
  try {
    const base = `http://127.0.0.1:${port}/v1`;
    // Mint a session with NO real entitlement rows at all — the override must win anyway.
    const rawToken = randomBytes(32).toString('hex');
    const localEmail = email('devoverride-sub');
    await prisma.magicLinkToken.create({
      data: { email: localEmail, tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() + 15 * 60_000) },
    });
    const verifyRes = await fetch(`${base}/auth/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    const session = (await verifyRes.json()) as { accessToken: string };
    const me = (await httpFetch(base, '/me', { token: session.accessToken })).body as {
      ownsAllEditions?: boolean;
    };
    expectTrue('DEV_FORCE_MEMBERSHIP=subscribed: /v1/me ownsAllEditions === true (no real rows)', me.ownsAllEditions === true, JSON.stringify(me));
    const courts = (await httpFetch(base, `/courts`, { token: session.accessToken })).body as Array<{ slug: string; viewerHasAccess: boolean }>;
    const premiumA = courts.find((c) => c.slug === f.premiumACourtSlug);
    expectTrue('DEV_FORCE_MEMBERSHIP=subscribed: premium court viewerHasAccess === true', premiumA?.viewerHasAccess === true, JSON.stringify(premiumA));
  } finally {
    outcome.child.kill();
  }

  const portFree = 18198;
  const outcomeFree = await spawnAndWait(cleanEnv({ DEV_FORCE_MEMBERSHIP: 'free' }), portFree);
  if (!outcomeFree.listened || !outcomeFree.child) {
    skip('DEV_FORCE_MEMBERSHIP=free: a real all-access row still reads as no access', `spawned instance did not boot: ${outcomeFree.output.slice(-300)}`);
    return;
  }
  try {
    const base = `http://127.0.0.1:${portFree}/v1`;
    const rawToken = randomBytes(32).toString('hex');
    const localEmail = email('devoverride-free');
    const user = await prisma.user.upsert({
      where: { email: localEmail },
      create: { email: localEmail, authProvider: 'magic' },
      update: {},
      select: { id: true },
    });
    // A REAL lifetime (all-access) row — the override must still win.
    await prisma.entitlement.create({
      data: { userId: user.id, kind: 'lifetime_unlock', status: 'active', source: 'admin' },
    });
    await prisma.magicLinkToken.create({
      data: { email: localEmail, tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() + 15 * 60_000) },
    });
    const verifyRes = await fetch(`${base}/auth/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    const session = (await verifyRes.json()) as { accessToken: string };
    const me = (await httpFetch(base, '/me', { token: session.accessToken })).body as {
      ownsAllEditions?: boolean;
      ownedEditionSlugs?: string[];
    };
    expectTrue(
      'DEV_FORCE_MEMBERSHIP=free: /v1/me ownsAllEditions === false DESPITE a real lifetime row',
      me.ownsAllEditions === false && JSON.stringify(me.ownedEditionSlugs) === '[]',
      JSON.stringify(me),
    );
  } finally {
    outcomeFree.child.kill();
  }
}

async function checkBundle(): Promise<void> {
  console.log('\n── Bundle (spawned child instance with ALL_EDITIONS_PRICE_CENTS set) ──');

  const port = 18199;
  const outcome = await spawnAndWait(
    cleanEnv({ ALL_EDITIONS_PRICE_CENTS: '9900', STRIPE_PRICE_ALL_EDITIONS: 'price_f86bundle' }),
    port,
  );
  if (!outcome.listened || !outcome.child) {
    skip('bundle: present when configured and ≥2 live editions', `spawned instance did not boot: ${outcome.output.slice(-300)}`);
    return;
  }
  try {
    const base = `http://127.0.0.1:${port}/v1`;
    const anon = (await httpFetch(base, '/editions')).body as { bundle: { owned: boolean; purchasable: boolean; price: { label: string } } | null };
    expectTrue('bundle: present (configured + edition_europe + fixture edition B both live)', anon.bundle !== null, JSON.stringify(anon.bundle));
    expectTrue('bundle anonymous: owned === false, purchasable === true', anon.bundle?.owned === false && anon.bundle?.purchasable === true, JSON.stringify(anon.bundle));
    expectTrue('bundle: price.label === "€99"', anon.bundle?.price.label === '€99', JSON.stringify(anon.bundle?.price));
    expectTrue('bundle: response JSON never contains "stripePriceId"', !JSON.stringify(anon).includes('stripePriceId'));

    // An all-access (lifetime) user owns the bundle too.
    const rawToken = randomBytes(32).toString('hex');
    const localEmail = email('bundle-allaccess');
    const user = await prisma.user.upsert({
      where: { email: localEmail },
      create: { email: localEmail, authProvider: 'magic' },
      update: {},
      select: { id: true },
    });
    await prisma.entitlement.create({ data: { userId: user.id, kind: 'lifetime_unlock', status: 'active', source: 'admin' } });
    await prisma.magicLinkToken.create({
      data: { email: localEmail, tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() + 15 * 60_000) },
    });
    const verifyRes = await fetch(`${base}/auth/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    const session = (await verifyRes.json()) as { accessToken: string };
    const owned = (await httpFetch(base, '/editions', { token: session.accessToken })).body as {
      bundle: { owned: boolean; purchasable: boolean } | null;
    };
    expectTrue('bundle [allAccess]: owned === true, purchasable === false', owned.bundle?.owned === true && owned.bundle?.purchasable === false, JSON.stringify(owned.bundle));
  } finally {
    outcome.child.kill();
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function preflight(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) throw new Error(`health responded ${res.status}`);
  } catch (err) {
    console.error('\n\x1b[31mCannot reach the API for edition-access verification.\x1b[0m');
    console.error(`  Reason: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
  }
}

async function main(): Promise<void> {
  console.log('TASK_86 — Edition access verification');
  console.log(`API base: ${API_BASE}\n`);

  await preflight();
  await cleanup();

  try {
    const f = await ensureFixtures();

    checkTruthTable(f);

    const sessions: Record<string, UserSession> = {
      free: await seedUserAndSignIn('free', []),
      ownsA: await seedUserAndSignIn('ownsa', [{ kind: 'edition_unlock', editionId: f.editionAId }]),
      ownsB: await seedUserAndSignIn('ownsb', [{ kind: 'edition_unlock', editionId: f.editionBId }]),
      ownsAplusB: await seedUserAndSignIn('ownsaplusb', [
        { kind: 'edition_unlock', editionId: f.editionAId },
        { kind: 'edition_unlock', editionId: f.editionBId },
      ]),
      allAccess: await seedUserAndSignIn('allaccess', [{ kind: 'lifetime_unlock', editionId: null }]),
      expiredB: await seedUserAndSignIn('expiredb', [
        { kind: 'edition_unlock', editionId: f.editionBId, expiresAt: new Date(Date.now() - 86_400_000) },
      ]),
      revokedB: await seedUserAndSignIn('revokedb', [
        { kind: 'edition_unlock', editionId: f.editionBId, status: 'revoked' },
      ]),
      refundedB: await seedUserAndSignIn('refundedb', [
        { kind: 'edition_unlock', editionId: f.editionBId, status: 'refunded' },
      ]),
    };

    await checkPublicCourts(f, sessions);
    await checkCollectionsAndSaved(f, sessions);
    await checkMe(f, sessions);
    await checkEditionsEndpoint(f, sessions);
    await checkDbConstraints(f, sessions.free.userId);
    await checkDevForceMembership(f);
    await checkBundle();
  } finally {
    await cleanup();
    await prisma.$disconnect().catch(() => undefined);
  }

  console.log('\n──────────────────────────────────────────────');
  const failed = results.filter((r) => !r.ok);
  console.log(`Total checks: ${results.length}   Passed: ${results.length - failed.length}   Failed: ${failed.length}   Skipped: ${skips.length}`);
  if (failed.length) {
    console.log('\nFailing checks:');
    for (const fail of failed) console.log(`  - ${fail.name}`);
  }
  if (skips.length && process.env.ALLOW_SKIPS !== '1') {
    console.log('\n\x1b[31mSkips are not allowed (set ALLOW_SKIPS=1 to override).\x1b[0m');
    process.exit(1);
  }
  if (failed.length) {
    console.log('\n\x1b[31mEDITION ACCESS VERIFICATION FAILED\x1b[0m\n');
    process.exit(1);
  }
  console.log('\n\x1b[32mEDITION ACCESS VERIFIED.\x1b[0m\n');
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exit(1);
});
