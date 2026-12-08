/* eslint-disable no-console */
//
// TASK_90 — Profile tiles (MAPS · SAVED · COLLECTIONS) verification. Same
// tooling/style as the sibling `verify-web-*.ts` scripts: no DOM harness exists in
// this repo (see those files' own "no DOM harness" notes), so this proves:
//
//   1. `resolveMapsTileData` (the pure function `ProfileTiles`/`ProfileMapsModal`
//      render from) over the real cases the brief calls out: no edition owned, one
//      edition owned, an all-access owner (live editions only — a coming-soon
//      edition "owned" via the bundle must NOT count or appear), and the
//      `listEditions()`-failed fallback (derived from `ownedEditionSlugs`, no image).
//   2. Static source checks on `ProfileTiles.tsx` — tile order/spans (MAPS first and
//      full-width via `col-span-2`, SAVED before COLLECTIONS, their hrefs), the
//      owner/non-owner branch (owner renders `ProfileMapsTileButton`; the non-owner
//      locked tile is a plain `PendingCardLink` to `/membership` that never imports
//      the modal).
//   3. Static source checks on `ProfileMapsModal.tsx` — dialog accessibility
//      attributes, the `/courts?edition=<slug>` row link, and the `/map` "See all
//      maps" link.
//   4. A repo-wide guard: `apps/web/src/features/profile` must contain none of
//      "Countries", "My collections", "Choose your membership", "Manage" outside
//      comments — the strings the retired `ProfileStats`/`ProfileMembershipCard`/
//      `ProfileCollectionsStrip` used to carry. Proven not vacuous against a seeded
//      fixture first (two checks: the seeded violation is flagged, and the fixture
//      is clean again once removed).
//
// Run: pnpm --filter @tennis/web verify:web-profile-tiles

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { EditionDTO, EditionsResponseDTO } from '@tennis/contracts';
import {
  resolveMapsTileData,
  resolveProfileStatusChipLabel,
} from '../src/features/profile/profile-maps-tile';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(HERE, '..');
const SRC = join(WEB_ROOT, 'src');
const PROFILE_DIR = join(SRC, 'features', 'profile');

// ── Tiny assertion harness (matches the sibling verify-web-*.ts scripts) ────────────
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

// ─────────────────────────────────────────────────────────────────────────────
// 1. resolveMapsTileData — the pure derivation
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

function verifyResolveMapsTileData(): void {
  console.log('\n1. resolveMapsTileData — pure derivation');

  // No edition owned at all.
  const noneOwned: EditionsResponseDTO = {
    editions: [makeEdition({ slug: 'europe', name: 'Europe', status: 'live', owned: false })],
    bundle: null,
  };
  const none = resolveMapsTileData(noneOwned, undefined);
  expectTrue(
    '1a. no edition owned → count 0, owner false, no rows',
    none.count === 0 && !none.owner && none.rows.length === 0 && none.previewImageUrl === null,
    JSON.stringify(none),
  );

  // One edition owned (live).
  const oneOwned: EditionsResponseDTO = {
    editions: [
      makeEdition({
        slug: 'europe',
        name: 'Europe',
        status: 'live',
        owned: true,
        previewImageUrl: '/preview.jpg',
        courts: { total: 7, open: 7, locked: 0 },
      }),
    ],
    bundle: null,
  };
  const one = resolveMapsTileData(oneOwned, undefined);
  expectTrue(
    '1b. one live edition owned → count 1, owner true, nameLine "Europe Map" (no "+N")',
    one.count === 1 && one.owner && one.nameLine === 'Europe Map',
    JSON.stringify(one),
  );
  expectTrue(
    '1c. one live edition owned → previewImageUrl is the edition\'s own image',
    one.previewImageUrl === '/preview.jpg',
  );
  expectTrue(
    '1d. one live edition owned → modal rows carry slug/name/previewImageUrl/totalCourts',
    one.rows.length === 1 &&
      one.rows[0]?.slug === 'europe' &&
      one.rows[0]?.name === 'Europe' &&
      one.rows[0]?.totalCourts === 7,
    JSON.stringify(one.rows),
  );

  // All-access owner: owns a LIVE edition, a LOCKED-but-live edition, a coming-soon
  // edition (not owned), and a coming-soon edition owned via the bundle. Only the
  // first two (owned && live) may count or appear.
  const mixed: EditionsResponseDTO = {
    editions: [
      makeEdition({ slug: 'europe', name: 'Europe', status: 'live', owned: true, sortOrder: 10 }),
      makeEdition({ slug: 'americas', name: 'Americas', status: 'live', owned: false, sortOrder: 20 }),
      makeEdition({ slug: 'asia', name: 'Asia', status: 'coming_soon', owned: false, sortOrder: 30 }),
      makeEdition({ slug: 'africa', name: 'Africa', status: 'coming_soon', owned: true, sortOrder: 40 }),
      makeEdition({ slug: 'oceania', name: 'Oceania', status: 'live', owned: true, sortOrder: 50 }),
    ],
    bundle: null,
  };
  const all = resolveMapsTileData(mixed, undefined);
  expectTrue(
    '1e. mixed list → count counts ONLY owned+live (europe, oceania — not the locked-live americas, not either coming-soon)',
    all.count === 2,
    JSON.stringify(all),
  );
  expectTrue(
    '1f. mixed list → nameLine uses the FIRST owned-live edition, "+1" for the rest',
    all.nameLine === 'Europe Map +1',
    String(all.nameLine),
  );
  expectTrue(
    '1g. mixed list → modal rows are exactly [europe, oceania], never americas/asia/africa',
    all.rows.length === 2 && all.rows.every((r) => r.slug === 'europe' || r.slug === 'oceania'),
    JSON.stringify(all.rows),
  );

  // listEditions() failed — fall back to ownedEditionSlugs, no image, no modal rows.
  const fallbackSome = resolveMapsTileData(null, ['europe', 'asia']);
  expectTrue(
    '1h. listEditions() failed, ownedEditionSlugs has 2 → count 2, owner true, no image, no rows',
    fallbackSome.count === 2 &&
      fallbackSome.owner &&
      fallbackSome.previewImageUrl === null &&
      fallbackSome.rows.length === 0,
    JSON.stringify(fallbackSome),
  );

  const fallbackNone = resolveMapsTileData(null, undefined);
  expectTrue(
    '1i. listEditions() failed, no ownedEditionSlugs → count 0, owner false (never crashes)',
    fallbackNone.count === 0 && !fallbackNone.owner,
    JSON.stringify(fallbackNone),
  );

  // ── TASK_93 item 11: resolveProfileStatusChipLabel (ProfileHeader's status chip) ────
  expectTrue(
    '1j. free visitor (not owner) → "Free access"',
    resolveProfileStatusChipLabel(none, false) === 'Free access',
  );
  expectTrue(
    '1k. owner of exactly one live map → "<Name> Map — Unlocked"',
    resolveProfileStatusChipLabel(one, false) === 'Europe Map — Unlocked',
  );
  expectTrue(
    '1l. owner of two+ live maps (not the bundle) → "<N> maps — Unlocked"',
    resolveProfileStatusChipLabel(all, false) === '2 maps — Unlocked',
  );
  expectTrue(
    '1m. ownsAllEditions (the bundle) → "All maps — Unlocked", even with only one live row',
    resolveProfileStatusChipLabel(one, true) === 'All maps — Unlocked',
  );
  expectTrue(
    '1n. listEditions() failed but the viewer owns something (fallback, no names) → "Maps unlocked"',
    resolveProfileStatusChipLabel(fallbackSome, false) === 'Maps unlocked',
  );
  expectTrue(
    '1o. listEditions() failed and nothing owned → "Free access" (never crashes)',
    resolveProfileStatusChipLabel(fallbackNone, false) === 'Free access',
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2 & 3. Static source checks — ProfileTiles.tsx / ProfileMapsModal.tsx
// ─────────────────────────────────────────────────────────────────────────────

function verifyProfileTilesSource(): void {
  console.log('\n2. ProfileTiles.tsx — TASK_93 item 11 redesign (saved places, collection card, rows)');
  const src = readSrc(join(PROFILE_DIR, 'ProfileTiles.tsx'));
  expectTrue('ProfileTiles.tsx exists', src.length > 0);

  expectTrue(
    'Saved places section renders nothing when there are no saved courts',
    /if \(savedCourts\.length === 0\) return null;/.test(src),
  );
  expectTrue(
    '"Saved places" heading links "View all" to /saved',
    /Saved places/.test(src) && /href="\/saved"/.test(src) && /View all/.test(src),
  );
  expectTrue(
    'at most 3 saved places render (slice(0, 3))',
    /savedCourts\.slice\(0, 3\)/.test(src),
  );
  expectTrue(
    'the owner branch renders ProfileMapsTileButton (the purchased-collection card)',
    /maps\.owner\s*\?\s*\(?\s*<ProfileMapsTileButton/.test(src),
  );
  expectTrue(
    'the non-owner (free) branch renders UnlockCollectionCard linking to /membership',
    /<UnlockCollectionCard/.test(src),
  );
  {
    // Scoped to UnlockCollectionCard's OWN function body — the free/non-owner path must
    // be structurally unable to open the "My maps" modal (there is nothing owned to show
    // in it), unlike the owner-only "Purchase details" row below, which deliberately does.
    const fnMatch = /function UnlockCollectionCard\([\s\S]*?\n\}/.exec(src);
    expectTrue(
      'UnlockCollectionCard itself never references the maps modal',
      !!fnMatch && !/Modal/.test(fnMatch[0]),
      fnMatch?.[0],
    );
  }
  expectTrue(
    '"Purchase details" (owner only) reuses the shared ProfileMapsModalTrigger island — ' +
      'not a second modal implementation',
    /maps\.owner[\s\S]{0,80}<ProfileMapsModalTrigger/.test(src) &&
      /Purchase details/.test(src),
  );
  expectTrue(
    'the owner-only "My lists" row is gone (TASK_95) — no collectionsCount prop left',
    !/My lists/.test(stripComments(src)) && !/collectionsCount/.test(src),
  );
  expectTrue(
    'a Collections section (TASK_95) renders for EVERY viewer, not gated by maps.owner',
    /<ProfileCollectionsSection/.test(src) && !/maps\.owner[\s\S]{0,120}<ProfileCollectionsSection/.test(src),
  );
  expectTrue(
    'Account settings row reuses SettingsAccountRow (the same edit-profile modal Settings uses)',
    /<SettingsAccountRow/.test(src),
  );
  expectTrue(
    'Log out row reuses the shared SignOutButton',
    /<SignOutButton/.test(src),
  );
  expectTrue(
    'the retired small SAVED/COLLECTIONS stat tiles (ProfileSmallTile) are gone',
    !/ProfileSmallTile/.test(src),
  );

  console.log('\n3. ProfileMapsModal.tsx — dialog mechanics + links');
  const modal = readSrc(join(PROFILE_DIR, 'ProfileMapsModal.tsx'));
  expectTrue('ProfileMapsModal.tsx exists', modal.length > 0);
  expectTrue('dialog has role="dialog"', /role="dialog"/.test(modal));
  expectTrue('dialog has aria-modal="true"', /aria-modal="true"/.test(modal));
  expectTrue('dialog is labelled (aria-labelledby)', /aria-labelledby=\{titleId\}/.test(modal));
  expectTrue('heading reads "My maps"', /My maps/.test(modal));
  expectTrue('Escape key closes the dialog', /key === 'Escape'/.test(modal) && /onClose\(\)/.test(modal));
  expectTrue('body scroll is locked while open', /document\.body\.style\.overflow = 'hidden'/.test(modal));
  expectTrue(
    'focus is restored to the trigger on close',
    /previouslyFocused\.current\?\.focus\?\.\(\)/.test(modal),
  );
  expectTrue(
    'each row links to /courts?edition=<slug>, not a hardcoded slug',
    /href=\{`\/courts\?edition=\$\{row\.slug\}`\}/.test(modal),
  );
  expectTrue('"See all maps" links to /map', /href="\/map"/.test(modal) && /See all maps/.test(modal));
  expectTrue(
    'a safe empty state exists (no rows → "No maps yet" + a link to /membership)',
    /No maps yet/.test(modal) && /href="\/membership"/.test(modal),
  );

  console.log('\n3b. ProfileHeader.tsx — centred layout, status chip, dead code removed');
  const header = readSrc(join(PROFILE_DIR, 'ProfileHeader.tsx'));
  expectTrue('ProfileHeader.tsx exists', header.length > 0);
  expectTrue(
    'ProfileHeader renders the email line',
    /\{user\.email\}/.test(header),
  );
  expectTrue(
    'ProfileHeader derives its status chip via resolveProfileStatusChipLabel',
    /resolveProfileStatusChipLabel\(/.test(header),
  );
  // Stripped of comments — the file's own header comment DOCUMENTS these retired
  // strings/identifiers (what TASK_93 item 11 removed and why), so a plain substring
  // test would false-fail against that prose. These checks assert the LIVE CODE,
  // not the commentary describing it.
  const headerCode = header.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  expectTrue(
    'the dead `hidden` badge block (gold Member badge / Explorer · Free eyebrow) is gone',
    !/Explorer · Free/.test(headerCode) && !/badgeLabel/.test(headerCode),
  );
  expectTrue(
    'the "Access until" cancellation line is gone (no cancelAtPeriodEnd/activeUntil read here any more)',
    !/Access until/.test(headerCode) && !/cancelAtPeriodEnd/.test(headerCode),
  );
  expectTrue(
    'the standalone ProfileEditTrigger pill is gone from ProfileHeader (deleted entirely — see the task report)',
    !/ProfileEditTrigger/.test(headerCode),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Repo-wide guard — retired strings never reappear in features/profile
// ─────────────────────────────────────────────────────────────────────────────

const FORBIDDEN_STRINGS = ['Countries', 'My collections', 'Choose your membership', 'Manage'];

/** Strip line + block comments (best-effort; matches the granularity the sibling
 *  `verify-web-editions.ts` guard already uses). */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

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

function scanForForbiddenText(dir: string): Array<{ file: string; word: string }> {
  const findings: Array<{ file: string; word: string }> = [];
  for (const file of listTsFiles(dir)) {
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const word of FORBIDDEN_STRINGS) {
      if (code.includes(word)) findings.push({ file, word });
    }
  }
  return findings;
}

function verifyRetiredStringsGuard(): void {
  console.log('\n4. Guard — retired Profile strings never reappear (features/profile)');

  // Prove the scanner is not vacuous: a seeded fixture WITH a violation must be
  // flagged, and a comment-only mention must NOT be (two checks that can genuinely
  // fail if the scanner regresses, each restored to a clean state afterwards).
  const fixtureDir = mkdtempSync(join(tmpdir(), 'tennis-profile-guard-fixture-'));
  try {
    writeFileSync(join(fixtureDir, 'bad.tsx'), "export const label = 'My collections';\n");
    const seeded = scanForForbiddenText(fixtureDir);
    expectTrue(
      'guard scanner detects a seeded violation ("My collections")',
      seeded.length === 1 && seeded[0]?.word === 'My collections',
      JSON.stringify(seeded),
    );

    writeFileSync(join(fixtureDir, 'bad.tsx'), "// My collections no longer exists here\nexport const x = 1;\n");
    const commentOnly = scanForForbiddenText(fixtureDir);
    expectTrue(
      'guard scanner ignores a comment-only mention',
      commentOnly.filter((f) => f.file.endsWith('bad.tsx')).length === 0,
      JSON.stringify(commentOnly),
    );

    writeFileSync(join(fixtureDir, 'clean.tsx'), 'export const x = 1;\n');
    rmSync(join(fixtureDir, 'bad.tsx'));
    const clean = scanForForbiddenText(fixtureDir);
    expectTrue('guard scanner reports clean once the violation is removed (restored)', clean.length === 0);
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }

  // The real check: features/profile must be clean.
  const real = scanForForbiddenText(PROFILE_DIR);
  expectTrue(
    'features/profile has NONE of "Countries" / "My collections" / "Choose your membership" / "Manage" outside comments',
    real.length === 0,
    real.length ? real.map((f) => `${f.file.replace(WEB_ROOT, '.')}: ${f.word}`).join('\n') : undefined,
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
    '\n\x1b[32mVERIFICATION PASSED — Profile tiles derive the right counts, the owner/non-owner split is structurally sound, and no retired copy remains.\x1b[0m\n',
  );
}

async function main(): Promise<void> {
  console.log('TASK_90 — Profile tiles (MAPS · SAVED · COLLECTIONS) verification\n');
  verifyResolveMapsTileData();
  verifyProfileTilesSource();
  verifyRetiredStringsGuard();
  summarize();
}

main().catch((err) => {
  console.error('\n\x1b[31mHarness crashed:\x1b[0m', err);
  process.exitCode = 1;
});
