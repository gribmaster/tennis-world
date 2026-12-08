/* eslint-disable no-console */
//
// TASK_95 — Collections (access state, Membership showcase, Profile section),
// clickable Location, lock marks on court cards. Same "no DOM harness" convention as
// every sibling `verify-web-*.ts` script: behavioural checks run real pure functions
// against fixtures; everything else asserts source text with comments stripped first.
//
//   1. `courtLockState` truth table (locked / unlocked / null).
//   2. `buildCollectionLockBannerText` — one map, two maps (sorted + deduped), the
//      `listEditions()`-failed generic fallback, and an unresolved slug also falling
//      back to generic — never echoing a raw slug/court name.
//   3. Static scan — `MembershipCollections.tsx`: 6-at-a-time reveal, "Load more"
//      hidden once everything is shown, no button at all for ≤ 6, nothing rendered
//      for an empty array.
//   4. Static scan — `ProfileCollectionsSection.tsx`: both groups capped at 3 rows,
//      the "Locked" subline is conditional on `!viewerHasAccess`, and the calm
//      both-empty fallback line exists.
//   5. Static scan — `ProfileTiles.tsx` no longer has an owner-only "My lists" row.
//   6. Static scan — `CourtDetailLocationPreview.tsx`: the v2 unlocked map tile is an
//      `<a>` keyed ONLY off `directionsUrl` (non-interactive map inside), and the v2
//      locked branch contains no anchor at all.
//   7. Static scan — lock-chip reuse: `CollectionCard`/`CuratedCollectionCard` both
//      reuse the shared `LockGlyph`, gated on `!collection.viewerHasAccess`.
//   8. Regression guard (TASK_95B) — no `app/**/page.tsx` reads `collections.list`/
//      `collections.getBySlug`/`courts.listEditions` through the bare, cookie-less
//      `repositories` singleton outside `generateMetadata` (which never renders
//      per-viewer UI) unless the call is locally shadowed by `getRepositoriesForRequest()`
//      or carries an explicit `// viewer-agnostic` marker. TASK_95B's defect was exactly
//      this: `CollectionDTO.viewerHasAccess` is viewer-aware on the API, but two pages
//      read it as a guest.
//
// Run: pnpm --filter @tennis/web verify:web-collections

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { EditionDTO } from '@tennis/contracts';
import { courtLockState } from '../src/components/court/court-display';
import { buildCollectionLockBannerText } from '../src/features/collection-detail/collection-lock-banner';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(HERE, '..');
const SRC = join(WEB_ROOT, 'src');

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
// 1. courtLockState — locked / unlocked / null
// ─────────────────────────────────────────────────────────────────────────────

function verifyCourtLockState(): void {
  console.log('\n1. courtLockState — locked / unlocked / null');

  expectTrue(
    'free court (isLocked=false) → null, regardless of viewerHasAccess',
    courtLockState({ isLocked: false, viewerHasAccess: false } as never) === null &&
      courtLockState({ isLocked: false, viewerHasAccess: true } as never) === null,
  );
  expectTrue(
    'masked premium court (isLocked=true, viewerHasAccess=false) → "locked"',
    courtLockState({ isLocked: true, viewerHasAccess: false } as never) === 'locked',
  );
  expectTrue(
    'premium court the viewer owns (isLocked=true, viewerHasAccess=true) → "unlocked"',
    courtLockState({ isLocked: true, viewerHasAccess: true } as never) === 'unlocked',
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. buildCollectionLockBannerText
// ─────────────────────────────────────────────────────────────────────────────

function edition(overrides: Partial<EditionDTO> & Pick<EditionDTO, 'slug' | 'name' | 'sortOrder'>): EditionDTO {
  return {
    id: overrides.slug,
    status: 'live',
    owned: false,
    purchasable: true,
    price: null,
    courts: { total: 0, open: 0, locked: 0 },
    previewImageUrl: null,
    waitlisted: false,
    ...overrides,
  };
}

function verifyCollectionLockBannerText(): void {
  console.log('\n2. buildCollectionLockBannerText — map name(s), ordering, fallbacks');

  const europe = edition({ slug: 'europe', name: 'Europe', sortOrder: 0 });
  const asia = edition({ slug: 'asia', name: 'Asia', sortOrder: 1 });

  expectTrue(
    'one masked edition → "Unlock <Name> Map to open every court in this collection."',
    buildCollectionLockBannerText(['europe'], [europe, asia]) ===
      'Unlock Europe Map to open every court in this collection.',
  );

  expectTrue(
    'two masked editions, input order reversed → still sorted by sortOrder, comma-joined',
    buildCollectionLockBannerText(['asia', 'europe'], [europe, asia]) ===
      'Unlock Europe Map, Asia Map to open every court in this collection.',
  );

  expectTrue(
    'a repeated slug collapses to one name (distinct)',
    buildCollectionLockBannerText(['europe', 'europe'], [europe, asia]) ===
      'Unlock Europe Map to open every court in this collection.',
  );

  expectTrue(
    'listEditions() failed (editions === null) → the generic fallback line',
    buildCollectionLockBannerText(['europe'], null) ===
      'Unlock the maps in this collection to open every court.',
  );

  const unresolved = buildCollectionLockBannerText(['not-a-real-edition-slug'], [europe, asia]);
  expectTrue(
    'an unresolved slug (editions loaded, but no match) → the generic fallback, never the raw slug',
    unresolved === 'Unlock the maps in this collection to open every court.' &&
      !unresolved.includes('not-a-real-edition-slug'),
  );

  expectTrue(
    'the banner is built from edition slugs/names only — the function takes no court/name parameter',
    buildCollectionLockBannerText.length === 2,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Static scan — MembershipCollections.tsx
// ─────────────────────────────────────────────────────────────────────────────

function verifyMembershipCollections(): void {
  console.log('\n3. MembershipCollections.tsx — 6-at-a-time "Load more"');

  const src = stripComments(
    readSrc(join(SRC, 'features', 'collections', 'MembershipCollections.tsx')),
  );
  expectTrue('MembershipCollections.tsx exists', src.length > 0);
  expectTrue('PAGE_SIZE is 6', /PAGE_SIZE\s*=\s*6/.test(src));
  expectTrue(
    'an empty array renders nothing',
    /collections\.length === 0\) return null/.test(src),
  );
  expectTrue(
    'visible slice is collections.slice(0, visibleCount)',
    /collections\.slice\(0, visibleCount\)/.test(src),
  );
  expectTrue(
    '"Load more" increments visibleCount by PAGE_SIZE, purely local state (no fetch)',
    /setVisibleCount\(\(count\) => count \+ PAGE_SIZE\)/.test(src),
  );
  expectTrue(
    'the button is hidden once everything is already shown (hasMore gate)',
    /hasMore \? \(/.test(src) && /visibleCount < collections\.length/.test(src),
  );
  expectTrue(
    'no pending/navigation primitive on "Load more" (CLAUDE.md §4 rule 10 — purely local)',
    !/PendingButton/.test(src) && !/useElementPending/.test(src),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Static scan — ProfileCollectionsSection.tsx
// ─────────────────────────────────────────────────────────────────────────────

function verifyProfileCollectionsSection(): void {
  console.log('\n4. ProfileCollectionsSection.tsx — Your lists / Saved collections groups');

  const src = stripComments(
    readSrc(join(SRC, 'features', 'profile', 'ProfileCollectionsSection.tsx')),
  );
  expectTrue('ProfileCollectionsSection.tsx exists', src.length > 0);
  expectTrue('"Your lists" group is capped at 3 rows', /userCollections\.slice\(0, 3\)/.test(src));
  expectTrue(
    '"Saved collections" group is capped at 3 rows',
    /savedEditorialCollections\.slice\(0, 3\)/.test(src),
  );
  expectTrue('group heading "Your lists" is present', /Your lists/.test(src));
  expectTrue('group heading "Saved collections" is present', /Saved collections/.test(src));
  expectTrue(
    'the "Saved collections" subline gains "Locked" exactly when !viewerHasAccess',
    /collection\.viewerHasAccess[\s\S]{0,80}courtsLabel\(collection\.count\)[\s\S]{0,80}Locked/.test(src),
  );
  expectTrue(
    'both groups empty → one calm line, no rows',
    /bothEmpty/.test(src) && /Save a collection or start your own list from/.test(src),
  );
  expectTrue(
    'the section is rendered unconditionally (no maps.owner gate) — shown to every viewer',
    !/maps\.owner/.test(src),
  );
  expectTrue(
    '"View all" links to /saved?tab=collections (same destination for both empty and non-empty states)',
    (src.match(/\/saved\?tab=collections/g) ?? []).length >= 2,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Static scan — ProfileTiles.tsx: "My lists" row is gone
// ─────────────────────────────────────────────────────────────────────────────

function verifyProfileTilesNoMyLists(): void {
  console.log('\n5. ProfileTiles.tsx — the owner-only "My lists" row is gone');

  const src = readSrc(join(SRC, 'features', 'profile', 'ProfileTiles.tsx'));
  expectTrue('ProfileTiles.tsx exists', src.length > 0);
  expectTrue('no live "My lists" text remains', !/My lists/.test(stripComments(src)));
  expectTrue('the retired collectionsCount prop is gone', !/collectionsCount/.test(src));
  expectTrue(
    'ProfileCollectionsSection is rendered between Saved places and the rows section',
    /<SavedPlacesSection[\s\S]{0,400}<ProfileCollectionsSection/.test(src),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Static scan — CourtDetailLocationPreview.tsx: clickable Location
// ─────────────────────────────────────────────────────────────────────────────

function verifyLocationClickable(): void {
  console.log('\n6. CourtDetailLocationPreview.tsx — the v2 map tile is the directions link');

  const src = stripComments(
    readSrc(join(SRC, 'features', 'court-detail', 'CourtDetailLocationPreview.tsx')),
  );
  expectTrue('CourtDetailLocationPreview.tsx exists', src.length > 0);
  expectTrue(
    'directionsUrl is read from exactLocation only — never built from coordinates here',
    /directionsUrl = exactLocation\?\.directionsUrl \?\? null/.test(src),
  );
  expectTrue(
    'the v2 unlocked map box becomes an <a href={directionsUrl}> only when one exists',
    /directionsUrl \? \(\s*<a\s/.test(src),
  );
  expectTrue(
    'the <a> opens in a new tab with rel="noopener noreferrer" and an accessible label',
    /target="_blank"/.test(src) && /rel="noopener noreferrer"/.test(src) && /aria-label=\{`Open \$\{courtName\} in Google Maps`\}/.test(src),
  );
  expectTrue(
    'the map inside is non-interactive (no drag/zoom) so the tap reaches the <a>',
    /interactive=\{false\}/.test(src),
  );
  {
    // Scoped to the LOCKED v2 branch's own return block — must contain no anchor at all.
    const lockedMatch = /if \(locked\) \{\s*return \(([\s\S]*?)\);\s*\}/.exec(src);
    const lockedBlock = lockedMatch?.[1] ?? '';
    expectTrue(
      'the v2 LOCKED branch renders no <a> at all (grey tile only, not clickable)',
      lockedMatch !== null && !/<a[\s>]/.test(lockedBlock),
      lockedBlock,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Static scan — collection-card lock chip reuse
// ─────────────────────────────────────────────────────────────────────────────

function verifyCollectionCardLockChip(): void {
  console.log('\n7. Collection-card lock chip — reuses the shared LockGlyph, gated correctly');

  const cardSrc = stripComments(readSrc(join(SRC, 'features', 'collections', 'CollectionCard.tsx')));
  expectTrue('CollectionCard.tsx imports the shared LockGlyph (no new asset)', /import \{ LockGlyph \}/.test(cardSrc));
  expectTrue(
    'CollectionCard gates the lock chip on !collection.viewerHasAccess',
    /!collection\.viewerHasAccess \? \(/.test(cardSrc) && /<LockGlyph/.test(cardSrc),
  );
  expectTrue('the chip has the accessible name "Locked collection"', /aria-label="Locked collection"/.test(cardSrc));
  expectTrue(
    'CollectionCard never renders an "open lock" for an accessible collection',
    !/Unlocked collection/.test(cardSrc),
  );

  const curatedSrc = stripComments(
    readSrc(join(SRC, 'features', 'collections', 'CuratedCollectionCard.tsx')),
  );
  expectTrue(
    'CuratedCollectionCard also reuses LockGlyph, gated the same way',
    /import \{ LockGlyph \}/.test(curatedSrc) &&
      /!collection\.viewerHasAccess \? \(/.test(curatedSrc) &&
      /aria-label="Locked collection"/.test(curatedSrc),
  );

  const premiumBadgeSrc = readSrc(join(SRC, 'components', 'court', 'PremiumBadge.tsx'));
  expectTrue('LockGlyph is exported (not a private copy) from PremiumBadge.tsx', /export function LockGlyph/.test(premiumBadgeSrc));
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. Regression guard (TASK_95B) — viewer-aware reads use the request-scoped repos
// ─────────────────────────────────────────────────────────────────────────────

/** Every `page.tsx` under `src/app/**` (Node's recursive `readdirSync`). */
function findPageFiles(appDir: string): string[] {
  if (!existsSync(appDir)) return [];
  const all = readdirSync(appDir, { recursive: true }) as string[];
  return all.filter((rel) => rel.endsWith('page.tsx')).map((rel) => join(appDir, rel));
}

/**
 * The text of the function matching `signature`, found by brace-counting from its
 * first `{` — a plain regex can't safely capture a JSX-bearing function body (nested
 * braces everywhere), so this walks the source instead.
 */
function extractFunctionBody(src: string, signature: RegExp): string {
  const match = signature.exec(src);
  if (!match) return '';

  // Skip to the END of the parameter list first (tracking paren depth only — a
  // destructured param's own `{ params }: { params: Promise<{ slug: string }> }` type
  // annotation is full of braces that are NOT the function body's). Only once the
  // parameter list's parens are balanced do we look for the body's own `{`, so a
  // Next.js page/generateMetadata signature (with its nested destructured param type)
  // doesn't fool this into grabbing the WRONG (parameter-type) brace.
  let i = match.index + match[0].length;
  while (i < src.length && src[i] !== '(') i++;
  if (i >= src.length) return '';
  let parenDepth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '(') parenDepth++;
    else if (src[i] === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        i++;
        break;
      }
    }
  }
  while (i < src.length && src[i] !== '{') i++;
  const braceStart = i;
  if (braceStart >= src.length) return '';

  let depth = 0;
  for (let j = braceStart; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(braceStart, j + 1);
    }
  }
  return src.slice(braceStart);
}

/** The three method calls TASK_95B found reading viewer-dependent fields as a guest. */
const FORBIDDEN_BARE_REPOSITORY_CALLS = [
  /repositories\.collections\.list\(/,
  /repositories\.collections\.getBySlug\(/,
  /repositories\.courts\.listEditions\(/,
];

function verifyViewerAwareRepositoryWiring(): void {
  console.log(
    '\n8. Regression guard — collections.list|getBySlug / courts.listEditions never read via the bare `repositories` singleton',
  );

  const appDir = join(SRC, 'app');
  const pageFiles = findPageFiles(appDir);
  expectTrue('at least one page.tsx was found under src/app (the scan is not vacuous)', pageFiles.length > 0);

  const violations: string[] = [];
  for (const file of pageFiles) {
    const raw = readSrc(file);
    if (!raw) continue;
    // A file that shadows `repositories` with the request-scoped result (the
    // established `const repositories = await getRepositoriesForRequest();` idiom —
    // e.g. app/membership/page.tsx, app/profile/page.tsx) is safe by construction: the
    // bare-singleton import no longer binds that identifier in this file.
    if (/const repositories = await getRepositoriesForRequest\(\)/.test(raw)) continue;

    // `generateMetadata` is exempt (it never renders per-viewer UI — see the file
    // header) — strip its body (brace-counted, not regex-matched, since it contains
    // JSX-free but still nested object literals) before scanning.
    const metadataBody = extractFunctionBody(raw, /export async function generateMetadata/);
    const scannable = metadataBody ? raw.replace(metadataBody, '') : raw;

    for (const line of scannable.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith('//')) continue; // a doc-comment MENTIONING a call is not a call
      if (/viewer-agnostic/.test(line)) continue; // explicit, on-the-line opt-out
      if (!FORBIDDEN_BARE_REPOSITORY_CALLS.some((pattern) => pattern.test(line))) continue;
      violations.push(`${file.slice(SRC.length)}: ${trimmed}`);
    }
  }

  expectTrue(
    'no page.tsx reads collections.list|getBySlug or courts.listEditions via the bare singleton (outside generateMetadata, unmarked)',
    violations.length === 0,
    violations.join('\n'),
  );
}

// ─────────────────────────────────────────────────────────────────────────────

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
  console.log(
    '\n\x1b[32mVERIFICATION PASSED — TASK_95 collections access, Membership/Profile sections, and the clickable location tile hold.\x1b[0m\n',
  );
}

async function main(): Promise<void> {
  console.log('TASK_95 — Collections (access, Membership/Profile, clickable Location) verification\n');
  verifyCourtLockState();
  verifyCollectionLockBannerText();
  verifyMembershipCollections();
  verifyProfileCollectionsSection();
  verifyProfileTilesNoMyLists();
  verifyLocationClickable();
  verifyCollectionCardLockChip();
  verifyViewerAwareRepositoryWiring();
  summarize();
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exitCode = 1;
});
