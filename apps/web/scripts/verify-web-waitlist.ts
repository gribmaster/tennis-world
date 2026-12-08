/* eslint-disable no-console */
//
// TASK_96 — web "coming soon" waiting list verification (NO browser, NO API,
// deterministic — safe for CI). Same style/tooling as the other
// `verify-web-*.ts` scripts: no script in this repo renders a React tree
// (see `verify-web-editions.ts`'s header), so this covers the PURE functions
// `WaitlistButton`/`WaitlistAutoJoin`/`/map`'s `page.tsx` actually branch on,
// plus static source scans for the structural rules that can't be expressed
// as a pure function (no write in a server component, no nested
// button-in-anchor, the exact required copy).
//
// WHAT IT PROVES:
//   1. `resolveWaitlistButtonState` truth table over `{ waitlisted, pending, error }`.
//   2. `buildWaitlistSignupRedirect` / `waitlistAutoJoinPath` — the exact guest
//      redirect URL (`/signup?redirectTo=%2Fmap%3Fnotify%3D<slug>`).
//   3. `resolveAutoJoinSlug` truth table (valid coming-soon, live, owned,
//      unknown, empty/absent, null editions list).
//   4. `redirectQueryString` — `notify` alone never triggers `/map`'s
//      `/courts` redirect; another legacy param still does, `notify` or not.
//   5. Static scans: `app/map/page.tsx` never calls `joinEditionWaitlist`/
//      `leaveEditionWaitlist` (no write in a server component);
//      `WaitlistButton.tsx`/`WaitlistAutoJoin.tsx` contain no `<a`/`Link`
//      (so the button can never end up nested inside an anchor wherever it's
//      rendered); the exact copy ("Notify me", "You're on the list", "We'll
//      email you once when …") appears verbatim.
//
// ── How to run ─────────────────────────────────────────────────────────────
//   pnpm --filter @tennis/web verify:web-waitlist

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { EditionDTO } from '@tennis/contracts';
import {
  buildWaitlistSignupRedirect,
  resolveWaitlistButtonState,
  waitlistAutoJoinPath,
} from '../src/features/billing/waitlist-button-state';
import {
  groupFor,
  redirectQueryString,
  resolveAutoJoinSlug,
} from '../src/features/map/editions-page';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(HERE, '..');

// ── Tiny assertion harness (matches the other verify-web-*.ts scripts) ──────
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

function edition(overrides: Partial<EditionDTO> & Pick<EditionDTO, 'slug'>): EditionDTO {
  return {
    id: `edition_${overrides.slug}`,
    name: overrides.slug,
    status: 'coming_soon',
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

function main(): void {
  console.log('\n1. resolveWaitlistButtonState\n');
  {
    const cases: Array<{
      name: string;
      input: { waitlisted: boolean; pending: boolean; error: string | null };
      expected: string;
    }> = [
      { name: 'idle (nothing happening)', input: { waitlisted: false, pending: false, error: null }, expected: 'idle' },
      { name: 'pending join (not yet waitlisted)', input: { waitlisted: false, pending: true, error: null }, expected: 'pending' },
      { name: 'optimistically waitlisted while join still in flight', input: { waitlisted: true, pending: true, error: null }, expected: 'waitlisted' },
      { name: 'waitlisted, settled', input: { waitlisted: true, pending: false, error: null }, expected: 'waitlisted' },
      { name: 'a stale error with nothing else going on', input: { waitlisted: false, pending: false, error: "Couldn't save that — try again." }, expected: 'error' },
      { name: 'waitlisted wins over a stale error', input: { waitlisted: true, pending: false, error: 'stale' }, expected: 'waitlisted' },
    ];
    for (const c of cases) {
      expectEqual(`resolveWaitlistButtonState: ${c.name}`, resolveWaitlistButtonState(c.input), c.expected);
    }
  }

  console.log('\n2. Guest redirect URL\n');
  {
    expectEqual('waitlistAutoJoinPath builds /map?notify=<slug>', waitlistAutoJoinPath('asia'), '/map?notify=asia');
    expectEqual(
      'waitlistAutoJoinPath URL-encodes the slug',
      waitlistAutoJoinPath('middle east'),
      '/map?notify=middle%20east',
    );
    expectEqual(
      'buildWaitlistSignupRedirect sends a guest to /signup with the /map?notify= return path',
      buildWaitlistSignupRedirect('asia'),
      '/signup?redirectTo=%2Fmap%3Fnotify%3Dasia',
    );
  }

  console.log('\n3. resolveAutoJoinSlug\n');
  {
    const comingSoon = edition({ slug: 'asia', status: 'coming_soon' });
    const live = edition({ slug: 'europe', status: 'live', owned: true });
    const list = [comingSoon, live];

    expectEqual('a coming-soon slug resolves', resolveAutoJoinSlug('asia', list), 'asia');
    expectEqual('a live edition slug does NOT resolve (not accepting sign-ups)', resolveAutoJoinSlug('europe', list), undefined);
    expectEqual('an unknown slug does NOT resolve', resolveAutoJoinSlug('not-a-real-slug', list), undefined);
    expectEqual('an empty string does NOT resolve', resolveAutoJoinSlug('', list), undefined);
    expectEqual('an absent (undefined) param does NOT resolve', resolveAutoJoinSlug(undefined, list), undefined);
    expectEqual('an array value (repeated query key) does NOT resolve', resolveAutoJoinSlug(['asia', 'europe'], list), undefined);
    expectEqual('a null editions list (failed read) does NOT resolve', resolveAutoJoinSlug('asia', null), undefined);
    expectTrue('sanity: groupFor(comingSoon) is coming_soon', groupFor(comingSoon) === 'coming_soon');
  }

  console.log('\n4. redirectQueryString — notify never triggers the /courts redirect alone\n');
  {
    expectEqual('notify alone -> empty (no redirect)', redirectQueryString({ notify: 'asia' }), '');
    expectEqual('no params at all -> empty (no redirect)', redirectQueryString({}), '');
    expectEqual(
      'a legacy param alongside notify still redirects, with notify stripped',
      redirectQueryString({ notify: 'asia', q: 'paris' }),
      'q=paris',
    );
    expectEqual('a lone legacy param still redirects', redirectQueryString({ q: 'paris' }), 'q=paris');
  }

  console.log('\n5. Static scans\n');
  {
    const mapPageSource = readFileSync(join(WEB_ROOT, 'src', 'app', 'map', 'page.tsx'), 'utf8');
    expectTrue(
      '/map/page.tsx (a server component) never calls joinEditionWaitlist/leaveEditionWaitlist — no write during render',
      !/joinEditionWaitlist|leaveEditionWaitlist/.test(mapPageSource),
    );

    const buttonSource = readFileSync(
      join(WEB_ROOT, 'src', 'features', 'billing', 'WaitlistButton.tsx'),
      'utf8',
    );
    const autoJoinSource = readFileSync(
      join(WEB_ROOT, 'src', 'features', 'billing', 'WaitlistAutoJoin.tsx'),
      'utf8',
    );
    expectTrue(
      'WaitlistButton.tsx renders no <a>/<Link> (so it can never nest a button inside an anchor)',
      !/<a[\s>]/.test(buttonSource) && !/<Link[\s>]/.test(buttonSource),
    );
    expectTrue(
      'WaitlistAutoJoin.tsx renders no <a>/<Link> either',
      !/<a[\s>]/.test(autoJoinSource) && !/<Link[\s>]/.test(autoJoinSource),
    );
    expectTrue(
      'WaitlistButton is rendered as a sibling overlay on /map, never inside the card\'s own PendingCardLink',
      /<\/PendingCardLink>[\s\S]*?<span className="absolute bottom-3 right-3">[\s\S]*?Waitlist(Button|AutoJoin)/.test(
        mapPageSource,
      ) || !/PendingCardLink/.test(mapPageSource),
    );

    expectTrue('exact copy: "Notify me"', buttonSource.includes('Notify me'));
    expectTrue(
      'exact copy: "You’re on the list" (JSX may spell the apostrophe as &rsquo;)',
      buttonSource.includes('You’re on the list') || buttonSource.includes('You&rsquo;re on the list'),
    );
    expectTrue(
      'exact copy: "We’ll email you once when <name> Map launches."',
      /We(’|&rsquo;)ll email you once when \{name\} Map launches\./.test(buttonSource),
    );
    expectTrue('exact copy: "Leave list"', buttonSource.includes('Leave list'));
    const errorSourceFiles = [buttonSource, readFileSync(join(WEB_ROOT, 'src', 'features', 'billing', 'use-waitlist-action.ts'), 'utf8')];
    expectTrue(
      'exact copy: error state reads "Couldn’t save that — try again."',
      errorSourceFiles.some(
        (src) =>
          src.includes("Couldn't save that — try again.") ||
          src.includes('Couldn’t save that — try again.'),
      ),
    );
    expectTrue(
      'no marketing-consent/newsletter copy was introduced (not part of this task)',
      !/newsletter|marketing consent/i.test(buttonSource) && !/newsletter|marketing consent/i.test(autoJoinSource),
    );
  }

  console.log('\n6. Carry-over (TASK_97) B — a signed-out visitor on /map?notify= triggers no request/redirect\n');
  {
    const mapPageSource = readFileSync(join(WEB_ROOT, 'src', 'app', 'map', 'page.tsx'), 'utf8');
    expectTrue(
      "ComingSoonCard only targets auto-join when the viewer is signed in (`autoJoinSlug && signedIn`)",
      /isAutoJoinTarget\s*=\s*edition\.slug\s*===\s*autoJoinSlug\s*&&\s*signedIn/.test(mapPageSource),
    );
    expectTrue(
      'EditionCard forwards `signedIn` down to ComingSoonCard (not just read, actually passed through)',
      /<ComingSoonCard[^>]*\bsignedIn=\{signedIn\}/.test(mapPageSource),
    );
    expectTrue(
      'MapPage passes the viewer\'s own `signedIn` into EditionCard — not a hardcoded value',
      /<EditionCard[^>]*\bsignedIn=\{signedIn\}/.test(mapPageSource),
    );
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\n──────────────────────────────────────────────');
  console.log(`Total checks: ${results.length}   Passed: ${results.length - failed.length}   Failed: ${failed.length}`);
  if (failed.length) {
    console.log('\nFailing checks:');
    for (const f of failed) console.log(`  - ${f.name}`);
    console.log('\n\x1b[31mVERIFICATION FAILED\x1b[0m\n');
    process.exit(1);
  }
  console.log('\n\x1b[32mVERIFICATION PASSED — web waiting list (TASK_96).\x1b[0m\n');
}

if (!existsSync(join(WEB_ROOT, 'src'))) {
  throw new Error(`Could not find apps/web/src from ${WEB_ROOT}`);
}

main();
