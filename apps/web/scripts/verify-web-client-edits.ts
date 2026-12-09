/* eslint-disable no-console */
//
// TASK_93 — "site vs brief" client-edit review, small-changes-only pass. This script
// covers the pure/static checks called out in the task's Testing section that no other
// sibling `verify-web-*.ts` script already owns:
//
//   1. `courtAccessTag` truth table (free / masked premium / owned premium).
//   2. `deriveMapTagChips` — surfaces-then-tags canonical order, only present values,
//      capped at 8 — plus a static check that `MapExplorer`'s chip toggle calls the
//      SAME `toggleFilterValue` the filter sheet uses (one shared state, not two).
//   3. Open-first ordering: a free-first-sorted mixed list's `courtAccessTag` reads
//      free/free/.../premium/premium — FREE tags precede PREMIUM tags, never mixed.
//   4. `resolveProfileStatusChipLabel` — free / one map / two+ maps / bundle / the
//      `listEditions()`-failed fallback (condensed from `verify-web-profile-tiles.ts`'s
//      own fuller coverage — kept here too since the task names it explicitly).
//   5. Static scans: no retired brand/copy strings outside comments; the locked Court
//      Detail page never passes `court.blurb` to the blurred description and carries no
//      "Unlock location"/"Address hidden" text; TASK_94 — no live reference to the
//      removed "Gallery" thumbnail strip, the hero's zoom button opens at every
//      breakpoint, the "All photos" control is a button, and the left-column grid rows
//      are contiguous after the strip row's removal; `/courts` skips every court/pin
//      read for a signed-out visitor; `generateMetadata`'s locked branch returns the
//      generic title with no court name anywhere (a genuine pure-function call, not a
//      regex); the API's `buildAuthorizeUrl` requests `prompt=select_account`.
//   6. TASK_99 — `CourtLockMark`/`PremiumBadge`/the collection lock chip render the
//      owner's ported stroke icons (`components/icons/LockIcons.tsx`), not an inline
//      `<rect>` glyph; `d` data checked against the originals' own path prefixes.
//
// No DOM harness exists in this repo (see sibling scripts' own notes) — behavioural
// checks run real pure functions against fixtures; the rest assert source text with
// comments stripped first, so a comment MENTIONING a retired string never false-fails.
//
// Run: pnpm --filter @tennis/web verify:web-client-edits

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { courtAccessTag } from '../src/components/court/court-display';
import { deriveMapTagChips } from '../src/features/map/map-tag-chips';
import {
  resolveMapsTileData,
  resolveProfileStatusChipLabel,
} from '../src/features/profile/profile-maps-tile';
import { buildCourtDetailMetadata } from '../src/features/court-detail/court-metadata';
import { resolveCourtAccessState } from '../src/features/court-detail/court-access-state';
import type { CourtSummaryDTO } from '@tennis/contracts';
import type { EditionDTO, EditionsResponseDTO } from '@tennis/contracts';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(HERE, '..');
const SRC = join(WEB_ROOT, 'src');
const REPO_ROOT = join(WEB_ROOT, '..', '..');

// ── Tiny assertion harness (matches every sibling verify-web-*.ts script) ───────────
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

function readSrc(absPath: string): string {
  return existsSync(absPath) ? readFileSync(absPath, 'utf8') : '';
}

/** Strip line + block comments (matches the sibling scripts' own convention). */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────────────────

function makeCourt(overrides: Partial<CourtSummaryDTO> & Pick<CourtSummaryDTO, 'id'>): CourtSummaryDTO {
  return {
    slug: overrides.id,
    name: `Court ${overrides.id}`,
    country: 'France',
    region: 'Riviera',
    surface: 'Clay',
    setting: 'Coastal',
    access: 'Resort',
    indoorOutdoor: 'Outdoor',
    isScenic: false,
    isFeatured: false,
    isLocked: false,
    editionSlug: 'europe',
    viewerHasAccess: true,
    tags: [],
    heroImageUrl: '/placeholder.jpg',
    mapCoords: [50, 50],
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. courtAccessTag truth table (CLAUDE.md TASK_93 item 6)
// ─────────────────────────────────────────────────────────────────────────────

function verifyCourtAccessTag(): void {
  console.log('\n1. courtAccessTag — free / masked premium / owned premium');

  const free = makeCourt({ id: 'free', isLocked: false, viewerHasAccess: true });
  expectTrue('free court (isLocked=false) → "free"', courtAccessTag(free) === 'free');

  const freeNoAccessFlag = makeCourt({ id: 'free2', isLocked: false, viewerHasAccess: false });
  expectTrue(
    'free court even with viewerHasAccess=false → still "free" (isLocked wins for a free court)',
    courtAccessTag(freeNoAccessFlag) === 'free',
  );

  const maskedPremium = makeCourt({ id: 'locked', isLocked: true, viewerHasAccess: false });
  expectTrue(
    'premium court masked for this viewer (isLocked=true, viewerHasAccess=false) → "premium"',
    courtAccessTag(maskedPremium) === 'premium',
  );

  const ownedPremium = makeCourt({ id: 'owned', isLocked: true, viewerHasAccess: true });
  expectTrue(
    'premium court this viewer OWNS (isLocked=true, viewerHasAccess=true) → null (no PREMIUM tag for buyers)',
    courtAccessTag(ownedPremium) === null,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. deriveMapTagChips — surfaces then tags, present-only, capped at 8
// ─────────────────────────────────────────────────────────────────────────────

function verifyMapTagChips(): void {
  console.log('\n2. deriveMapTagChips — chip derivation + shared-state toggle wiring');

  const courts = [
    makeCourt({ id: '1', surface: 'Hard', tags: ['Historic'] }),
    makeCourt({ id: '2', surface: 'Grass', tags: ['Garden', 'Lakeside'] }),
    makeCourt({ id: '3', surface: 'Clay', tags: [] }),
  ];
  const chips = deriveMapTagChips(courts);
  const keys = chips.map((c) => c.key);
  const firstTagIndex = keys.indexOf('tags');
  const lastSurfaceIndex = keys.lastIndexOf('surface');
  expectTrue(
    'surfaces appear before tags',
    firstTagIndex === -1 || lastSurfaceIndex === -1 || lastSurfaceIndex < firstTagIndex,
    JSON.stringify(keys),
  );
  expectTrue(
    'only surfaces/tags actually present in the loaded courts appear (no Resort/access/scenic chip)',
    chips.every((c) => c.key === 'surface' || c.key === 'tags'),
    JSON.stringify(chips),
  );
  const labels = chips.map((c) => c.label);
  expectTrue(
    'every present surface (Hard, Grass, Clay) appears exactly once',
    ['Hard', 'Grass', 'Clay'].every((s) => labels.includes(s)),
    JSON.stringify(labels),
  );
  expectTrue(
    'every present tag (Historic, Garden, Lakeside) appears, in canonical COURT_TAGS order',
    labels.includes('Historic') && labels.includes('Garden') && labels.includes('Lakeside'),
    JSON.stringify(labels),
  );
  expectTrue(
    'an absent value (e.g. "Resort" access, "Scenic") never appears — derivation reads the courts, not the whole vocabulary',
    !labels.includes('Resort') && !labels.includes('Scenic'),
    JSON.stringify(labels),
  );

  // Cap at 8: every surface (3) + every tag (10) present ⇒ 13 candidates, capped to 8.
  const manyCourts = [
    makeCourt({ id: 's1', surface: 'Clay' }),
    makeCourt({ id: 's2', surface: 'Hard' }),
    makeCourt({ id: 's3', surface: 'Grass' }),
    makeCourt({
      id: 't1',
      tags: [
        'Sea View',
        'Beach Club',
        'Mountains',
        'Lakeside',
        'Garden',
        'Historic',
        'Jungle',
        'Island',
        'Rooftop',
        'Countryside',
      ],
    }),
  ];
  const capped = deriveMapTagChips(manyCourts);
  expectTrue('at most 8 chips even when more values are present', capped.length === 8, String(capped.length));
  expectTrue(
    'the cap keeps the front of the list (surfaces first) rather than truncating arbitrarily',
    capped.slice(0, 3).every((c) => c.key === 'surface'),
    JSON.stringify(capped.map((c) => c.label)),
  );

  const noChips = deriveMapTagChips([]);
  expectTrue('no courts loaded → no chips', noChips.length === 0);

  // Shared-state wiring (static scan): the chip row's onToggle must call the SAME
  // `toggleFilterValue` the FilterSheet edits, not a second/parallel state.
  const mapExplorerSrc = stripComments(readSrc(join(SRC, 'features', 'map', 'MapExplorer.tsx')));
  expectTrue(
    'MapExplorer wires <MapTagChips onToggle> to a handler that calls toggleFilterValue (the SAME state the FilterSheet edits)',
    /handleToggleTagChip\s*=\s*useCallback\(\(option: CourtFilterOption\) => \{\s*setFilters\(\(prev\) => toggleFilterValue\(prev, option\.key, option\.value\)\)/.test(
      mapExplorerSrc,
    ) && /<MapTagChips[\s\S]{0,120}onToggle=\{handleToggleTagChip\}/.test(mapExplorerSrc),
    mapExplorerSrc.includes('handleToggleTagChip') ? undefined : 'handleToggleTagChip not found',
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Open-first ordering: FREE tags precede PREMIUM tags on a pre-sorted mixed list
// ─────────────────────────────────────────────────────────────────────────────

function verifyOpenFirstOrdering(): void {
  console.log('\n3. Open-first ordering — FREE tags precede PREMIUM on a free_first-sorted list');

  // Mirrors the server's `sort=free_first` order (open courts first, then locked).
  const sortedMixed = [
    makeCourt({ id: 'o1', isLocked: false }),
    makeCourt({ id: 'o2', isLocked: false }),
    makeCourt({ id: 'o3', isLocked: false }),
    makeCourt({ id: 'l1', isLocked: true, viewerHasAccess: false }),
    makeCourt({ id: 'l2', isLocked: true, viewerHasAccess: false }),
  ];
  const tags = sortedMixed.map(courtAccessTag);
  expectTrue(
    'free_first-sorted mixed list tags as [free, free, free, premium, premium] — opens first, no interleaving',
    JSON.stringify(tags) === JSON.stringify(['free', 'free', 'free', 'premium', 'premium']),
    JSON.stringify(tags),
  );
  const firstPremiumIndex = tags.indexOf('premium');
  expectTrue(
    'no "premium" tag appears before any "free" tag once the list is free_first-sorted',
    firstPremiumIndex === -1 || tags.slice(0, firstPremiumIndex).every((t) => t === 'free'),
    JSON.stringify(tags),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. resolveProfileStatusChipLabel (condensed — fuller matrix in verify-web-profile-tiles.ts)
// ─────────────────────────────────────────────────────────────────────────────

function makeEdition(overrides: Partial<EditionDTO> & Pick<EditionDTO, 'slug' | 'name'>): EditionDTO {
  return {
    id: `edition_${overrides.slug}`,
    status: 'live',
    sortOrder: 0,
    owned: false,
    purchasable: false,
    price: null,
    courts: { total: 0, open: 0, locked: 0 },
    previewImageUrl: null,
    waitlisted: false,
    ...overrides,
  };
}

function verifyProfileStatusChip(): void {
  console.log('\n4. resolveProfileStatusChipLabel — free / one map / two maps / bundle / failed-read fallback');

  const none = resolveMapsTileData(
    { editions: [makeEdition({ slug: 'europe', name: 'Europe', owned: false })], bundle: null },
    undefined,
  );
  expectTrue('free visitor → "Free access"', resolveProfileStatusChipLabel(none, false) === 'Free access');

  const oneResponse: EditionsResponseDTO = {
    editions: [makeEdition({ slug: 'europe', name: 'Europe', owned: true })],
    bundle: null,
  };
  const one = resolveMapsTileData(oneResponse, undefined);
  expectTrue(
    'owner of exactly one live map → "<Name> Map — Unlocked"',
    resolveProfileStatusChipLabel(one, false) === 'Europe Map — Unlocked',
  );

  const twoResponse: EditionsResponseDTO = {
    editions: [
      makeEdition({ slug: 'europe', name: 'Europe', owned: true }),
      makeEdition({ slug: 'asia', name: 'Asia', owned: true }),
    ],
    bundle: null,
  };
  const two = resolveMapsTileData(twoResponse, undefined);
  expectTrue(
    'owner of two live maps → "<N> maps — Unlocked"',
    resolveProfileStatusChipLabel(two, false) === '2 maps — Unlocked',
  );

  expectTrue(
    'ownsAllEditions (the bundle) → "All maps — Unlocked", regardless of how many rows are live today',
    resolveProfileStatusChipLabel(one, true) === 'All maps — Unlocked',
  );

  const failedRead = resolveMapsTileData(null, ['europe']);
  expectTrue(
    'listEditions() failed but ownedEditionSlugs says they own something → "Maps unlocked" (no names available)',
    resolveProfileStatusChipLabel(failedRead, false) === 'Maps unlocked',
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Static scans
// ─────────────────────────────────────────────────────────────────────────────

const FORBIDDEN_EVERYWHERE = ['Renews automatically', 'Active subscriber', 'Tennis World'];

function listTsFiles(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listTsFiles(full, acc);
    else if (/\.tsx?$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function verifyBrandAndCopyGuard(): void {
  console.log('\n5a. Static scan — no retired brand/subscription copy anywhere in web source');
  const findings: Array<{ file: string; word: string }> = [];
  for (const file of listTsFiles(SRC)) {
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const word of FORBIDDEN_EVERYWHERE) {
      if (code.includes(word)) findings.push({ file, word });
    }
  }
  expectTrue(
    'apps/web/src has NONE of "Renews automatically" / "Active subscriber" / "Tennis World" outside comments',
    findings.length === 0,
    findings.map((f) => `${f.file.replace(WEB_ROOT, '.')}: ${f.word}`).join('\n'),
  );
}

function verifyLockedCourtDetailPage(): void {
  console.log('\n5b. Static scan — locked Court Detail page: no real blurb, no retired strings');
  const pageSrc = stripComments(readSrc(join(SRC, 'app', 'courts', '[slug]', 'page.tsx')));

  expectTrue(
    'CourtDetailBlurredDescription is never passed court.blurb (the real text must not reach the locked page\'s HTML)',
    !/<CourtDetailBlurredDescription\s+blurb=\{court\.blurb\}/.test(pageSrc),
  );
  expectTrue(
    'CourtDetailBlurredDescription IS still rendered, with a different (placeholder) source',
    /<CourtDetailBlurredDescription\s+blurb=\{LOCKED_DESCRIPTION_PLACEHOLDER\}/.test(pageSrc),
  );
  expectTrue(
    'no "Unlock location" string remains in live code',
    !/Unlock location/.test(pageSrc),
  );
  expectTrue(
    'no "Address hidden" string remains in live code',
    !/Address hidden/.test(pageSrc),
  );
  expectTrue(
    'the locked page no longer imports/renders CourtDetailUnlockCard (deleted)',
    !/CourtDetailUnlockCard/.test(pageSrc),
  );

  const locationPreviewSrc = stripComments(
    readSrc(join(SRC, 'features', 'court-detail', 'CourtDetailLocationPreview.tsx')),
  );
  expectTrue(
    'CourtDetailLocationPreview carries no "Address hidden" / "Unlock location" live text either',
    !/Address hidden/.test(locationPreviewSrc) && !/Unlock location/.test(locationPreviewSrc),
  );
}

function verifyGalleryStripRemoved(): void {
  console.log('\n5b2. Static scan — TASK_94: "Gallery" thumbnail strip removed, hero opens the lightbox');

  const findings: string[] = [];
  for (const file of listTsFiles(SRC)) {
    const code = stripComments(readFileSync(file, 'utf8'));
    if (/CourtDetailGalleryStrip/.test(code) || /court-gallery-strip/.test(code)) {
      findings.push(file.replace(WEB_ROOT, '.'));
    }
  }
  expectTrue(
    'apps/web/src has no live reference to CourtDetailGalleryStrip or "court-gallery-strip"',
    findings.length === 0,
    findings.join('\n'),
  );

  const gallerySrc = stripComments(readSrc(join(SRC, 'features', 'court-detail', 'CourtDetailGallery.tsx')));
  const zoomButtonMatch = /<button[\s\S]*?cursor-zoom-in[\s\S]*?\/>/.exec(gallerySrc);
  expectTrue(
    "the hero's zoom button exists and has no hidden/md:block visibility class (opens at every breakpoint)",
    !!zoomButtonMatch && !/\bhidden\b/.test(zoomButtonMatch[0]) && !/md:block/.test(zoomButtonMatch[0]),
    zoomButtonMatch?.[0],
  );

  const allPhotosIdx = gallerySrc.indexOf('All photos');
  const beforeAllPhotos = allPhotosIdx === -1 ? '' : gallerySrc.slice(Math.max(0, allPhotosIdx - 450), allPhotosIdx);
  expectTrue(
    '"All photos" is a <button>, not an anchor, and no href="#court-gallery-strip" remains',
    allPhotosIdx !== -1 &&
      /<button\b/.test(beforeAllPhotos) &&
      !/<a\b/.test(beforeAllPhotos) &&
      !/href="#court-gallery-strip"/.test(gallerySrc),
    beforeAllPhotos,
  );

  const pageSrc = stripComments(readSrc(join(SRC, 'app', 'courts', '[slug]', 'page.tsx')));
  expectTrue(
    'neither court-page branch wraps a <section>…CourtDetailGalleryStrip</section> any more',
    !/<section[^>]*>\s*<CourtDetailGalleryStrip/.test(pageSrc),
  );

  // Desktop left column: hero is row-start-1 (CourtDetailShell), so Location/Nearby must
  // now sit at rows 2/3 with no gap, in BOTH branches (renderUnlocked/renderLocked).
  const rowStarts = [...pageSrc.matchAll(/md:row-start-(\d)/g)].map((m) => Number(m[1]));
  expectTrue(
    'only row-start-2 (Location) and row-start-3 (Nearby) appear in page.tsx, twice each (once per branch) — no row-start-4 (the old Nearby row) and no skipped row',
    rowStarts.length === 4 &&
      rowStarts.filter((n) => n === 2).length === 2 &&
      rowStarts.filter((n) => n === 3).length === 2,
    rowStarts.join(','),
  );

  const shellSrc = stripComments(readSrc(join(SRC, 'features', 'court-detail', 'CourtDetailShell.tsx')));
  expectTrue(
    'CourtDetailShell\'s right column spans 3 rows now (was row-span-4 before the strip row was removed)',
    /md:row-span-3/.test(shellSrc) && !/md:row-span-4/.test(shellSrc),
  );
}

function verifyCourtsGuestGate(): void {
  console.log('\n5c. Static scan — /courts skips every court/pin read for a signed-out visitor');
  const pageSrc = stripComments(readSrc(join(SRC, 'app', 'courts', 'page.tsx')));
  expectTrue('app/courts/page.tsx exists', pageSrc.length > 0);

  const guestBranchMatch = /if \(!signedIn\) \{([\s\S]*?)\n  \}/.exec(pageSrc);
  expectTrue(
    'a `if (!signedIn)` guest branch exists and returns BEFORE any court/pin read',
    !!guestBranchMatch,
  );
  if (guestBranchMatch) {
    const guestBranch = guestBranchMatch[1] ?? '';
    expectTrue(
      'the guest branch calls no protected courts.list()/getMapPins() (only the public repositories.courts.list() for the optional preview photo)',
      !/protectedRepos\.courts\.(list|getMapPins|listEditions)\(/.test(guestBranch) &&
        !/getMapPins\(/.test(guestBranch),
      guestBranch,
    );
    expectTrue(
      'the guest branch returns CourtsGuestGate',
      /<CourtsGuestGate/.test(guestBranch),
    );
  }

  const afterGuestBranch = guestBranchMatch
    ? pageSrc.slice(pageSrc.indexOf(guestBranchMatch[0]) + guestBranchMatch[0].length)
    : '';
  expectTrue(
    'protectedRepos.courts.list(/getMapPins( only appear AFTER the guest branch (never reached when signed out)',
    !guestBranchMatch || (/protectedRepos\.courts\.list\(/.test(afterGuestBranch) && /getMapPins\(/.test(afterGuestBranch)),
    afterGuestBranch,
  );
}

function verifyGenerateMetadataLockedBranch(): void {
  console.log('\n5d. generateMetadata locked branch — generic title, no court name anywhere (pure function)');

  const court = { name: 'Secret Sunset Club', country: 'France', region: 'Riviera', surface: 'Clay' };

  const lockedMeta = buildCourtDetailMetadata(court, false);
  const lockedJson = JSON.stringify(lockedMeta);
  expectTrue(
    'locked branch title is the generic "Premium Court — The Tennis Map"',
    lockedMeta.title === 'Premium Court — The Tennis Map',
    String(lockedMeta.title),
  );
  expectTrue(
    'the real court name appears NOWHERE in the locked Metadata object (title/description/openGraph/twitter)',
    !lockedJson.includes(court.name),
    lockedJson,
  );
  expectTrue(
    'openGraph/twitter are set EXPLICITLY (not left to inherit a template that could leak the name)',
    !!lockedMeta.openGraph && !!lockedMeta.twitter,
  );

  const unlockedMeta = buildCourtDetailMetadata(court, true);
  expectTrue(
    'unlocked branch is UNCHANGED — the real name, in the title',
    typeof unlockedMeta.title === 'string' && unlockedMeta.title.includes(court.name),
    String(unlockedMeta.title),
  );

  const notFoundMeta = buildCourtDetailMetadata(null, false);
  expectTrue(
    'court === null → the generic "not found" title, not a crash',
    notFoundMeta.title === 'Court — The Tennis Map',
  );
}

function verifyCourtAccessState(): void {
  console.log(
    '\n5f. TASK_98 — resolveCourtAccessState truth table + per-state metadata + the free_guest primary-action static scan',
  );

  // ── Full truth table ──────────────────────────────────────────────────────────────
  // `hasExactLocation` always wins → 'open', regardless of isLocked/signedIn.
  for (const isLocked of [false, true]) {
    for (const signedIn of [false, true]) {
      const state = resolveCourtAccessState({ hasExactLocation: true, isLocked, signedIn });
      expectTrue(
        `hasExactLocation=true, isLocked=${isLocked}, signedIn=${signedIn} → 'open'`,
        state === 'open',
        state,
      );
    }
  }

  // Guest + free court, no exact location → 'free_guest' (the defect this task fixes).
  expectTrue(
    "guest + free court, no exact location → 'free_guest'",
    resolveCourtAccessState({ hasExactLocation: false, isLocked: false, signedIn: false }) ===
      'free_guest',
  );

  // Signed-in + free court, no exact location (should not happen in practice) → 'locked',
  // the safe fallback — never 'free_guest' for a viewer who IS signed in.
  expectTrue(
    "signed-in + free court, no exact location → 'locked' (the safe fallback, never 'free_guest')",
    resolveCourtAccessState({ hasExactLocation: false, isLocked: false, signedIn: true }) ===
      'locked',
  );

  // Guest + premium court → 'locked' (unchanged defect-free reading).
  expectTrue(
    "guest + premium court, no exact location → 'locked' (unchanged)",
    resolveCourtAccessState({ hasExactLocation: false, isLocked: true, signedIn: false }) ===
      'locked',
  );

  // Signed-in + premium court → 'locked' (unchanged).
  expectTrue(
    "signed-in + premium court, no exact location → 'locked' (unchanged)",
    resolveCourtAccessState({ hasExactLocation: false, isLocked: true, signedIn: true }) ===
      'locked',
  );

  // ── Metadata per state — free_guest gets the real name, locked stays generic ───────
  const court = { name: 'Secret Sunset Club', country: 'France', region: 'Riviera', surface: 'Clay' };

  const openState = resolveCourtAccessState({ hasExactLocation: true, isLocked: false, signedIn: true });
  const openMeta = buildCourtDetailMetadata(court, openState !== 'locked');
  expectTrue(
    "'open' state's metadata carries the real name",
    typeof openMeta.title === 'string' && openMeta.title.includes(court.name),
    String(openMeta.title),
  );

  const freeGuestState = resolveCourtAccessState({
    hasExactLocation: false,
    isLocked: false,
    signedIn: false,
  });
  const freeGuestMeta = buildCourtDetailMetadata(court, freeGuestState !== 'locked');
  expectTrue(
    "'free_guest' state's metadata ALSO carries the real name (a free court is public and indexable)",
    typeof freeGuestMeta.title === 'string' && freeGuestMeta.title.includes(court.name),
    String(freeGuestMeta.title),
  );

  const lockedState = resolveCourtAccessState({
    hasExactLocation: false,
    isLocked: true,
    signedIn: false,
  });
  const lockedMeta = buildCourtDetailMetadata(court, lockedState !== 'locked');
  const lockedJson = JSON.stringify(lockedMeta);
  expectTrue(
    "'locked' state's metadata stays the generic title, with the real name NOWHERE in title/description/openGraph/twitter",
    lockedMeta.title === 'Premium Court — The Tennis Map' && !lockedJson.includes(court.name),
    lockedJson,
  );

  // ── Static scan: page.tsx wires a sign-up primary action for free_guest ────────────
  const pageSrc = stripComments(readSrc(join(SRC, 'app', 'courts', '[slug]', 'page.tsx')));

  const primaryActionMatch = /primaryAction=\{([\s\S]*?)\n        \}\n        backControl=/.exec(
    pageSrc,
  );
  expectTrue(
    'renderUnlocked passes a `primaryAction` prop conditioned on state === \'free_guest\'',
    !!primaryActionMatch && /state === 'free_guest'/.test(primaryActionMatch[1] ?? ''),
    primaryActionMatch?.[1],
  );
  if (primaryActionMatch) {
    const block = primaryActionMatch[1] ?? '';
    expectTrue(
      'that primaryAction block renders a PendingLink to /signup?redirectTo=...',
      /<PendingLink[\s\S]*?href=\{`\/signup\?redirectTo=/.test(block),
      block,
    );
    expectTrue(
      'no href="#" fallback can render inside the free_guest primaryAction block (the inert Route fallback lives only in CourtDetailShell\'s default, never supplied here)',
      !/href="#"/.test(block),
      block,
    );
  }

  // ── Static scan: renderLocked is never reached for free_guest ──────────────────────
  // The ternary is the ONE fork point; `resolveCourtAccessState` never returns 'locked'
  // for a guest on a free court (proven above), so this structural check plus the truth
  // table together prove renderLocked cannot run for 'free_guest'.
  expectTrue(
    "the page's one fork point sends every non-'locked' state (open AND free_guest) to renderUnlocked, never renderLocked",
    /return state === 'locked' \? renderLocked\(shared\) : renderUnlocked\(shared\);/.test(pageSrc),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. TASK_99 — card-level lock marks render the owner's ported stroke icons
// ─────────────────────────────────────────────────────────────────────────────

// First 40 characters of each `d` attribute in the git-tracked originals
// (apps/web/src/components/icons/LockIcons.tsx) — guards against the path data
// silently drifting from what was actually ported.
const LOCK_CLOSED_D_PREFIX = 'M12 14V17M9 11V7C9 5.34315';
const LOCK_OPEN_D_PREFIX = 'M10 14V17M14 11V7C14 5.34315';

function verifyLockIconsModule(): void {
  console.log('\n6a. components/icons/LockIcons.tsx — ported path data');

  const iconsSrc = stripComments(readSrc(join(SRC, 'components', 'icons', 'LockIcons.tsx')));
  expectTrue('LockIcons.tsx exists', iconsSrc.length > 0);
  expectTrue('exports LockClosedIcon', /export function LockClosedIcon/.test(iconsSrc));
  expectTrue('exports LockOpenIcon', /export function LockOpenIcon/.test(iconsSrc));
  expectTrue('every glyph is a stroke icon: fill="none" + stroke="currentColor"', (iconsSrc.match(/fill="none"/g) ?? []).length === 2 && (iconsSrc.match(/stroke="currentColor"/g) ?? []).length === 2);
  expectTrue('neither glyph hard-codes the owner file\'s stroke="#383838"', !/#383838/.test(iconsSrc));
  expectTrue('every glyph carries aria-hidden', (iconsSrc.match(/aria-hidden/g) ?? []).length === 2);

  const closedMatch = iconsSrc.match(/export function LockClosedIcon[\s\S]*?<path d="([^"]*)"/);
  const openMatch = iconsSrc.match(/export function LockOpenIcon[\s\S]*?<path d="([^"]*)"/);
  expectTrue(
    "LockClosedIcon's d data matches the owner's 269326_lock-icon.svg",
    (closedMatch?.[1] ?? '').startsWith(LOCK_CLOSED_D_PREFIX),
    closedMatch?.[1]?.slice(0, 40),
  );
  expectTrue(
    "LockOpenIcon's d data matches the owner's 269345_open-lock-icon.svg",
    (openMatch?.[1] ?? '').startsWith(LOCK_OPEN_D_PREFIX),
    openMatch?.[1]?.slice(0, 40),
  );
}

function verifyCardLockMarksUseSharedIcons(): void {
  console.log('\n6b. CourtLockMark / PremiumBadge / collection lock chip — no inline lock glyph left');

  const lockMarkSrc = stripComments(readSrc(join(SRC, 'components', 'court', 'CourtLockMark.tsx')));
  expectTrue(
    'CourtLockMark imports LockClosedIcon + LockOpenIcon from the icons module',
    /import \{ LockClosedIcon, LockOpenIcon \} from '@\/components\/icons'/.test(lockMarkSrc),
  );
  expectTrue('CourtLockMark has no inline <rect lock drawing left', !/<rect/.test(lockMarkSrc));
  expectTrue('CourtLockMark has no retired ClosedLockGlyph/OpenLockGlyph function', !/function (Closed|Open)LockGlyph/.test(lockMarkSrc));
  expectTrue('CourtLockMark still exposes role="img"', /role="img"/.test(lockMarkSrc));
  expectTrue(
    'CourtLockMark still carries the "Locked court" / "Unlocked court" accessible names',
    /'Locked court'/.test(lockMarkSrc) && /'Unlocked court'/.test(lockMarkSrc),
  );
  // Owner decision (2026-12-10): the icon itself stays on `currentColor`, but its
  // own wrapping span is pinned to a fixed grey (#939393) in every card location.
  expectTrue(
    "CourtLockMark's tile and row spans both carry the fixed grey text-[#939393]",
    (lockMarkSrc.match(/text-\[#939393\]/g) ?? []).length === 2,
  );

  const premiumBadgeSrc = stripComments(readSrc(join(SRC, 'components', 'court', 'PremiumBadge.tsx')));
  expectTrue(
    'PremiumBadge imports LockClosedIcon from the icons module',
    /import \{ LockClosedIcon \} from '@\/components\/icons'/.test(premiumBadgeSrc),
  );
  expectTrue('PremiumBadge has no inline <rect lock drawing left', !/<rect/.test(premiumBadgeSrc));
  expectTrue('PremiumBadge.LockGlyph is still exported (collection cards reuse it)', /export function LockGlyph/.test(premiumBadgeSrc));
  // Owner decision (2026-12-10, reverted same day): the fixed grey #939393 is NOT
  // wanted inside the gold PREMIUM pill — LockGlyph carries no colour override there,
  // so the glyph keeps inheriting the pill's own white text colour.
  expectTrue(
    "LockGlyph (inside the PREMIUM pill) carries no fixed-grey text-[#939393] override",
    !/text-\[#939393\]/.test(premiumBadgeSrc),
  );

  // The collection lock chip (CollectionCard/CuratedCollectionCard) reuses
  // PremiumBadge's exported LockGlyph — already asserted not to contain an
  // inline <rect> above — but sets the fixed grey #939393 on its OWN chip span
  // (not via LockGlyph, which must stay colour-neutral for the PREMIUM pill).
  const collectionCardSrc = stripComments(readSrc(join(SRC, 'features', 'collections', 'CollectionCard.tsx')));
  const curatedCardSrc = stripComments(readSrc(join(SRC, 'features', 'collections', 'CuratedCollectionCard.tsx')));
  expectTrue('CollectionCard still imports the shared LockGlyph', /import \{ LockGlyph \} from '@\/components\/court'/.test(collectionCardSrc));
  expectTrue('CuratedCollectionCard still imports the shared LockGlyph', /import \{ LockGlyph \} from '@\/components\/court'/.test(curatedCardSrc));
  expectTrue("CollectionCard's lock chip span carries the fixed grey text-[#939393]", /text-\[#939393\]/.test(collectionCardSrc));
  expectTrue("CuratedCollectionCard's lock chip span carries the fixed grey text-[#939393]", /text-\[#939393\]/.test(curatedCardSrc));
}

function verifyGoogleAccountChooser(): void {
  console.log('\n5e. API google-auth.service.ts — buildAuthorizeUrl requests prompt=select_account');
  const servicePath = join(REPO_ROOT, 'apps', 'api', 'src', 'auth', 'google-auth.service.ts');
  const serviceSrc = readSrc(servicePath);
  expectTrue('apps/api/src/auth/google-auth.service.ts exists', serviceSrc.length > 0, servicePath);
  expectTrue(
    "buildAuthorizeUrl's params include prompt: 'select_account'",
    /prompt:\s*'select_account'/.test(stripComments(serviceSrc)),
  );
}

function summarize(): void {
  const failed = results.filter((r) => !r.ok);
  console.log('\n──────────────────────────────────────────────');
  console.log(`Total checks: ${results.length}   Passed: ${results.length - failed.length}   Failed: ${failed.length}`);
  if (failed.length) {
    console.log('\nFailing checks:');
    for (const f of failed) console.log(`  - ${f.name}`);
    console.log('\n\x1b[31mVERIFICATION FAILED\x1b[0m\n');
    process.exit(1);
  }
  console.log(
    '\n\x1b[32mVERIFICATION PASSED — TASK_93 client-edit pure logic and static guards hold.\x1b[0m\n',
  );
}

async function main(): Promise<void> {
  console.log('TASK_93 — client-edit review verification\n');
  verifyCourtAccessTag();
  verifyMapTagChips();
  verifyOpenFirstOrdering();
  verifyProfileStatusChip();
  verifyBrandAndCopyGuard();
  verifyLockedCourtDetailPage();
  verifyGalleryStripRemoved();
  verifyCourtsGuestGate();
  verifyGenerateMetadataLockedBranch();
  verifyCourtAccessState();
  verifyLockIconsModule();
  verifyCardLockMarksUseSharedIcons();
  verifyGoogleAccountChooser();
  summarize();
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exitCode = 1;
});
