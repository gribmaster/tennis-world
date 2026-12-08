/* eslint-disable no-console */
//
// TASK_89 — Web nav-by-viewer-state, Home "Unlock the map" banner, `/courts` list with
// counters, `/map` = all maps verification (NO real API, NO browser automation). Same
// style/tooling as the existing `verify-web-*.ts` scripts.
//
// WHAT IT PROVES, ALWAYS-ON (no API needed, deterministic — safe for CI):
//   1. `navItemsFor` for all three viewers — exact labels/order/hrefs; no Collections
//      for guest/free; no Membership for member; "Log in" only for guest.
//   2. `isActiveRoute` table for every item, including `/courts/some-slug`, `/saved`,
//      `/signup`, `/billing/return`.
//   3. A static scan: every `<AppShell` call site in `apps/web/src` passes a `viewer`
//      prop and none still passes the removed `signedIn` prop. Proven not vacuous
//      against a seeded fixture first.
//   4. `toQueryString` (the old `/map` screen's query, carried verbatim to `/courts`)
//      and `app/map/page.tsx`'s own redirect-or-render branch (source scan: a bare
//      `/map` renders, any query 308-redirects).
//   5. `computeCourtCounters` — open/locked counts from a mixed list, hide rules
//      (locked at 0, both at 0).
//   6. `narrowCourts` preserves input order (so a `sort: 'free_first'` server read
//      stays free-first after client-side filtering) — both unfiltered and filtered.
//   7. `resolveActiveEdition` — valid slug, unknown slug, empty/absent param.
//   8. `groupFor` / `orderEditions` — owned, then live & locked, then coming soon,
//      each by `sortOrder`; a live-but-priceless edition groups as `live_locked` but
//      `resolveEditionRowState` still reports it as NOT purchasable (the "Coming
//      soon" text/no-button branch).
//   9. `cheapestPurchasable` — the Home banner's optional price line.
//  10. A static scan: no source file links to `/map?...` or a literal `/map` href,
//      except the Footer/nav-items.ts item lists and `/map` page's own self-link
//      retry button. Proven not vacuous against a seeded fixture first.
//  11. A static scan: `nav-items.ts` contains no leftover "Atlas" string.
//  12. A static scan: Court Detail's `BackButton` pairing is `fallbackHref="/courts"`
//      + label `Courts` (also covered by `verify-ux-pending-states.ts`; repeated here
//      per this task's own test list).
//
// ── How to run ─────────────────────────────────────────────────────────────────────
//   pnpm --filter @tennis/web verify:web-nav-courts-map
//
// Repos/components are imported by RELATIVE path (tsx doesn't read the Next tsconfig
// `paths`); the handful of `@/` imports those files make resolve via
// `apps/web/tsconfig.json`, which `tsx` DOES read for path aliases used inside the
// imported files themselves (only THIS script's own imports must be relative).

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { CourtSummaryDTO, EditionDTO } from '@tennis/contracts';
import { navItemsFor, navViewerFrom, isActiveRoute, type Viewer } from '../src/components/layout/nav-items';
import { computeCourtCounters } from '../src/features/map/court-counters';
import { resolveActiveEdition } from '../src/features/map/edition-filter';
import { toQueryString, groupFor, orderEditions } from '../src/features/map/editions-page';
import { resolveEditionRowState } from '../src/features/billing/EditionPurchaseList';
import { cheapestPurchasable } from '../src/features/home/HomeUnlockBanner';
import { narrowCourts, EMPTY_COURT_FILTER_STATE } from '../src/components/filters/court-filter-state';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(HERE, '..');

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

function readSrc(rel: string): string {
  const p = join(WEB_ROOT, 'src', rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
}

/** Strip line/block comments so "absence" checks assert against actual CODE. */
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
  console.log('TASK_89 — Web nav-by-viewer-state / Courts+Map verification\n');

  console.log('1. navItemsFor — exact labels/order/hrefs per viewer');
  navItemsChecks();

  console.log('\n2. isActiveRoute truth table');
  isActiveRouteChecks();

  console.log('\n3. Static scan: every <AppShell> call site passes `viewer`, none `signedIn`');
  appShellCallSiteChecks();

  console.log('\n4. toQueryString + /map redirect-or-render branch');
  redirectChecks();

  console.log('\n5. computeCourtCounters — open/locked + hide rules');
  countersChecks();

  console.log("\n6. narrowCourts preserves input order (free_first survives client filtering)");
  orderPreservationChecks();

  console.log('\n7. resolveActiveEdition — valid / unknown / empty');
  activeEditionChecks();

  console.log('\n8. groupFor / orderEditions — owned, live & locked, coming soon');
  editionsPageOrderingChecks();

  console.log('\n9. cheapestPurchasable — the Home banner price line');
  cheapestPurchasableChecks();

  console.log('\n10. Static scan: no stray /map link outside the Footer/nav/self-link');
  strayMapLinkChecks();

  console.log('\n11. Static scan: no leftover "Atlas" nav label');
  noAtlasChecks();

  console.log('\n12. Static scan: Court Detail BackButton pairing is fallbackHref="/courts" + label Courts');
  courtDetailBackButtonChecks();

  summarize();
}

// ── 1. navItemsFor ──────────────────────────────────────────────────────────────────

function navItemsChecks(): void {
  const guest = navItemsFor('guest');
  expectTrue(
    'guest: Courts, Map, Membership, Log in (exact order)',
    guest.map((i) => i.label).join(',') === 'Courts,Map,Membership,Log in',
    JSON.stringify(guest),
  );
  expectTrue('guest: Courts → /courts', guest[0]?.href === '/courts');
  expectTrue('guest: Map → /map', guest[1]?.href === '/map');
  expectTrue('guest: Membership → /membership', guest[2]?.href === '/membership');
  expectTrue('guest: "Log in" → /signin', guest[3]?.href === '/signin');
  expectTrue('guest: no Collections item', !guest.some((i) => i.label === 'Collections'));
  expectTrue('guest: no Profile item', !guest.some((i) => i.label === 'Profile'));

  const free = navItemsFor('free');
  expectTrue(
    'free: Courts, Map, Membership, Profile (exact order)',
    free.map((i) => i.label).join(',') === 'Courts,Map,Membership,Profile',
    JSON.stringify(free),
  );
  expectTrue('free: Profile → /profile', free[3]?.href === '/profile');
  expectTrue('free: no Collections item', !free.some((i) => i.label === 'Collections'));
  expectTrue('free: no "Log in" item', !free.some((i) => i.label === 'Log in'));

  const member = navItemsFor('member');
  expectTrue(
    'member: Courts, Map, Collections, Profile (exact order)',
    member.map((i) => i.label).join(',') === 'Courts,Map,Collections,Profile',
    JSON.stringify(member),
  );
  expectTrue('member: Collections → /collections', member[2]?.href === '/collections');
  expectTrue('member: no Membership item', !member.some((i) => i.label === 'Membership'));
  expectTrue('member: no "Log in" item', !member.some((i) => i.label === 'Log in'));

  // Every item set is exactly 4 items — no fifth/legacy item survived.
  for (const [label, items] of [['guest', guest], ['free', free], ['member', member]] as const) {
    expectTrue(`${label}: exactly 4 nav items`, items.length === 4, JSON.stringify(items));
  }

  // navViewerFrom
  expectTrue('navViewerFrom: signed out → guest', navViewerFrom({ signedIn: false, isMember: true }) === 'guest');
  expectTrue('navViewerFrom: signed in, not a member → free', navViewerFrom({ signedIn: true, isMember: false }) === 'free');
  expectTrue('navViewerFrom: signed in, member → member', navViewerFrom({ signedIn: true, isMember: true }) === 'member');
}

// ── 2. isActiveRoute ─────────────────────────────────────────────────────────────────

function isActiveRouteChecks(): void {
  const cases: Array<[string, string, boolean]> = [
    ['/courts', '/courts', true],
    ['/courts', '/courts/some-slug', true],
    ['/courts', '/map', false],
    ['/map', '/map', true],
    ['/map', '/courts', false],
    ['/membership', '/membership', true],
    ['/membership', '/billing/return', true],
    ['/membership', '/profile', false],
    ['/collections', '/collections', true],
    ['/collections', '/saved/collections/my-trip', true],
    ['/profile', '/profile', true],
    ['/profile', '/saved', true],
    ['/profile', '/signin', false],
    ['/signin', '/signin', true],
    ['/signin', '/signup', true],
    ['/signin', '/verify', true],
    ['/signin', '/profile', false],
  ];
  for (const [href, pathname, expected] of cases) {
    expectTrue(
      `isActiveRoute(${href}, ${pathname}) === ${expected}`,
      isActiveRoute(href, pathname) === expected,
    );
  }
}

// ── 3. <AppShell> call-site static scan ──────────────────────────────────────────────

/** Every `<AppShell ...>` opening tag's attribute text, across `dir`. */
function findAppShellCallSites(dir: string): Array<{ file: string; attrs: string }> {
  const sites: Array<{ file: string; attrs: string }> = [];
  for (const file of listTsFiles(dir)) {
    if (file.endsWith(join('components', 'layout', 'AppShell.tsx'))) continue; // the definition
    const code = stripComments(readFileSync(file, 'utf8'));
    const regex = /<AppShell\b([^>]*)>/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(code))) {
      sites.push({ file, attrs: m[1] ?? '' });
    }
  }
  return sites;
}

function appShellCallSiteChecks(): void {
  // Prove the scanner is not vacuous: a seeded fixture WITH the removed `signedIn`
  // prop must be flagged.
  const fixtureDir = mkdtempSync(join(tmpdir(), 'tennis-appshell-fixture-'));
  try {
    writeFileSync(join(fixtureDir, 'bad.tsx'), '<AppShell signedIn={true}>\n  <X />\n</AppShell>\n');
    const seeded = findAppShellCallSites(fixtureDir);
    expectTrue(
      'scanner finds a seeded <AppShell signedIn> call site',
      seeded.length === 1 && /signedIn=/.test(seeded[0]?.attrs ?? ''),
      JSON.stringify(seeded),
    );
    expectTrue(
      "that seeded site is correctly flagged as NOT passing `viewer`",
      !/viewer=/.test(seeded[0]?.attrs ?? ''),
    );

    writeFileSync(join(fixtureDir, 'bad.tsx'), '<AppShell viewer={viewer}>\n  <X />\n</AppShell>\n');
    const fixed = findAppShellCallSites(fixtureDir);
    expectTrue(
      'scanner reports the fixture clean once `viewer` replaces `signedIn`',
      fixed.length === 1 && /viewer=/.test(fixed[0]?.attrs ?? '') && !/signedIn=/.test(fixed[0]?.attrs ?? ''),
      JSON.stringify(fixed),
    );
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }

  // The real check: every call site in apps/web/src.
  const sites = findAppShellCallSites(join(WEB_ROOT, 'src'));
  expectTrue('at least one real <AppShell> call site was found (sanity)', sites.length > 0);
  const noViewer = sites.filter((s) => !/viewer=/.test(s.attrs));
  const stillSignedIn = sites.filter((s) => /signedIn=/.test(s.attrs));
  expectTrue(
    'every real <AppShell> call site passes a `viewer` prop',
    noViewer.length === 0,
    noViewer.map((s) => `${s.file.replace(WEB_ROOT, '.')}: <AppShell${s.attrs}>`).join('\n'),
  );
  expectTrue(
    'no real <AppShell> call site still passes the removed `signedIn` prop',
    stillSignedIn.length === 0,
    stillSignedIn.map((s) => `${s.file.replace(WEB_ROOT, '.')}: <AppShell${s.attrs}>`).join('\n'),
  );
}

// ── 4. toQueryString + /map's redirect-or-render branch ──────────────────────────────

function redirectChecks(): void {
  expectTrue(
    "toQueryString({ q: 'x', surface: 'clay' }) === 'q=x&surface=clay'",
    toQueryString({ q: 'x', surface: 'clay' }) === 'q=x&surface=clay',
    toQueryString({ q: 'x', surface: 'clay' }),
  );
  expectTrue('toQueryString({}) === "" (no params → no redirect)', toQueryString({}) === '');
  expectTrue(
    'toQueryString drops undefined values but keeps array values (repeated keys)',
    toQueryString({ tags: ['clay-court', 'floodlit'], ignored: undefined }) === 'tags=clay-court&tags=floodlit',
  );

  const mapPage = readSrc('app/map/page.tsx');
  expectTrue(
    '/map redirects to /courts (with the same query) via permanentRedirect — a 308, not a 307',
    /permanentRedirect\(`\/courts\?\$\{qs\}`\)/.test(mapPage) &&
      /import \{ permanentRedirect \} from 'next\/navigation';/.test(mapPage),
  );
  expectTrue(
    'the redirect is gated on a non-empty query string — a bare /map falls through to render',
    /if \(qs\) \{\s*\n\s*permanentRedirect/.test(mapPage),
  );
}

// ── 5. computeCourtCounters ──────────────────────────────────────────────────────────

function countersChecks(): void {
  const mixed = [
    court({ id: 'a', viewerHasAccess: true }),
    court({ id: 'b', viewerHasAccess: true }),
    court({ id: 'c', viewerHasAccess: false }),
  ];
  expectTrue(
    'mixed list → { open: 2, locked: 1 }',
    JSON.stringify(computeCourtCounters(mixed)) === JSON.stringify({ open: 2, locked: 1 }),
  );
  expectTrue(
    'all open → locked: 0 (the UI hides the "· N locked" half)',
    computeCourtCounters([court({ viewerHasAccess: true })]).locked === 0,
  );
  expectTrue(
    'empty list → { open: 0, locked: 0 } (the UI hides the whole line)',
    JSON.stringify(computeCourtCounters([])) === JSON.stringify({ open: 0, locked: 0 }),
  );

  const explorerSrc = readSrc('features/map/MapExplorer.tsx');
  expectTrue(
    'MapExplorer hides the "locked" half of the counters line at 0',
    /\{open\} open\{locked > 0 \? ` · \$\{locked\} locked` : ''\}/.test(explorerSrc),
  );
  expectTrue(
    'MapExplorer hides the whole counters line when nothing is visible',
    /if \(open \+ locked === 0\) return null;/.test(explorerSrc),
  );
}

// ── 6. narrowCourts order preservation ───────────────────────────────────────────────

function orderPreservationChecks(): void {
  // A `sort: 'free_first'` server read: unlocked courts first, then locked. Distinct
  // `name`s (rather than ids) so the free-text filter below can actually narrow them.
  const freeFirst = [
    court({ id: 'free-1', name: 'Free Court One', isLocked: false }),
    court({ id: 'free-2', name: 'Free Court Two', isLocked: false }),
    court({ id: 'locked-1', name: 'Locked Court One', isLocked: true }),
    court({ id: 'locked-2', name: 'Locked Court Two', isLocked: true }),
  ];
  const unfiltered = narrowCourts(freeFirst, EMPTY_COURT_FILTER_STATE);
  expectTrue(
    'narrowCourts(EMPTY filter) preserves the exact free_first input order',
    unfiltered.map((c) => c.id).join(',') === 'free-1,free-2,locked-1,locked-2',
    unfiltered.map((c) => c.id).join(','),
  );

  const withQuery = narrowCourts(freeFirst, { ...EMPTY_COURT_FILTER_STATE, q: 'locked' });
  expectTrue(
    'a real free-text filter still preserves relative order within the narrowed subset',
    withQuery.map((c) => c.id).join(',') === 'locked-1,locked-2',
    withQuery.map((c) => c.id).join(','),
  );
}

// ── 7. resolveActiveEdition ───────────────────────────────────────────────────────────

function activeEditionChecks(): void {
  const editions = [edition({ slug: 'europe', name: 'Europe' }), edition({ slug: 'asia', name: 'Asia', status: 'coming_soon' })];
  expectTrue(
    'a known slug resolves to { slug, name }',
    JSON.stringify(resolveActiveEdition('europe', editions)) === JSON.stringify({ slug: 'europe', name: 'Europe' }),
  );
  expectTrue('an unknown slug resolves to null (never an error)', resolveActiveEdition('not-a-real-edition', editions) === null);
  expectTrue('an empty string resolves to null', resolveActiveEdition('', editions) === null);
  expectTrue('undefined resolves to null', resolveActiveEdition(undefined, editions) === null);
}

// ── 8. groupFor / orderEditions ───────────────────────────────────────────────────────

function editionsPageOrderingChecks(): void {
  const owned = edition({ slug: 'owned', owned: true, status: 'live', sortOrder: 99 });
  const liveLocked = edition({ slug: 'live-locked', owned: false, status: 'live', sortOrder: 1 });
  const comingSoon = edition({ slug: 'coming-soon', owned: false, status: 'coming_soon', sortOrder: 0 });
  const livePriceless = edition({
    slug: 'live-priceless',
    owned: false,
    status: 'live',
    purchasable: false,
    price: null,
    sortOrder: 2,
  });

  expectTrue('groupFor: owned (regardless of status) → owned', groupFor(owned) === 'owned');
  expectTrue('groupFor: live, not owned → live_locked', groupFor(liveLocked) === 'live_locked');
  expectTrue('groupFor: coming_soon, not owned → coming_soon', groupFor(comingSoon) === 'coming_soon');
  expectTrue('groupFor: live but priceless, not owned → STILL live_locked (shows "Coming soon" text, no button)', groupFor(livePriceless) === 'live_locked');
  expectTrue(
    "resolveEditionRowState on that live-priceless edition is NOT 'purchasable' (the card's no-button branch)",
    resolveEditionRowState(livePriceless) !== 'purchasable',
  );

  // Shuffle the input — the ordering must not depend on input order.
  const ordered = orderEditions([comingSoon, owned, livePriceless, liveLocked]);
  expectTrue(
    'orderEditions: owned, then live & locked (by sortOrder), then coming soon',
    ordered.map((e) => e.slug).join(',') === 'owned,live-locked,live-priceless,coming-soon',
    ordered.map((e) => e.slug).join(','),
  );
}

// ── 9. cheapestPurchasable ────────────────────────────────────────────────────────────

function cheapestPurchasableChecks(): void {
  expectTrue('null response → null (never throws)', cheapestPurchasable(null) === null);
  expectTrue(
    'no purchasable edition → null',
    cheapestPurchasable({ editions: [edition({ status: 'coming_soon', purchasable: false, price: null })], bundle: null }) === null,
  );
  const cheap = edition({ slug: 'cheap', price: { amountCents: 2900, currency: 'EUR', label: '€29' } });
  const pricey = edition({ slug: 'pricey', price: { amountCents: 9900, currency: 'EUR', label: '€99' } });
  expectTrue(
    'the CHEAPEST purchasable edition wins, regardless of array order',
    cheapestPurchasable({ editions: [pricey, cheap], bundle: null })?.slug === 'cheap',
  );
}

// ── 10. Stray /map link static scan ──────────────────────────────────────────────────

const ALLOWED_MAP_HREF_FILES = [
  join('components', 'layout', 'Footer.tsx'),
  join('components', 'layout', 'nav-items.ts'),
  // The editions page's own "Try again" retry button — a legitimate self-link.
  join('app', 'map', 'page.tsx'),
  // TASK_90 — Profile's "My maps" modal footer link ("See all maps"), a deliberate
  // escape hatch into the full editions picker.
  join('features', 'profile', 'ProfileMapsModal.tsx'),
];

function scanForStrayMapLinks(dir: string): Array<{ file: string; match: string }> {
  const findings: Array<{ file: string; match: string }> = [];
  const hrefAttr = /href=["']\/map(?=["'?])/g;
  const hrefProp = /href:\s*['"]\/map['"]/g;
  for (const file of listTsFiles(dir)) {
    const rel = file.replace(join(dir), '').replace(/^[\\/]/, '');
    if (ALLOWED_MAP_HREF_FILES.some((allowed) => rel.endsWith(allowed))) continue;
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const pattern of [hrefAttr, hrefProp]) {
      let m: RegExpExecArray | null;
      pattern.lastIndex = 0;
      while ((m = pattern.exec(code))) findings.push({ file, match: m[0] });
    }
  }
  return findings;
}

function strayMapLinkChecks(): void {
  // Prove the scanner is not vacuous first.
  const fixtureDir = mkdtempSync(join(tmpdir(), 'tennis-maplink-fixture-'));
  try {
    writeFileSync(join(fixtureDir, 'bad.tsx'), '<PendingLink href="/map">Go</PendingLink>\n');
    const seeded = scanForStrayMapLinks(fixtureDir);
    expectTrue('scanner flags a seeded href="/map"', seeded.length === 1, JSON.stringify(seeded));

    writeFileSync(join(fixtureDir, 'bad.tsx'), '<PendingLink href="/courts">Go</PendingLink>\n');
    const fixed = scanForStrayMapLinks(fixtureDir);
    expectTrue('scanner reports the fixture clean once the href is fixed', fixed.length === 0);
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }

  const realFindings = scanForStrayMapLinks(join(WEB_ROOT, 'src'));
  expectTrue(
    'apps/web/src has no stray /map link outside the Footer, the nav item list, and the /map page\'s own self-link',
    realFindings.length === 0,
    realFindings.map((f) => `${f.file.replace(WEB_ROOT, '.')}: ${f.match}`).join('\n'),
  );
}

// ── 11. No leftover "Atlas" nav label ─────────────────────────────────────────────────

function noAtlasChecks(): void {
  // Comment-only mentions (documenting the removal) are fine — same convention
  // `verify-web-editions.ts`'s guard scanner uses for its own forbidden identifiers.
  const navItemsCode = stripComments(readSrc('components/layout/nav-items.ts'));
  expectTrue('nav-items.ts has no "Atlas" string in actual code (comments aside)', !/Atlas/.test(navItemsCode));
  for (const viewer of ['guest', 'free', 'member'] as const) {
    expectTrue(`navItemsFor('${viewer}') contains no "Atlas" label`, !navItemsFor(viewer).some((i) => i.label === 'Atlas'));
  }
}

// ── 12. Court Detail BackButton pairing ──────────────────────────────────────────────

function courtDetailBackButtonChecks(): void {
  const courtDetailPage = readSrc('app/courts/[slug]/page.tsx');
  expectTrue(
    'Court detail page has >= 2 fallbackHref="/courts" BackButton instances (mobile pill + desktop link)',
    (courtDetailPage.match(/fallbackHref="\/courts"/g) ?? []).length >= 2,
  );
  expectTrue(
    'every /courts BackButton on that page carries label "Courts" or "Back to Courts"',
    /fallbackHref="\/courts"\s*\n\s*label="Courts"/.test(courtDetailPage) &&
      /fallbackHref="\/courts"\s*\n\s*label="Back to Courts"/.test(courtDetailPage),
  );
  expectTrue('no leftover fallbackHref="/map" anywhere on the court detail page', !/fallbackHref="\/map"/.test(courtDetailPage));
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
    '\n\x1b[32mVERIFICATION PASSED — nav-by-viewer-state, /courts counters, and /map editions page wired as specified.\x1b[0m\n',
  );
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exitCode = 1;
});
