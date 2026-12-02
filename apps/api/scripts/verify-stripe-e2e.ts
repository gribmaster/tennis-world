/* eslint-disable no-console */
//
// TASK_87 — Stripe TEST-MODE end-to-end smoke (OPT-IN, HYBRID: real Stripe API + signed
// synthetic webhook). Rewritten from the old Feature-68 subscription-plan harness for the
// one-time per-edition/bundle purchase model. This is the ONE harness that drives the
// whole payment loop against a LIVE Stripe TEST-MODE account and the real API in a
// single run — it exercises the "all editions" BUNDLE purchase (needs only the
// already-documented `ALL_EDITIONS_PRICE_CENTS` + `STRIPE_PRICE_ALL_EDITIONS` env, no new
// var), since that avoids requiring an operator to first paste a real per-edition Price id
// into the admin app before this script can run.
//
// ── WHAT IS REAL vs SYNTHETIC (read this — the honesty rule) ────────────────────────────
//   REAL Stripe test-mode API calls (prove BillingService's actual Stripe integration):
//     • POST /v1/billing/checkout → the API calls stripe.checkout.sessions.create AND
//       stripe.customers.create for real; we assert the returned `url` is a genuine hosted
//       checkout.stripe.com URL and that a real `cus_…` was persisted on the User row.
//     • A second checkout proves the SAME real customer is reused.
//       (`POST /v1/billing/portal` was REMOVED in TASK_87B — no portal scenario here.)
//     • We retrieve the created Checkout Session back from Stripe (a real call) to read
//       its REAL `payment_intent` — for `mode: 'payment'` Stripe allocates the
//       PaymentIntent immediately at session-creation time (unlike a subscription), so
//       this id is real with no synthetic substitute needed.
//
//   SYNTHETIC (but SIGNED with the real webhook secret) fulfillment:
//     • Stripe test mode NEVER delivers `checkout.session.completed` without a browser + a
//       test card entered on the hosted page (or the Stripe CLI `stripe trigger`), so this
//       harness cannot receive a real completion event unattended. Instead it hand-builds
//       a `checkout.session.completed` event carrying the REAL session/customer/payment-
//       intent ids from the real session above, signs it with
//       `stripe.webhooks.generateTestHeaderString` (the exact HMAC the API's
//       `constructEvent` verifies), and POSTs it to the real `POST /v1/webhooks/stripe`.
//       This is a HYBRID: real Stripe checkout objects + a signed synthetic delivery.
//
// After the signed fulfillment we assert the DOWNSTREAM PRODUCT behavior, all real:
//     • an active lifetime_unlock (all-editions) Entitlement exists, anchored on the
//       real PaymentIntent id,
//     • /v1/me flips 'free' → 'lifetime' with `ownsAllEditions: true`,
//     • a signed synthetic `charge.refunded` (same PaymentIntent) revokes it →
//       /v1/me 'free' again,
//     • NO provider id (cus_/sub_/pi_/cs_) leaks in any /v1/me response.
//
// Optionally (WEB_APP_URL set + Next running) we fetch /billing/return and assert the page
// RENDERS (a structural 200 + shell copy) — same limitation note as before (no Playwright,
// so the client-side poll itself isn't driven).
//
// ── OPT-IN / CI SAFETY ────────────────────────────────────────────────────────────────
// Required env for a real run:
//     STRIPE_SECRET_KEY=sk_test_…        (a TEST key; a live key is refused, see below)
//     STRIPE_WEBHOOK_SECRET=whsec_…      (the SAME value the running API is configured with)
//     ALL_EDITIONS_PRICE_CENTS=…         (any positive integer; the bundle's display price)
//     STRIPE_PRICE_ALL_EDITIONS=price_…  (a REAL Stripe TEST-mode one-time Price id)
//     NEXT_PUBLIC_API_BASE_URL / API base (defaults to http://127.0.0.1:18001/v1)
//     DATABASE_URL                        (to seed the user + a second live Edition fixture)
// Optional:
//     WEB_APP_URL / NEXT base            (enables the structural /billing/return render check)
//
// Gate:
//   • RUN_STRIPE_E2E unset (or !=1) AND any required Stripe env missing → SKIP cleanly, exit 0.
//   • RUN_STRIPE_E2E=1 AND any required env missing → FAIL clearly (exit 1).
//   • Any Stripe env present (even without RUN_STRIPE_E2E) → run the real thing.
//
// SAFETY: refuses an `sk_live_…` key outright (this creates real Stripe objects; it must only
// ever touch a TEST account). Never logs a secret. The API under test MUST run with the SAME
// STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET + ALL_EDITIONS_PRICE_CENTS + STRIPE_PRICE_ALL_EDITIONS.
//
// CLEANUP: every user/entitlement/token/event is namespaced (`f68-…@tennis.test`, event ids
// `evt_f68_…`, a synthetic Edition `f68-edition-live`). Deleted at the end + defensively at
// the start. The REAL Stripe TEST customers + checkout sessions this creates are left in
// the test account (disposable test data) — deleting them is out of scope.

import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';

const prisma = new PrismaClient();

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

const SECRET_KEY = process.env.STRIPE_SECRET_KEY?.trim() ?? '';
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? '';
const BUNDLE_PRICE_CENTS = process.env.ALL_EDITIONS_PRICE_CENTS?.trim() ?? '';
const BUNDLE_PRICE_ID = process.env.STRIPE_PRICE_ALL_EDITIONS?.trim() ?? '';
const WEB_APP_URL =
  process.env.WEB_APP_URL?.trim() || process.env.NEXT_APP_URL?.trim() || '';
const FORCE = process.env.RUN_STRIPE_E2E === '1';

const EMAIL_PREFIX = 'f68-';
const EMAIL_DOMAIN = '@tennis.test';
const FIXTURE_EDITION_SLUG = 'f68-edition-live';

// ── Tiny assertion harness (matches verify-stripe-webhook / verify-billing-checkout) ──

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

/** SHA-256 hex — mirrors AuthService.sha256 (must stay in lockstep with the API). */
function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Recursively collect every string VALUE in a payload (for provider-id leak scans). */
function collectStringValues(value: unknown, acc: string[] = []): string[] {
  if (typeof value === 'string') acc.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStringValues(v, acc);
  else if (value && typeof value === 'object')
    for (const v of Object.values(value as Record<string, unknown>))
      collectStringValues(v, acc);
  return acc;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ── Stripe client (REAL test-mode calls) + synthetic signing ────────────────────────

const stripe = new Stripe(SECRET_KEY || 'sk_test_dummy');

/** Wrap an event `type` + `object` into a minimal Stripe.Event envelope with a namespaced id. */
function makeEvent(type: string, object: Record<string, unknown>): Record<string, unknown> {
  return {
    id: `evt_f68_${randomBytes(8).toString('hex')}`,
    object: 'event',
    type,
    api_version: null,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object },
  };
}

/** Serialize + sign an event with the REAL webhook secret and POST it to the webhook. */
async function postSignedWebhook(
  event: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  const payload = JSON.stringify(event);
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  const res = await fetch(`${API_BASE}/webhooks/stripe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': sig },
    body: payload,
  });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

// ── Token minting: insert a MagicLinkToken, exchange it via the REAL verify endpoint ──

async function seedUserAndSignIn(email: string): Promise<{ userId: string; token: string }> {
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, authProvider: 'magic' },
    update: {},
    select: { id: true },
  });

  const rawToken = randomBytes(32).toString('hex');
  await prisma.magicLinkToken.create({
    data: {
      email,
      tokenHash: sha256(rawToken),
      expiresAt: new Date(Date.now() + 15 * 60_000),
    },
  });

  const res = await fetch(`${API_BASE}/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ token: rawToken }),
  });
  if (!res.ok) {
    throw new Error(`POST /auth/verify → ${res.status}\n${await res.text().catch(() => '')}`);
  }
  const session = (await res.json()) as { accessToken?: string };
  if (!session.accessToken) throw new Error('verify returned no accessToken');
  return { userId: user.id, token: session.accessToken };
}

/** POST a billing endpoint (authed). Returns status + parsed body. */
async function postBilling(
  path: string,
  token: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      authorization: `Bearer ${token}`,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

async function getMe(token: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API_BASE}/me`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

function assertUrlDto(name: string, body: unknown): void {
  const dto = body as Record<string, unknown> | undefined;
  const keys = Object.keys(dto ?? {}).sort();
  expectTrue(
    `${name}: body is exactly { url }`,
    JSON.stringify(keys) === JSON.stringify(['url']),
    `keys: ${keys.join(', ')}`,
  );
  expectTrue(
    `${name}: url is a stripe.com https URL`,
    typeof dto?.url === 'string' &&
      /^https:\/\/[a-z0-9.-]*stripe\.com/i.test(dto.url as string),
    `url: ${String(dto?.url)}`,
  );
  const leaked = collectStringValues(dto).filter((s) => /^(cus_|sub_|pi_|cs_)/.test(s));
  expectTrue(
    `${name}: no provider-id values (cus_/sub_/pi_/cs_)`,
    leaked.length === 0,
    `leaked: ${leaked.join(', ')}`,
  );
}

function assertNoProviderLeak(name: string, body: unknown): void {
  const leaked = collectStringValues(body).filter((s) =>
    /^(cus_|sub_|pi_|cs_|whsec_|sk_)/.test(s),
  );
  expectTrue(
    `${name}: no provider-id/secret values leaked`,
    leaked.length === 0,
    `leaked: ${leaked.join(', ')}`,
  );
}

// ── Fixtures ────────────────────────────────────────────────────────────────────────

/** A second `live` Edition so the bundle's "≥2 live editions" gate is satisfied without
 *  requiring the operator to change the real seeded Europe row. Price-less — the bundle's
 *  OWN price (ALL_EDITIONS_PRICE_CENTS/STRIPE_PRICE_ALL_EDITIONS) is what's actually used. */
async function ensureSecondLiveEdition(): Promise<void> {
  await prisma.edition.upsert({
    where: { slug: FIXTURE_EDITION_SLUG },
    create: { slug: FIXTURE_EDITION_SLUG, name: 'F68 Live Edition', status: 'live', sortOrder: 9000 },
    update: { status: 'live' },
  });
}

// ── Cleanup ─────────────────────────────────────────────────────────────────────────

async function cleanup(): Promise<void> {
  const users = await prisma.user.findMany({
    where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } },
    select: { id: true, email: true },
  });
  const ids = users.map((u) => u.id);
  const emails = users.map((u) => u.email);
  if (ids.length) {
    await prisma.entitlement.deleteMany({ where: { userId: { in: ids } } });
    await prisma.savedCourt.deleteMany({ where: { userId: { in: ids } } });
    await prisma.consultationRequest.deleteMany({ where: { userId: { in: ids } } });
  }
  await prisma.magicLinkToken.deleteMany({
    where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } },
  });
  if (emails.length) await prisma.user.deleteMany({ where: { email: { in: emails } } });
  await prisma.processedWebhookEvent.deleteMany({ where: { id: { startsWith: 'evt_f68_' } } });
  await prisma.edition.deleteMany({ where: { slug: FIXTURE_EDITION_SLUG } });
}

async function preflight(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/courts`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`GET /courts → ${res.status}`);
  } catch (err) {
    console.error('\n\x1b[31mCannot reach the API for verification.\x1b[0m');
    console.error(`  Tried: ${API_BASE}/courts`);
    console.error(`  Reason: ${describeError(err)}\n`);
    console.error('  Start the dependencies first (with the SAME Stripe test env):');
    console.error('    pnpm db:up && pnpm --filter @tennis/api db:seed');
    console.error('    pnpm --filter @tennis/api dev    # (or: node apps/api/dist/main.js)\n');
    process.exit(2);
  }
}

// ── Env gate ────────────────────────────────────────────────────────────────────────

/** Return the list of MISSING required env vars for a real run. */
function missingRequiredEnv(): string[] {
  const missing: string[] = [];
  if (!SECRET_KEY) missing.push('STRIPE_SECRET_KEY');
  if (!WEBHOOK_SECRET) missing.push('STRIPE_WEBHOOK_SECRET');
  if (!BUNDLE_PRICE_CENTS) missing.push('ALL_EDITIONS_PRICE_CENTS');
  if (!BUNDLE_PRICE_ID) missing.push('STRIPE_PRICE_ALL_EDITIONS');
  return missing;
}

async function main(): Promise<void> {
  console.log('TASK_87 — Stripe test-mode E2E smoke (hybrid: real Stripe API + signed webhook)');
  console.log(`API base: ${API_BASE}`);
  console.log('Purchase under test: the all-editions bundle\n');

  const missing = missingRequiredEnv();
  const anyStripeEnv = Boolean(SECRET_KEY || WEBHOOK_SECRET || BUNDLE_PRICE_ID);

  if (missing.length > 0) {
    if (FORCE) {
      console.error(
        `\x1b[31mRUN_STRIPE_E2E=1 but required Stripe env is missing:\x1b[0m ${missing.join(', ')}\n` +
          '  This flag DEMANDS a real Stripe test-mode run — refusing to skip. Provide:\n' +
          '    STRIPE_SECRET_KEY=sk_test_…  STRIPE_WEBHOOK_SECRET=whsec_…\n' +
          '    ALL_EDITIONS_PRICE_CENTS=9900  STRIPE_PRICE_ALL_EDITIONS=price_…\n' +
          '  (and run the API with the SAME values).\n',
      );
      process.exit(1);
    }
    console.log(
      '\x1b[33mSKIPPED\x1b[0m — this OPT-IN E2E smoke needs live Stripe TEST-MODE config:\n' +
        `          missing: ${missing.join(', ')}\n` +
        (anyStripeEnv
          ? '          (some Stripe env is set, but not all of the above — supply the rest.)\n'
          : '') +
        '          Set them (+ run the API with the SAME values), or set\n' +
        '          RUN_STRIPE_E2E=1 to force a hard failure when they are absent. Exiting 0.\n',
    );
    process.exit(0);
  }

  if (SECRET_KEY.startsWith('sk_live_')) {
    console.error(
      '\x1b[31mRefusing to run against a LIVE Stripe key (sk_live_…).\x1b[0m\n' +
        '  This smoke creates real customers + checkout sessions and posts synthetic events;\n' +
        '  it must ONLY ever touch a Stripe TEST account. Use an sk_test_… key.\n',
    );
    process.exit(1);
  }

  await preflight();
  await cleanup();
  await ensureSecondLiveEdition();

  console.log('Scenarios (REAL Stripe test-mode API + signed synthetic webhook)');

  const email = `${EMAIL_PREFIX}buyer${EMAIL_DOMAIN}`;
  const { userId, token } = await seedUserAndSignIn(email);

  // ── 1. REAL checkout (bundle) → hosted url + real customer persisted ────────────────
  let firstCustomerId: string | null = null;
  let checkoutUrl: string | null = null;
  {
    const { status, body } = await postBilling('/billing/checkout', token, { edition: 'all' });
    expectTrue(
      '1 bundle checkout → 201 (real Stripe checkout.sessions.create, mode=payment)',
      status === 201,
      `got ${status}: ${JSON.stringify(body)}`,
    );
    assertUrlDto('1 bundle checkout', body);
    checkoutUrl = (body as { url?: string } | undefined)?.url ?? null;

    const afterFirst = await prisma.user.findUnique({
      where: { email },
      select: { stripeCustomerId: true },
    });
    firstCustomerId = afterFirst?.stripeCustomerId ?? null;
    expectTrue(
      '1 real Stripe customer persisted (cus_…)',
      typeof firstCustomerId === 'string' && firstCustomerId.startsWith('cus_'),
      `stripeCustomerId: ${String(firstCustomerId)}`,
    );
  }

  // ── 2. Second checkout reuses the SAME real customer (a fresh real session each time,
  //      since the first is still `open` — Stripe does not dedupe Checkout Sessions).
  {
    // A real purchase of the SAME target twice isn't an eligibility error (the bundle
    // isn't owned until the webhook grants it), so this is just another real session.
    const { status } = await postBilling('/billing/checkout', token, { edition: 'all' });
    expectTrue('2 second checkout → 201', status === 201, `got ${status}`);
    const afterSecond = await prisma.user.findUnique({
      where: { email },
      select: { stripeCustomerId: true },
    });
    expectTrue(
      '2 second checkout reuses the same real customer',
      afterSecond?.stripeCustomerId === firstCustomerId,
      `first=${String(firstCustomerId)} second=${String(afterSecond?.stripeCustomerId)}`,
    );
  }

  // ── 3. Pre-fulfillment: /v1/me is still 'free' (checkout ≠ fulfillment) ─────────────
  {
    const { status, body } = await getMe(token);
    const membership = (body as { membership?: string } | undefined)?.membership;
    expectTrue('3 /v1/me → 200', status === 200, `got ${status}`);
    expectTrue(
      "3 /v1/me is still 'free' before webhook fulfillment",
      membership === 'free',
      `membership: ${String(membership)}`,
    );
  }

  // ── 4. Retrieve the REAL checkout session from Stripe → its REAL payment_intent.
  //      For mode='payment', Stripe allocates the PaymentIntent immediately at session
  //      creation — no synthetic substitute needed (unlike a subscription's sub id).
  const realCustomerId = firstCustomerId as string;
  const realSessionId = extractSessionId(checkoutUrl);
  let realPaymentIntentId: string | null = null;
  if (realSessionId) {
    try {
      const session = await stripe.checkout.sessions.retrieve(realSessionId);
      realPaymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id ?? null;
      expectTrue(
        '4 retrieved the REAL checkout session from Stripe',
        session.id === realSessionId &&
          stringId(session.customer) === realCustomerId &&
          typeof realPaymentIntentId === 'string',
        `session=${session.id} customer=${String(stringId(session.customer))} payment_intent=${String(realPaymentIntentId)}`,
      );
    } catch (err) {
      expectTrue('4 retrieved the REAL checkout session from Stripe', false, describeError(err));
    }
  } else {
    expectTrue(
      '4 retrieved the REAL checkout session from Stripe',
      false,
      `could not parse a cs_… id from the hosted URL (${String(checkoutUrl)})`,
    );
  }
  if (!realSessionId || !realPaymentIntentId) {
    console.error('\n\x1b[31mCannot continue without a real session/payment_intent id.\x1b[0m\n');
    await cleanup();
    summarize();
    return;
  }

  // ── 5. Signed synthetic checkout.session.completed (real ids, paid) → real fulfillment.
  const checkoutEvent = makeEvent('checkout.session.completed', {
    id: realSessionId,
    object: 'checkout.session',
    mode: 'payment',
    payment_status: 'paid',
    customer: realCustomerId,
    client_reference_id: userId,
    payment_intent: realPaymentIntentId,
    metadata: { userId, edition: 'all', editionId: '' },
  });
  {
    const { status } = await postSignedWebhook(checkoutEvent);
    expectTrue(
      '5 signed checkout.session.completed → 200 (real webhook, real signature)',
      status === 200,
      `got ${status}`,
    );
    const ents = await prisma.entitlement.findMany({ where: { userId } });
    expectTrue(
      '5 one active lifetime_unlock (all-editions) entitlement created',
      ents.length === 1 && ents[0]?.kind === 'lifetime_unlock' && ents[0]?.status === 'active' && ents[0]?.editionId === null,
      `ents: ${JSON.stringify(ents.map((e) => ({ k: e.kind, s: e.status, e: e.editionId })))}`,
    );
    expectTrue(
      '5 entitlement anchored on the REAL PaymentIntent id',
      ents[0]?.providerPurchaseId === realPaymentIntentId,
      `providerPurchaseId: ${ents[0]?.providerPurchaseId}`,
    );
  }

  // ── 6. Duplicate signed delivery → still exactly one entitlement (idempotent) ───────
  {
    await postSignedWebhook(checkoutEvent);
    const count = await prisma.entitlement.count({ where: { userId } });
    expectTrue('6 duplicate delivery → still exactly one entitlement', count === 1, `count: ${count}`);
  }

  // ── 7. /v1/me flips to 'lifetime' with ownsAllEditions + no leak ────────────────────
  {
    const { status, body } = await getMe(token);
    const me = body as { membership?: string; ownsAllEditions?: boolean } | undefined;
    expectTrue('7 /v1/me → 200', status === 200, `got ${status}`);
    expectTrue(
      "7 /v1/me flips 'free' → 'lifetime' after fulfillment",
      me?.membership === 'lifetime',
      `membership: ${String(me?.membership)}`,
    );
    expectTrue('7 ownsAllEditions = true', me?.ownsAllEditions === true, `ownsAllEditions: ${String(me?.ownsAllEditions)}`);
    assertNoProviderLeak('7 /v1/me', body);
  }

  // ── 8. Signed REAL charge.refunded (same PaymentIntent) → revoke; /v1/me 'free' ─────
  {
    const refundEvent = makeEvent('charge.refunded', {
      id: `ch_f68_${randomBytes(6).toString('hex')}`,
      object: 'charge',
      payment_intent: realPaymentIntentId,
      customer: realCustomerId,
      refunded: true,
    });
    const { status } = await postSignedWebhook(refundEvent);
    expectTrue('8 signed charge.refunded → 200', status === 200, `got ${status}`);

    const ent = await prisma.entitlement.findFirst({ where: { userId } });
    expectTrue('8 entitlement revoked (status=refunded)', ent?.status === 'refunded', `status: ${ent?.status}`);

    const me = await getMe(token);
    const membership = (me.body as { membership?: string } | undefined)?.membership;
    expectTrue("8 /v1/me is 'free' again after refund", membership === 'free', `membership: ${String(membership)}`);
  }

  // ── 9. Optional: /billing/return renders (structural; needs Next running) ──────────
  console.log('\nOptional web /billing/return render check');
  if (!WEB_APP_URL) {
    skip(
      'GET /billing/return renders (structural)',
      'set WEB_APP_URL (or NEXT_APP_URL) to the running Next origin to run this.',
    );
  } else {
    try {
      const res = await fetch(`${WEB_APP_URL.replace(/\/$/, '')}/billing/return`, {
        headers: { accept: 'text/html' },
      });
      const html = await res.text().catch(() => '');
      expectTrue(
        'GET /billing/return → 200 and renders the confirming shell',
        res.ok && /Confirming your membership/i.test(html),
        `status ${res.status}; shell copy ${/Confirming your membership/i.test(html) ? 'present' : 'absent'}`,
      );
    } catch (err) {
      skip('GET /billing/return renders (structural)', `Next not reachable: ${describeError(err)}`);
    }
  }

  await cleanup();
  summarize();
}

// ── Small pure helpers ────────────────────────────────────────────────────────────────

/** A Stripe field is often `string | { id } | null`. Normalize to the id string or null. */
function stringId(value: string | { id?: string } | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  return typeof value.id === 'string' ? value.id : null;
}

/** Extract a `cs_…` Checkout Session id from a hosted checkout URL, or null. */
function extractSessionId(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/cs_(test|live)_[A-Za-z0-9]+/);
  return m ? m[0] : null;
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
    '\n\x1b[32mVERIFICATION PASSED — real Stripe test-mode bundle checkout/customer ' +
      '(mode=payment) + signed-webhook fulfillment, /v1/me flip, and refund revocation all ' +
      'hold (hybrid: real Stripe API objects + signed synthetic delivery).\x1b[0m\n',
  );
  if (skipped) {
    console.log(
      `\x1b[33mNote:\x1b[0m ${skipped} optional check(s) skipped (e.g. WEB_APP_URL unset). Not a failure.\n`,
    );
  }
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
