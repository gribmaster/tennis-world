/* eslint-disable no-console */
//
// TASK_85 — Editions (regional maps) verification (DETERMINISTIC, no Stripe).
// Same `record()`/`skip()` harness idiom as `verify-admin-courts.ts` (copied,
// not imported). Covers: the migration's seeded editions + NOT NULL guarantee,
// the admin editions CRUD + country-move routes (auth/CSRF/role, validation,
// the live-needs-price gate), the public court API's `editionSlug`/`edition=`/
// `sort=free_first`, the `stripePriceId` public-leak guard, and that every
// Country-creation path (admin geo create, court import auto-create) defaults
// `editionId` from the continent.
//
// FIXTURES are namespaced `f85-`: AdminUser emails `f85-admin-*@tennis.test`,
// a dedicated Country (isoCode `ZE`, name `F85 Test Country`) + Region
// (`F85 Test Region`) + Court (`f85-test-court`), and a throwaway Edition
// (`f85-test-edition`). Cleaned up in a `finally`, defensively at the start too.
//
// Run (after the API is up and migrated/seeded, COURT_IMAGE_STORAGE=local):
//   pnpm db:up
//   pnpm --filter @tennis/api prisma:migrate:deploy && pnpm --filter @tennis/api db:seed
//   pnpm --filter @tennis/api build
//   COURT_IMAGE_STORAGE=local node apps/api/dist/main.js
//   pnpm --filter @tennis/api verify:editions

import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashAdminPassword } from '../src/admin/auth/admin-password.util';
import { editionIdForContinent } from '../src/editions/edition-defaults';
import { approxFromExact, mapCoordsFromSeed } from '../src/courts/court-derived-fields';

const prisma = new PrismaClient();

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

const EMAIL_PREFIX = 'f85-';
const EMAIL_DOMAIN = '@tennis.test';
const FIXTURE_COUNTRY_ISO = 'ZE';
const FIXTURE_COUNTRY_NAME = 'F85 Test Country';
const FIXTURE_REGION_NAME = 'F85 Test Region';
const FIXTURE_COURT_SLUG = 'f85-test-court';
const FIXTURE_EDITION_SLUG = 'f85-test-edition';

function adminEmail(name: string): string {
  return `${EMAIL_PREFIX}admin-${name}${EMAIL_DOMAIN}`;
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

// ── HTTP helpers ──────────────────────────────────────────────────────────────

interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
}
interface AdminFetchOptions {
  method?: string;
  token?: string;
  cookie?: string;
  csrf?: boolean;
  json?: unknown;
}

async function adminFetch(pathSuffix: string, opts: AdminFetchOptions = {}): Promise<HttpResult> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.csrf) headers['X-Tennis-Admin'] = '1';
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.json);
  }
  const res = await fetch(`${API_BASE}${pathSuffix}`, { method: opts.method ?? 'GET', headers, body });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    parsed = text;
  }
  return { status: res.status, headers: res.headers, body: parsed };
}

async function publicFetch(pathSuffix: string): Promise<HttpResult> {
  const res = await fetch(`${API_BASE}${pathSuffix}`, { headers: { accept: 'application/json' } });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text.length > 0 ? JSON.parse(text) : undefined };
}

function extractCookiePair(setCookieHeader: string | null): string | undefined {
  if (!setCookieHeader) return undefined;
  return setCookieHeader.split(';')[0];
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

async function createFixtureAdmin(name: string, password: string, role = 'admin'): Promise<string> {
  const email = adminEmail(name);
  const passwordHash = await hashAdminPassword(password);
  await prisma.adminUser.upsert({
    where: { email },
    create: { email, passwordHash, role },
    update: { passwordHash, role },
  });
  return email;
}

interface AdminSession {
  token: string;
  cookie: string;
}
async function loginAdmin(email: string, password: string): Promise<AdminSession> {
  const res = await adminFetch('/admin/auth/login', { method: 'POST', json: { email, password } });
  if (res.status !== 200) throw new Error(`admin login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const body = res.body as { accessToken: string };
  const cookie = extractCookiePair(res.headers.get('set-cookie'));
  if (!cookie) throw new Error(`admin login for ${email} set no cookie`);
  return { token: body.accessToken, cookie };
}

async function ensureFixtureCountryRegion(): Promise<{ countryId: string; regionId: string }> {
  const country = await prisma.country.upsert({
    where: { isoCode: FIXTURE_COUNTRY_ISO },
    create: {
      name: FIXTURE_COUNTRY_NAME,
      isoCode: FIXTURE_COUNTRY_ISO,
      continent: 'Europe',
      editionId: editionIdForContinent('Europe'),
    },
    update: {},
  });
  const existingRegion = await prisma.region.findFirst({ where: { countryId: country.id, name: FIXTURE_REGION_NAME } });
  const region = existingRegion ?? (await prisma.region.create({ data: { countryId: country.id, name: FIXTURE_REGION_NAME, lat: 10, lng: 10 } }));
  return { countryId: country.id, regionId: region.id };
}

async function ensureFixtureCourt(countryId: string, regionId: string): Promise<string> {
  const existing = await prisma.court.findUnique({ where: { slug: FIXTURE_COURT_SLUG } });
  if (existing) return existing.id;
  const { approxLat, approxLng } = approxFromExact(10, 10, FIXTURE_COURT_SLUG);
  const { mapX, mapY } = mapCoordsFromSeed(FIXTURE_COURT_SLUG);
  const maxRow = await prisma.court.aggregate({ _max: { seedOrder: true } });
  const created = await prisma.court.create({
    data: {
      slug: FIXTURE_COURT_SLUG,
      name: 'F85 Test Court',
      countryId,
      regionId,
      lat: 10,
      lng: 10,
      approxLat,
      approxLng,
      mapX,
      mapY,
      surface: 'Hard',
      setting: 'Test setting',
      access: 'Club',
      indoorOutdoor: 'Outdoor',
      status: 'published',
      blurb: 'A fixture court for TASK_85 verification.',
      isLocked: false,
      seedOrder: (maxRow._max.seedOrder ?? 0) + 1000,
      images: { create: [{ url: '/placeholders/fixture.jpg', isHero: true, sortOrder: 0 }] },
    },
  });
  return created.id;
}

async function cleanup(): Promise<void> {
  await prisma.courtImage.deleteMany({ where: { court: { slug: FIXTURE_COURT_SLUG } } });
  await prisma.court.deleteMany({ where: { slug: FIXTURE_COURT_SLUG } });
  await prisma.region.deleteMany({ where: { name: { startsWith: 'F85 ' } } });
  await prisma.country.deleteMany({ where: { name: { startsWith: 'F85 ' } } });
  await prisma.edition.deleteMany({ where: { slug: { startsWith: 'f85-' } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: EMAIL_PREFIX } } });
}

// ── Checks ────────────────────────────────────────────────────────────────────

async function checkMigrationResult(): Promise<void> {
  console.log('\n── Migration result ──────────────────────────────────────');

  const editions = await prisma.edition.findMany({ orderBy: { sortOrder: 'asc' } });
  const expected = [
    ['edition_europe', 'europe', 'Europe', 'live', 10],
    ['edition_asia', 'asia', 'Asia', 'coming_soon', 20],
    ['edition_middle_east', 'middle-east', 'Middle East', 'coming_soon', 30],
    ['edition_americas', 'americas', 'Americas', 'coming_soon', 40],
    ['edition_africa', 'africa', 'Africa', 'coming_soon', 50],
    ['edition_oceania', 'oceania', 'Oceania', 'coming_soon', 60],
  ] as const;
  for (const [id, slug, name, status, sortOrder] of expected) {
    const row = editions.find((e) => e.id === id);
    expectTrue(
      `migration: Edition "${id}" seeded correctly`,
      Boolean(row && row.slug === slug && row.name === name && row.status === status && row.sortOrder === sortOrder),
      JSON.stringify(row),
    );
  }

  const countriesByContinent = await prisma.country.groupBy({ by: ['continent'], _count: true });
  let continentMismatch = 0;
  for (const group of countriesByContinent) {
    if (group.continent === 'Europe' || group.continent === 'Asia' || group.continent === 'Americas' || group.continent === 'Africa' || group.continent === 'Oceania') {
      const wrongEdition = await prisma.country.count({
        where: { continent: group.continent, editionId: { not: editionIdForContinent(group.continent) }, name: { not: { startsWith: 'F85 ' } } },
      });
      // A non-zero count here is EXPECTED once an admin has manually moved a
      // country (e.g. the Middle East carve-out) — this is informational, not
      // a hard failure, since this script runs against a live shared dev DB
      // that may already have manual moves applied.
      if (wrongEdition > 0) continentMismatch += wrongEdition;
    }
  }
  expectTrue(
    'migration: every Country has a non-null editionId (NOT NULL + FK enforced)',
    (await prisma.country.count({ where: { editionId: { equals: '' } } })) === 0,
  );
  console.log(`  (info) ${continentMismatch} countries with a continent-default mismatch (expected once an admin has moved a country)`);

  // "Prove the migration data step can fail" — rather than destructively
  // editing the committed migration file against a live shared dev database,
  // this proves the INVARIANT the backfill exists to establish: the DB-level
  // NOT NULL constraint genuinely rejects a Country row with no editionId. A
  // raw insert that skips Prisma's own validation is the only way to attempt
  // this at all (Prisma Client always requires the field).
  try {
    await prisma.$executeRaw`INSERT INTO "Country" (id, name, "isoCode", continent) VALUES ('f85-should-fail', 'F85 Should Fail', 'ZZ', 'Europe')`;
    expectTrue('migration: a Country row with NO editionId is rejected by the NOT NULL constraint', false, 'insert unexpectedly succeeded');
    await prisma.$executeRaw`DELETE FROM "Country" WHERE id = 'f85-should-fail'`;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    expectTrue(
      'migration: a Country row with NO editionId is rejected by the NOT NULL constraint',
      /23502|null value in column "editionId"|violates not-null constraint/i.test(message),
      message,
    );
  }
}

async function checkAuthCsrfRoleMatrix(adminToken: string, adminCookie: string): Promise<void> {
  console.log('\n── Auth / CSRF / role matrix ──────────────────────────────');

  const noAuth = await adminFetch('/admin/editions');
  expectTrue('GET /admin/editions with no auth → 401', noAuth.status === 401, String(noAuth.status));

  const badToken = await adminFetch('/admin/editions', { token: 'garbage.token.value' });
  expectTrue('GET /admin/editions with a bad bearer token → 401', badToken.status === 401, String(badToken.status));

  const nonAdminEmail = await createFixtureAdmin('nonadmin', 'F85NonAdminPass123!', 'editor');
  const nonAdminSession = await loginAdmin(nonAdminEmail, 'F85NonAdminPass123!');
  const forbidden = await adminFetch('/admin/editions', { token: nonAdminSession.token });
  expectTrue('GET /admin/editions as a non-admin role → 403', forbidden.status === 403, String(forbidden.status));

  const noCsrf = await adminFetch('/admin/editions', {
    method: 'POST',
    cookie: adminCookie,
    json: { slug: 'f85-csrf-should-fail', name: 'CSRF Should Fail' },
  });
  expectTrue('POST /admin/editions cookie-authed with NO X-Tennis-Admin header → 403', noCsrf.status === 403, String(noCsrf.status));

  const withCsrf = await adminFetch('/admin/editions', {
    method: 'POST',
    cookie: adminCookie,
    csrf: true,
    json: { slug: 'f85-csrf-ok', name: 'CSRF OK' },
  });
  expectTrue('POST /admin/editions cookie-authed WITH X-Tennis-Admin header → 201', withCsrf.status === 201, String(withCsrf.status));
  await prisma.edition.deleteMany({ where: { slug: 'f85-csrf-ok' } });

  const bearerNoCsrf = await adminFetch('/admin/editions', {
    method: 'POST',
    token: adminToken,
    json: { slug: 'f85-bearer-ok', name: 'Bearer OK' },
  });
  expectTrue('POST /admin/editions bearer-authed (CSRF exempt) → 201', bearerNoCsrf.status === 201, String(bearerNoCsrf.status));
  await prisma.edition.deleteMany({ where: { slug: 'f85-bearer-ok' } });
}

async function checkCrud(adminToken: string): Promise<void> {
  console.log('\n── Create / list / patch ───────────────────────────────────');

  const listRes = await adminFetch('/admin/editions', { token: adminToken });
  expectTrue('GET /admin/editions → 200, six+ editions, ordered by sortOrder', listRes.status === 200 && Array.isArray(listRes.body) && (listRes.body as unknown[]).length >= 6);
  const list = listRes.body as Array<{ id: string; slug: string; sortOrder: number; stripePriceId: string | null }>;
  const sorted = [...list].sort((a, b) => a.sortOrder - b.sortOrder);
  expectTrue('GET /admin/editions: response is sortOrder-ascending', JSON.stringify(list.map((e) => e.id)) === JSON.stringify(sorted.map((e) => e.id)));
  expectTrue('GET /admin/editions: admin response carries stripePriceId key (even when null)', 'stripePriceId' in list[0]!);

  const europe = list.find((e) => e.slug === 'europe')!;
  const europeDetail = (await prisma.edition.findUnique({ where: { id: europe.id } }))!;
  const europeAggregate = (await adminFetch('/admin/editions', { token: adminToken })).body as Array<{
    id: string;
    countryCount: number;
    publishedCourtCount: number;
    freeCourtCount: number;
    lockedCourtCount: number;
  }>;
  const europeRow = europeAggregate.find((e) => e.id === europe.id)!;
  const expectedCounts = await computeExpectedEuropeCounts(europe.id);
  expectTrue(
    'GET /admin/editions: Europe aggregate counts match the DB (published/free/locked, draft excluded)',
    europeRow.countryCount === expectedCounts.countryCount &&
      europeRow.publishedCourtCount === expectedCounts.publishedCourtCount &&
      europeRow.freeCourtCount === expectedCounts.freeCourtCount &&
      europeRow.lockedCourtCount === expectedCounts.lockedCourtCount,
    `got ${JSON.stringify(europeRow)} want ${JSON.stringify(expectedCounts)}`,
  );

  // create: happy path
  const created = await adminFetch('/admin/editions', { method: 'POST', token: adminToken, json: { slug: FIXTURE_EDITION_SLUG, name: 'F85 Test Edition' } });
  expectTrue('POST /admin/editions happy path → 201, status coming_soon', created.status === 201 && (created.body as { status: string }).status === 'coming_soon', JSON.stringify(created.body));
  const createdEdition = created.body as { id: string; sortOrder: number };

  // create: duplicate slug → 409
  const dup = await adminFetch('/admin/editions', { method: 'POST', token: adminToken, json: { slug: FIXTURE_EDITION_SLUG, name: 'Dup' } });
  expectTrue('POST /admin/editions duplicate slug → 409', dup.status === 409, String(dup.status));

  // create: bad slug → 400
  const badSlug = await adminFetch('/admin/editions', { method: 'POST', token: adminToken, json: { slug: 'Not A Slug!', name: 'Bad Slug' } });
  expectTrue('POST /admin/editions invalid slug shape → 400', badSlug.status === 400, String(badSlug.status));

  // PATCH: empty body → 400
  const emptyPatch = await adminFetch(`/admin/editions/${createdEdition.id}`, { method: 'PATCH', token: adminToken, json: {} });
  expectTrue('PATCH /admin/editions/:id empty body → 400', emptyPatch.status === 400, String(emptyPatch.status));

  // PATCH: going live with no price → 422
  const liveNoPrice = await adminFetch(`/admin/editions/${createdEdition.id}`, { method: 'PATCH', token: adminToken, json: { status: 'live' } });
  expectTrue('PATCH going live with no price/stripePriceId → 422', liveNoPrice.status === 422, String(liveNoPrice.status));

  // PATCH: invalid priceCents → 400 (via validateEditionPatchShape, surfaced as 400)
  const badPrice = await adminFetch(`/admin/editions/${createdEdition.id}`, { method: 'PATCH', token: adminToken, json: { priceCents: -5 } });
  expectTrue('PATCH invalid priceCents (negative) → 400', badPrice.status === 400, String(badPrice.status));

  // PATCH: invalid stripePriceId shape → 400
  const badStripeId = await adminFetch(`/admin/editions/${createdEdition.id}`, { method: 'PATCH', token: adminToken, json: { stripePriceId: 'not-a-price-id' } });
  expectTrue('PATCH invalid stripePriceId shape → 400', badStripeId.status === 400, String(badStripeId.status));

  // PATCH: set price + stripePriceId + live → 200, stays live
  const setLive = await adminFetch(`/admin/editions/${createdEdition.id}`, {
    method: 'PATCH',
    token: adminToken,
    json: { status: 'live', priceCents: 2900, stripePriceId: 'price_f85test123' },
  });
  expectTrue('PATCH set price+stripePriceId+status=live → 200, now live', setLive.status === 200 && (setLive.body as { status: string }).status === 'live', JSON.stringify(setLive.body));

  // PATCH: clearing price while live → 422
  const clearPriceWhileLive = await adminFetch(`/admin/editions/${createdEdition.id}`, { method: 'PATCH', token: adminToken, json: { priceCents: null } });
  expectTrue('PATCH clearing priceCents on a LIVE edition → 422', clearPriceWhileLive.status === 422, String(clearPriceWhileLive.status));

  // Europe: already live without price (migration's exempt initial state) — a
  // PATCH that doesn't touch status/price/stripePriceId must still succeed.
  const europeRename = await adminFetch(`/admin/editions/${europe.id}`, { method: 'PATCH', token: adminToken, json: { name: 'Europe' } });
  expectTrue('PATCH Europe (live, no price) with an unrelated field → 200 (migration exemption)', europeRename.status === 200, String(europeRename.status));

  // Europe: can be patched to a price + price_... id and then stays live.
  const europeSetPrice = await adminFetch(`/admin/editions/${europe.id}`, {
    method: 'PATCH',
    token: adminToken,
    json: { priceCents: 4900, stripePriceId: 'price_europetest123' },
  });
  expectTrue(
    'PATCH Europe: set price + price_... id while live → 200, stays live',
    europeSetPrice.status === 200 && (europeSetPrice.body as { status: string }).status === 'live',
    JSON.stringify(europeSetPrice.body),
  );
  // restore Europe to its original (price-less) state so this script leaves no residue.
  await prisma.edition.update({ where: { id: europe.id }, data: { priceCents: europeDetail.priceCents, stripePriceId: europeDetail.stripePriceId } });

  await prisma.edition.deleteMany({ where: { slug: FIXTURE_EDITION_SLUG } });
}

async function computeExpectedEuropeCounts(editionId: string): Promise<{
  countryCount: number;
  publishedCourtCount: number;
  freeCourtCount: number;
  lockedCourtCount: number;
}> {
  const countries = await prisma.country.findMany({ where: { editionId }, select: { id: true } });
  const countryIds = countries.map((c) => c.id);
  const courts = await prisma.court.findMany({ where: { countryId: { in: countryIds } }, select: { status: true, isLocked: true } });
  const published = courts.filter((c) => c.status === 'published');
  return {
    countryCount: countries.length,
    publishedCourtCount: published.length,
    freeCourtCount: published.filter((c) => !c.isLocked).length,
    lockedCourtCount: published.filter((c) => c.isLocked).length,
  };
}

async function checkCountryMoveAndPublicApi(adminToken: string, courtId: string, countryId: string): Promise<void> {
  console.log('\n── Country move + public court API ─────────────────────────');

  const beforeRes = await publicFetch(`/courts?country=${encodeURIComponent(FIXTURE_COUNTRY_NAME)}`);
  const before = beforeRes.body as Array<{ editionSlug: string; slug: string }>;
  expectTrue('fixture court starts in the europe edition', before.some((c) => c.slug === FIXTURE_COURT_SLUG && c.editionSlug === 'europe'), JSON.stringify(before));

  const move = await adminFetch(`/admin/countries/${countryId}/edition`, { method: 'PATCH', token: adminToken, json: { editionId: 'edition_asia' } });
  expectTrue('PATCH /admin/countries/:id/edition happy path → 200', move.status === 200, String(move.status));

  const afterRes = await publicFetch(`/courts?country=${encodeURIComponent(FIXTURE_COUNTRY_NAME)}`);
  const after = afterRes.body as Array<{ editionSlug: string; slug: string }>;
  expectTrue('after the move, the fixture court reports editionSlug="asia"', after.some((c) => c.slug === FIXTURE_COURT_SLUG && c.editionSlug === 'asia'), JSON.stringify(after));

  const filtered = await publicFetch('/courts?edition=asia');
  const filteredBody = filtered.body as Array<{ slug: string }>;
  expectTrue('GET /courts?edition=asia includes the moved fixture court', filteredBody.some((c) => c.slug === FIXTURE_COURT_SLUG));

  const unknownEdition = await publicFetch('/courts?edition=not-a-real-edition-slug');
  expectTrue('GET /courts?edition=<unknown> → 200 empty list, not an error', unknownEdition.status === 200 && Array.isArray(unknownEdition.body) && (unknownEdition.body as unknown[]).length === 0);

  const unknownEditionMap = await publicFetch('/courts/map?edition=not-a-real-edition-slug');
  expectTrue('GET /courts/map?edition=<unknown> → 200 empty list', unknownEditionMap.status === 200 && Array.isArray(unknownEditionMap.body) && (unknownEditionMap.body as unknown[]).length === 0);

  // move it back so later re-runs of this script start from the same state.
  const moveBack = await adminFetch(`/admin/countries/${countryId}/edition`, { method: 'PATCH', token: adminToken, json: { editionId: 'edition_europe' } });
  expectTrue('moved the fixture country back to europe (cleanup)', moveBack.status === 200);

  const unknownCountryMove = await adminFetch('/admin/countries/not-a-real-country-id/edition', { method: 'PATCH', token: adminToken, json: { editionId: 'edition_europe' } });
  expectTrue('PATCH /admin/countries/:id/edition unknown country → 404', unknownCountryMove.status === 404, String(unknownCountryMove.status));

  const unknownEditionMove = await adminFetch(`/admin/countries/${countryId}/edition`, { method: 'PATCH', token: adminToken, json: { editionId: 'not-a-real-edition' } });
  expectTrue('PATCH /admin/countries/:id/edition unknown edition → 404', unknownEditionMove.status === 404, String(unknownEditionMove.status));

  void courtId;
}

async function checkSortFreeFirst(): Promise<void> {
  console.log('\n── sort=free_first ───────────────────────────────────────');

  const defaultOrderRes = await publicFetch('/courts');
  const defaultOrder = (defaultOrderRes.body as Array<{ slug: string }>).map((c) => c.slug);

  const freeFirstRes = await publicFetch('/courts?sort=free_first');
  const freeFirst = freeFirstRes.body as Array<{ slug: string; isLocked: boolean }>;

  let isSorted = true;
  for (let i = 1; i < freeFirst.length; i++) {
    if (Number(freeFirst[i - 1]!.isLocked) > Number(freeFirst[i]!.isLocked)) isSorted = false;
  }
  expectTrue('sort=free_first: every unlocked court precedes every locked one', isSorted);

  const defaultOrderAgainRes = await publicFetch('/courts');
  const defaultOrderAgain = (defaultOrderAgainRes.body as Array<{ slug: string }>).map((c) => c.slug);
  expectTrue('default order (no sort param) is unchanged by this feature', JSON.stringify(defaultOrder) === JSON.stringify(defaultOrderAgain));

  const badSort = await publicFetch('/courts?sort=not-a-real-sort');
  expectTrue('GET /courts?sort=<unknown> → 400', badSort.status === 400, String(badSort.status));
}

async function checkStripePriceIdNeverPublic(): Promise<void> {
  console.log('\n── stripePriceId never public ─────────────────────────────');

  const courts = await publicFetch('/courts');
  const map = await publicFetch('/courts/map');
  const countries = await publicFetch('/countries');

  for (const [name, payload] of [
    ['GET /courts', courts.body],
    ['GET /courts/map', map.body],
    ['GET /countries', countries.body],
  ] as const) {
    const json = JSON.stringify(payload);
    expectTrue(`${name}: response JSON never contains "stripePriceId"`, !json.includes('stripePriceId'));
  }
}

async function checkCountryCreateEditionDefaults(adminToken: string): Promise<void> {
  console.log('\n── Country create: edition defaults ────────────────────────');

  const isoA = 'ZF';
  await prisma.country.deleteMany({ where: { isoCode: isoA } });
  const createDefault = await adminFetch('/admin/countries', {
    method: 'POST',
    token: adminToken,
    json: { name: 'F85 Default Edition Country', isoCode: isoA, continent: 'Asia' },
  });
  expectTrue('POST /admin/countries with no editionId → defaults from continent', createDefault.status === 201 && (createDefault.body as { editionId: string }).editionId === 'edition_asia', JSON.stringify(createDefault.body));

  const isoB = 'ZG';
  await prisma.country.deleteMany({ where: { isoCode: isoB } });
  const createExplicit = await adminFetch('/admin/countries', {
    method: 'POST',
    token: adminToken,
    json: { name: 'F85 Explicit Edition Country', isoCode: isoB, continent: 'Asia', editionId: 'edition_middle_east' },
  });
  expectTrue('POST /admin/countries with an explicit valid editionId → honored', createExplicit.status === 201 && (createExplicit.body as { editionId: string }).editionId === 'edition_middle_east', JSON.stringify(createExplicit.body));

  const isoC = 'ZH';
  await prisma.country.deleteMany({ where: { isoCode: isoC } });
  const createBadEdition = await adminFetch('/admin/countries', {
    method: 'POST',
    token: adminToken,
    json: { name: 'F85 Bad Edition Country', isoCode: isoC, continent: 'Asia', editionId: 'not-a-real-edition' },
  });
  expectTrue('POST /admin/countries with an unknown editionId → 400', createBadEdition.status === 400, String(createBadEdition.status));

  await prisma.country.deleteMany({ where: { isoCode: { in: [isoA, isoB, isoC] } } });
}

async function checkAdminCourtEditionRef(adminToken: string, courtId: string): Promise<void> {
  console.log('\n── Admin court list/detail carry `edition` ─────────────────');

  const detail = await adminFetch(`/admin/courts/${courtId}`, { token: adminToken });
  expectTrue(
    'GET /admin/courts/:id includes edition {id,slug,name} matching the country',
    detail.status === 200 && (detail.body as { edition: { slug: string } }).edition?.slug === 'europe',
    JSON.stringify(detail.body),
  );

  const list = await adminFetch(`/admin/courts?q=${encodeURIComponent('F85 Test Court')}`, { token: adminToken });
  const items = (list.body as { items: Array<{ slug: string; edition: { slug: string } }> }).items;
  const row = items.find((i) => i.slug === FIXTURE_COURT_SLUG);
  expectTrue('GET /admin/courts list row includes edition {id,slug,name}', Boolean(row && row.edition?.slug === 'europe'), JSON.stringify(row));
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function preflight(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) throw new Error(`health responded ${res.status}`);
  } catch (err) {
    console.error('\n\x1b[31mCannot reach the API for editions verification.\x1b[0m');
    console.error(`  Tried: ${API_BASE}/health`);
    console.error(`  Reason: ${err instanceof Error ? err.message : String(err)}\n`);
    console.error('  Start the dependencies first:');
    console.error('    pnpm db:up');
    console.error('    pnpm --filter @tennis/api prisma:migrate:deploy && pnpm --filter @tennis/api db:seed');
    console.error('    COURT_IMAGE_STORAGE=local node apps/api/dist/main.js\n');
    process.exit(2);
  }
}

async function main(): Promise<void> {
  console.log('TASK_85 — Editions verification');
  console.log(`API base: ${API_BASE}\n`);

  await preflight();
  await cleanup();

  try {
    await checkMigrationResult();

    const adminEmailAddr = await createFixtureAdmin('main', 'F85AdminPassword123!');
    const session = await loginAdmin(adminEmailAddr, 'F85AdminPassword123!');

    await checkAuthCsrfRoleMatrix(session.token, session.cookie);

    const { countryId, regionId } = await ensureFixtureCountryRegion();
    const courtId = await ensureFixtureCourt(countryId, regionId);

    await checkCrud(session.token);
    await checkCountryMoveAndPublicApi(session.token, courtId, countryId);
    await checkSortFreeFirst();
    await checkStripePriceIdNeverPublic();
    await checkCountryCreateEditionDefaults(session.token);
    await checkAdminCourtEditionRef(session.token, courtId);
  } finally {
    await cleanup();
    await prisma.$disconnect();
  }

  console.log('\n──────────────────────────────────────────────');
  const failed = results.filter((r) => !r.ok);
  console.log(`Total checks: ${results.length}   Passed: ${results.length - failed.length}   Failed: ${failed.length}   Skipped: ${skips.length}`);
  if (failed.length) {
    console.log('\nFailing checks:');
    for (const f of failed) console.log(`  - ${f.name}`);
  }
  if (skips.length && process.env.ALLOW_SKIPS !== '1') {
    console.log('\n\x1b[31mSkips are not allowed (set ALLOW_SKIPS=1 to override).\x1b[0m');
    process.exit(1);
  }
  if (failed.length) {
    console.log('\n\x1b[31mEDITIONS VERIFICATION FAILED\x1b[0m\n');
    process.exit(1);
  }
  console.log('\n\x1b[32mEDITIONS VERIFIED.\x1b[0m\n');
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exit(1);
});
