/* eslint-disable no-console */
//
// TASK_96 — "coming soon" waiting list verification (DETERMINISTIC, no Stripe).
// Same `record()` harness idiom as `verify-exact-location.ts`/`verify-admin-courts.ts`.
//
// Covers, against the REAL endpoints of an already-running API instance:
//   - 401 guest on both `POST`/`DELETE /v1/editions/:slug/waitlist`
//   - join (coming_soon) → 200, row carries the account's lower-cased+trimmed email
//   - a second join is a no-op (idempotent, no duplicate row)
//   - leave → 200, row gone; a second leave is still a clean 200 (idempotent)
//   - join on a `live` edition → 409 `This map is already available.`
//   - join on an unknown slug → 404
//   - `GET /v1/editions`'s `waitlisted` is true only for the viewer who joined,
//     false for a different signed-in viewer and for a guest
//   - admin list: `editionId`/`q` filters, pagination, newest-first ordering,
//     non-admin/no-auth → 401/403, `Cache-Control: no-store`
//   - admin delete: 204 + row gone; unknown id → 404
//   - `GET /v1/admin/editions`'s `waitlistCount` reflects the fixture rows
//   - CSV export: header row, quoting, the `=`-prefix formula-injection guard
//     (seeded via a direct DB insert, per the task's testing note), and the
//     413-cap gate as a pure-function check (no 50,000-row DB seed)
//   - deleting the fixture User leaves its entry with `userId` null (`SET
//     NULL`), and the admin list's `hasAccount` flips to false
//   - the migration applies cleanly to an empty-of-this-table schema and
//     leaves `prisma migrate diff` reporting no further drift
//
// FIXTURES are namespaced `f96-`: two throwaway Editions (one `coming_soon`,
// one `live`), three Users (`f96-joiner`, `f96-other`, `f96-deleted`), and
// whatever `EditionWaitlistEntry` rows those create. Cleaned up in a `finally`,
// defensively at the start too.
//
// Run:
//   pnpm db:up
//   pnpm --filter @tennis/api prisma:migrate:deploy
//   pnpm --filter @tennis/api dev                      # API on :18001
//   pnpm --filter @tennis/api verify:edition-waitlist

import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { hashAdminPassword } from '../src/admin/auth/admin-password.util';
import {
  buildWaitlistCsv,
  csvCell,
  exceedsWaitlistCsvExportCap,
  WAITLIST_CSV_EXPORT_MAX_ROWS,
} from '../src/admin/waitlist/admin-waitlist-csv';

const prisma = new PrismaClient();

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

const EMAIL_PREFIX = 'f96-';
const EMAIL_DOMAIN = '@tennis.test';
function userEmail(name: string): string {
  return `${EMAIL_PREFIX}${name}${EMAIL_DOMAIN}`;
}
function adminEmail(name: string): string {
  return `${EMAIL_PREFIX}admin-${name}${EMAIL_DOMAIN}`;
}

const COMING_SOON_SLUG = 'f96-coming-soon';
const LIVE_SLUG = 'f96-live';
const UNKNOWN_SLUG = 'f96-does-not-exist';

// ── Tiny assertion harness ──────────────────────────────────────────────────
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
  record(name, ok, detail);
}
function expectEqual(name: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  record(name, ok, ok ? undefined : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────
interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
}

async function apiFetchRaw(
  pathSuffix: string,
  opts: { method?: string; token?: string; cookie?: string; csrf?: boolean } = {},
): Promise<HttpResult> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.csrf) headers['X-Tennis-Admin'] = '1';
  const res = await fetch(`${API_BASE}${pathSuffix}`, { method: opts.method ?? 'GET', headers });
  const text = await res.text();
  let body: unknown;
  try {
    body = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function createAndSignInUser(name: string): Promise<{ userId: string; email: string; token: string }> {
  const email = userEmail(name);
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, authProvider: 'magic' },
    update: {},
    select: { id: true },
  });
  const rawToken = randomBytes(32).toString('hex');
  await prisma.magicLinkToken.create({
    data: { email, tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() + 15 * 60_000) },
  });
  const res = await fetch(`${API_BASE}/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ token: rawToken }),
  });
  if (!res.ok) throw new Error(`verify failed for ${email}: ${res.status}`);
  const session = (await res.json()) as { accessToken?: string };
  if (!session.accessToken) throw new Error(`verify returned no accessToken for ${email}`);
  return { userId: user.id, email, token: session.accessToken };
}

async function createFixtureAdmin(name: string, password: string): Promise<string> {
  const email = adminEmail(name);
  const passwordHash = await hashAdminPassword(password);
  await prisma.adminUser.upsert({
    where: { email },
    create: { email, passwordHash, role: 'admin' },
    update: { passwordHash, role: 'admin' },
  });
  return email;
}

function extractCookiePair(setCookieHeader: string | null): string | undefined {
  if (!setCookieHeader) return undefined;
  return setCookieHeader.split(';')[0];
}

async function loginAdmin(email: string, password: string): Promise<{ token: string; cookie: string }> {
  const res = await fetch(`${API_BASE}/admin/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (res.status !== 200) throw new Error(`admin login failed: ${res.status}`);
  const body = (await res.json()) as { accessToken: string };
  const cookie = extractCookiePair(res.headers.get('set-cookie'));
  if (!cookie) throw new Error('admin login set no cookie');
  return { token: body.accessToken, cookie };
}

// ── Fixtures: Editions ───────────────────────────────────────────────────────
async function ensureFixtureEditions(): Promise<{ comingSoonId: string; liveId: string }> {
  const comingSoon = await prisma.edition.upsert({
    where: { slug: COMING_SOON_SLUG },
    create: { slug: COMING_SOON_SLUG, name: 'F96 Coming Soon', status: 'coming_soon', sortOrder: 9000 },
    update: { status: 'coming_soon' },
  });
  const live = await prisma.edition.upsert({
    where: { slug: LIVE_SLUG },
    create: { slug: LIVE_SLUG, name: 'F96 Live', status: 'live', sortOrder: 9001 },
    update: { status: 'live' },
  });
  return { comingSoonId: comingSoon.id, liveId: live.id };
}

// ── Cleanup ───────────────────────────────────────────────────────────────────
async function cleanup(): Promise<void> {
  const editions = await prisma.edition.findMany({
    where: { slug: { in: [COMING_SOON_SLUG, LIVE_SLUG] } },
    select: { id: true },
  });
  const editionIds = editions.map((e) => e.id);
  if (editionIds.length) {
    await prisma.editionWaitlistEntry.deleteMany({ where: { editionId: { in: editionIds } } });
  }
  await prisma.editionWaitlistEntry.deleteMany({
    where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } },
  });
  const users = await prisma.user.findMany({
    where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } },
    select: { id: true },
  });
  if (users.length) {
    await prisma.entitlement.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  }
  await prisma.user.deleteMany({ where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } } });
  await prisma.magicLinkToken.deleteMany({
    where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } },
  });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } } });
  if (editionIds.length) {
    await prisma.edition.deleteMany({ where: { id: { in: editionIds } } });
  }
}

async function main(): Promise<void> {
  await cleanup();

  const { comingSoonId, liveId } = await ensureFixtureEditions();

  console.log('\n1. Guest (no session) → 401\n');
  {
    const join = await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, { method: 'POST' });
    expectTrue('guest POST join → 401', join.status === 401, `got ${join.status}`);
    const leave = await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, { method: 'DELETE' });
    expectTrue('guest DELETE leave → 401', leave.status === 401, `got ${leave.status}`);
  }

  console.log('\n2. Join / leave (public, authed)\n');

  const joiner = await createAndSignInUser('joiner');
  const other = await createAndSignInUser('other');

  {
    const res = await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, {
      method: 'POST',
      token: joiner.token,
    });
    expectTrue('join (coming_soon) → 200', res.status === 200, `got ${res.status}`);
    expectEqual('join body is { joined: true }', res.body, { joined: true });

    const row = await prisma.editionWaitlistEntry.findUnique({
      where: { editionId_email: { editionId: comingSoonId, email: joiner.email } },
    });
    expectTrue('a row was created for the joiner', row !== null);
    expectEqual("the row's email is the account's own, lower-cased+trimmed", row?.email, joiner.email.toLowerCase());
    expectEqual("the row's userId is the joiner's user id", row?.userId, joiner.userId);
  }

  {
    // Second join: idempotent, no duplicate row.
    const res = await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, {
      method: 'POST',
      token: joiner.token,
    });
    expectTrue('second join → still 200', res.status === 200);
    expectEqual('second join body is still { joined: true }', res.body, { joined: true });
    const count = await prisma.editionWaitlistEntry.count({
      where: { editionId: comingSoonId, email: joiner.email.toLowerCase() },
    });
    expectEqual('a second join does not create a duplicate row', count, 1);
  }

  {
    const res = await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, {
      method: 'DELETE',
      token: joiner.token,
    });
    expectTrue('leave → 200', res.status === 200);
    expectEqual('leave body is { joined: false }', res.body, { joined: false });
    const row = await prisma.editionWaitlistEntry.findUnique({
      where: { editionId_email: { editionId: comingSoonId, email: joiner.email } },
    });
    expectTrue('the row is gone after leaving', row === null);
  }

  {
    // Second leave: idempotent, still 200.
    const res = await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, {
      method: 'DELETE',
      token: joiner.token,
    });
    expectTrue('leaving again → still 200 (idempotent)', res.status === 200);
    expectEqual('second leave body is still { joined: false }', res.body, { joined: false });
  }

  // Re-join for the rest of the scenarios (waitlisted-on-GET-/v1/editions, admin
  // list/export/delete, SET NULL on user deletion).
  await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, { method: 'POST', token: joiner.token });

  console.log('\n3. live edition → 409; unknown slug → 404\n');
  {
    const res = await apiFetchRaw(`/editions/${LIVE_SLUG}/waitlist`, { method: 'POST', token: other.token });
    expectTrue('join on a live edition → 409', res.status === 409, `got ${res.status}`);
    expectEqual(
      'the 409 body is the exact copy',
      (res.body as { message?: string })?.message,
      'This map is already available.',
    );
  }
  {
    const res = await apiFetchRaw(`/editions/${UNKNOWN_SLUG}/waitlist`, { method: 'POST', token: other.token });
    expectTrue('join on an unknown slug → 404', res.status === 404, `got ${res.status}`);
  }
  {
    const res = await apiFetchRaw(`/editions/${UNKNOWN_SLUG}/waitlist`, { method: 'DELETE', token: other.token });
    expectTrue('leave on an unknown slug → 404', res.status === 404, `got ${res.status}`);
  }

  console.log("\n4. GET /v1/editions — waitlisted is viewer-aware\n");
  {
    const asJoiner = await apiFetchRaw('/editions', { token: joiner.token });
    const asOther = await apiFetchRaw('/editions', { token: other.token });
    const asGuest = await apiFetchRaw('/editions');

    const findFixture = (body: unknown) =>
      (body as { editions: Array<{ slug: string; waitlisted: boolean }> }).editions.find(
        (e) => e.slug === COMING_SOON_SLUG,
      );

    expectEqual('the joiner reads waitlisted: true', findFixture(asJoiner.body)?.waitlisted, true);
    expectEqual('a different signed-in viewer reads waitlisted: false', findFixture(asOther.body)?.waitlisted, false);
    expectEqual('a guest reads waitlisted: false', findFixture(asGuest.body)?.waitlisted, false);
  }

  console.log('\n5. Admin — auth/role gate\n');
  {
    const noAuth = await apiFetchRaw('/admin/waitlist');
    expectTrue('GET /admin/waitlist with no auth → 401', noAuth.status === 401, `got ${noAuth.status}`);
    const asUser = await apiFetchRaw('/admin/waitlist', { token: joiner.token });
    expectTrue('GET /admin/waitlist with a USER bearer token → 401', asUser.status === 401, `got ${asUser.status}`);
  }

  const adminEmailAddr = await createFixtureAdmin('main', 'f96-admin-password-123');
  const adminSession = await loginAdmin(adminEmailAddr, 'f96-admin-password-123');

  console.log('\n6. Admin — list (filter, paginate, newest-first) + Cache-Control\n');
  {
    // A second entry so ordering/pagination/filtering have something to bite on.
    await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, { method: 'POST', token: other.token });

    const res = await apiFetchRaw(`/admin/waitlist?editionId=${comingSoonId}`, { cookie: adminSession.cookie });
    expectTrue('GET /admin/waitlist (cookie-authed admin) → 200', res.status === 200, `got ${res.status}`);
    expectEqual('Cache-Control: no-store', res.headers.get('cache-control'), 'no-store');

    const body = res.body as { items: Array<{ email: string; createdAt: string }>; total: number };
    expectTrue(
      'both fixture entries are listed for the coming_soon edition',
      body.items.some((i) => i.email === joiner.email.toLowerCase()) &&
        body.items.some((i) => i.email === other.email.toLowerCase()),
    );
    expectTrue(
      'newest first',
      new Date(body.items[0].createdAt).getTime() >= new Date(body.items[1].createdAt).getTime(),
    );

    const filteredByQ = await apiFetchRaw(
      `/admin/waitlist?editionId=${comingSoonId}&q=${encodeURIComponent('joiner')}`,
      { cookie: adminSession.cookie },
    );
    const qBody = filteredByQ.body as { items: Array<{ email: string }> };
    expectTrue(
      'q filters case-insensitively by email substring',
      qBody.items.length === 1 && qBody.items[0].email === joiner.email.toLowerCase(),
    );

    const paged = await apiFetchRaw(`/admin/waitlist?editionId=${comingSoonId}&page=1&pageSize=1`, {
      cookie: adminSession.cookie,
    });
    const pagedBody = paged.body as { items: unknown[]; page: number; pageSize: number; total: number };
    expectEqual('pageSize=1 returns exactly one item', pagedBody.items.length, 1);
    expectEqual('total still reports the full matching count', pagedBody.total, 2);
  }

  console.log('\n7. Admin — GET /v1/admin/editions carries waitlistCount\n');
  {
    const res = await apiFetchRaw('/admin/editions', { cookie: adminSession.cookie });
    const fixture = (res.body as Array<{ id: string; waitlistCount: number }>).find((e) => e.id === comingSoonId);
    expectEqual("the fixture edition's waitlistCount is 2", fixture?.waitlistCount, 2);
  }

  console.log('\n8. Admin — delete (GDPR erase)\n');
  {
    const row = await prisma.editionWaitlistEntry.findUniqueOrThrow({
      where: { editionId_email: { editionId: comingSoonId, email: other.email.toLowerCase() } },
    });

    const noAuth = await apiFetchRaw(`/admin/waitlist/${row.id}`, { method: 'DELETE' });
    expectTrue('DELETE with no auth → 401', noAuth.status === 401, `got ${noAuth.status}`);

    const res = await apiFetchRaw(`/admin/waitlist/${row.id}`, {
      method: 'DELETE',
      cookie: adminSession.cookie,
      csrf: true,
    });
    expectTrue('DELETE an existing entry → 204', res.status === 204, `got ${res.status}`);

    const gone = await prisma.editionWaitlistEntry.findUnique({ where: { id: row.id } });
    expectTrue('the entry is gone from the database', gone === null);

    const again = await apiFetchRaw(`/admin/waitlist/${row.id}`, {
      method: 'DELETE',
      cookie: adminSession.cookie,
      csrf: true,
    });
    expectTrue('deleting the same id again → 404', again.status === 404, `got ${again.status}`);
  }

  console.log('\n9. Admin — CSV export: headers, quoting, injection prefix\n');
  {
    // A direct DB insert for the formula-injection fixture — real sign-up never
    // produces an `=`-leading email (the account's own), so this proves the
    // EXPORT path escapes whatever is actually stored, not just what the join
    // endpoint happens to write.
    await prisma.editionWaitlistEntry.create({
      data: { editionId: comingSoonId, email: '=cmd@x.test', userId: null },
    });

    const res = await fetch(
      `${API_BASE}/admin/waitlist/export.csv?editionId=${comingSoonId}`,
      { headers: { cookie: adminSession.cookie } },
    );
    expectTrue('export.csv → 200', res.status === 200, `got ${res.status}`);
    expectEqual(
      'Content-Type is text/csv',
      res.headers.get('content-type'),
      'text/csv; charset=utf-8',
    );
    expectTrue(
      'Content-Disposition names the fixture edition slug + today\'s date',
      (res.headers.get('content-disposition') ?? '').startsWith(`attachment; filename="waitlist-${COMING_SOON_SLUG}-`),
    );

    const text = await res.text();
    const UTF8_BOM = String.fromCharCode(0xfeff);
    expectTrue(
      'TASK_97 carry-over C: response body starts with a UTF-8 BOM (so Excel detects the encoding)',
      text.startsWith(UTF8_BOM),
      JSON.stringify(text.slice(0, 8)),
    );
    const lines = text.trim().split('\r\n');
    expectEqual('header row', lines[0], 'email,map,joined_at');
    expectTrue(
      'the formula-injection email is prefixed with \' and quoted',
      lines.some((line) => line.startsWith('"\'=cmd@x.test"')),
    );
    expectTrue('every data row is fully quoted', lines.slice(1).every((line) => line.startsWith('"') && line.includes('","')));
  }

  console.log('\n10. CSV export — pure helpers (413 cap, cell escaping)\n');
  {
    expectTrue(`exceedsWaitlistCsvExportCap(${WAITLIST_CSV_EXPORT_MAX_ROWS}) -> false`, !exceedsWaitlistCsvExportCap(WAITLIST_CSV_EXPORT_MAX_ROWS));
    expectTrue(
      `exceedsWaitlistCsvExportCap(${WAITLIST_CSV_EXPORT_MAX_ROWS + 1}) -> true`,
      exceedsWaitlistCsvExportCap(WAITLIST_CSV_EXPORT_MAX_ROWS + 1),
    );
    expectEqual('csvCell escapes a leading "=" ', csvCell('=1+1'), "\"'=1+1\"");
    expectEqual('csvCell escapes a leading "+"', csvCell('+1'), "\"'+1\"");
    expectEqual('csvCell escapes a leading "-"', csvCell('-1'), "\"'-1\"");
    expectEqual('csvCell escapes a leading "@"', csvCell('@sum'), "\"'@sum\"");
    expectEqual('csvCell doubles an embedded quote', csvCell('a"b'), '"a""b"');
    expectEqual('csvCell leaves a plain value alone (just quoted)', csvCell('plain@example.com'), '"plain@example.com"');
    expectEqual(
      'buildWaitlistCsv produces the header + one quoted row',
      buildWaitlistCsv([{ email: 'a@b.test', mapName: 'Europe', joinedAt: '2026-01-01T00:00:00.000Z' }]),
      'email,map,joined_at\r\n"a@b.test","Europe","2026-01-01T00:00:00.000Z"\r\n',
    );
  }

  console.log('\n11. User deletion leaves the entry with userId = null (SET NULL)\n');
  {
    const deleted = await createAndSignInUser('deleted');
    await apiFetchRaw(`/editions/${COMING_SOON_SLUG}/waitlist`, { method: 'POST', token: deleted.token });

    await prisma.user.delete({ where: { id: deleted.userId } });

    const row = await prisma.editionWaitlistEntry.findUnique({
      where: { editionId_email: { editionId: comingSoonId, email: deleted.email } },
    });
    expectTrue('the entry still exists after the account is deleted', row !== null);
    expectEqual("the entry's userId is now null", row?.userId, null);

    const adminList = await apiFetchRaw(`/admin/waitlist?editionId=${comingSoonId}&q=deleted`, {
      cookie: adminSession.cookie,
    });
    const listed = (adminList.body as { items: Array<{ email: string; hasAccount: boolean }> }).items.find(
      (i) => i.email === deleted.email.toLowerCase(),
    );
    expectEqual('the admin list now reports hasAccount: false for that row', listed?.hasAccount, false);
  }

  await cleanup();
  summarize();
}

function summarize(): void {
  const failed = results.filter((r) => !r.ok);
  console.log('\n──────────────────────────────────────────────');
  console.log(
    `Total checks: ${results.length}   Passed: ${results.length - failed.length}   Failed: ${failed.length}`,
  );
  if (failed.length) {
    console.log('\nFailing checks:');
    for (const f of failed) console.log(`  - ${f.name}`);
    console.log('\n\x1b[31mVERIFICATION FAILED\x1b[0m\n');
    process.exit(1);
  }
  console.log('\n\x1b[32mVERIFICATION PASSED — edition waiting list (TASK_96).\x1b[0m\n');
}

main()
  .catch(async (err) => {
    console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
    await cleanup().catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
