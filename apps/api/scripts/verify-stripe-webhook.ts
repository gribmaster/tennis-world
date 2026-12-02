/* eslint-disable no-console */
//
// TASK_87 — one-time-purchase webhook fulfillment verification (OPT-IN,
// SYNTHETIC-SIGNATURE). Rewritten from the old Feature-66/71 subscription harness.
//
// WHAT THIS IS (and is NOT):
// This harness exercises `POST /v1/webhooks/stripe` end-to-end through the REAL endpoint,
// using SYNTHETIC Stripe event payloads it signs itself with
// `stripe.webhooks.generateTestHeaderString(payload, secret)` — the same HMAC scheme the
// API verifies with `stripe.webhooks.constructEvent`. It proves the SIGNATURE +
// IDEMPOTENCY + FULFILLMENT paths for the one-time per-edition/bundle purchase model:
// unsigned→400, bad-sig→400, unsupported→200 recorded, duplicate→200 once,
// checkout→edition_unlock grant, bundle checkout→lifetime_unlock (all-access) grant,
// async payment success/failure, a DB price change between checkout and webhook not
// mattering, malformed metadata → no-op, refund/dispute→revoke, and that every REMOVED
// subscription event type (`invoice.paid`, `customer.subscription.*`) is now a harmless
// 200 no-op.
//
// It is NOT a full Stripe API event delivery: the payloads are hand-built (not fetched
// from Stripe), so no live Stripe account/network is touched — a FAKE test key (any
// `sk_test_…` string) + a chosen `STRIPE_WEBHOOK_SECRET` are enough.
//
// ── OPT-IN / CI SAFETY ────────────────────────────────────────────────────────────────
// NOT in the required CI gate. Two modes:
//   A. STRIPE_WEBHOOK_SECRET unset → SKIP cleanly, exit 0. Also skips if
//      STRIPE_SECRET_KEY is unset (the API's webhook returns 500 "not configured").
//   B. STRIPE_WEBHOOK_SECRET (+ STRIPE_SECRET_KEY) set AND matching the running API's
//      env → the full synthetic-signature run below.
//
// Run:
//   # apps/api/.env (fake values are fine for THIS harness):
//   STRIPE_SECRET_KEY=sk_test_dummy
//   STRIPE_WEBHOOK_SECRET=whsec_dummy_choose_any
//   pnpm db:up && pnpm --filter @tennis/api prisma:migrate:deploy && pnpm --filter @tennis/api db:seed
//   pnpm --filter @tennis/api dev            # API on :18001 (loads the same .env)
//   DATABASE_URL=… NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:18001/v1 \
//     STRIPE_SECRET_KEY=sk_test_dummy STRIPE_WEBHOOK_SECRET=whsec_dummy_choose_any \
//     pnpm --filter @tennis/api verify:stripe-webhook
//
// Optionally set `ALL_EDITIONS_PRICE_CENTS` + `STRIPE_PRICE_ALL_EDITIONS` (any values —
// no live Stripe call is made) to additionally exercise the bundle grant scenario.
//
// Scenarios:
//   A. unsigned webhook                                → 400
//   B. bad-signature webhook                            → 400
//   C. unsupported signed event                         → 200 AND a ProcessedWebhookEvent row
//   D. duplicate signed event                           → 200 both times AND exactly ONE row
//   E. checkout.session.completed (mode=payment, paid, edition=<slug>) → ONE active
//      edition_unlock entitlement, editionId = the real seeded Europe edition
//   F. duplicate checkout event (same id) + a distinct event for the SAME PaymentIntent
//      → still exactly ONE entitlement row (idempotent upsert)
//   G. /v1/me flips 'free' → 'lifetime'; ownedEditionSlugs=['europe'], ownsAllEditions=false
//   H. exact-location for a REAL premium Europe court flips 403 → 200
//   I. a price change on the Edition row AFTER checkout (before the webhook fires) does
//      NOT change what's granted — the webhook reads session.metadata, never the row
//   I2. (TASK_87B) the edition ALSO switched to `coming_soon` (status + price both
//      changed) between checkout and webhook → still granted (a fresh purchase)
//   J. payment_status='unpaid' at .completed → no grant; a later
//      checkout.session.async_payment_succeeded (same session) → grants
//   K. checkout.session.async_payment_failed                    → 200, no grant
//   L. missing metadata.edition / missing metadata.editionId for a non-'all' edition →
//      200, nothing created
//   L2. (TASK_87B) metadata.editionId does not resolve to any real Edition → 200,
//      nothing created, event still recorded, and a duplicate delivery stays a no-op
//   L3. (TASK_87B) metadata.editionId resolves to a real Edition whose CURRENT slug
//      does not match metadata.edition (stale/forged pairing) → 200, nothing created
//   M. unresolvable user (bad client_reference_id + unknown customer) → 200, nothing created
//   N. bundle checkout (edition='all') → lifetime_unlock, editionId=null;
//      ownsAllEditions=true after
//   O. charge.refunded on the edition_unlock purchase → revoked; exact-location for the
//      premium Europe court goes back to 403; the bundle entitlement (N) is UNAFFECTED
//   P. charge.dispute.created on the bundle purchase → revoked (status=revoked); /v1/me
//      is 'free' again
//   Q. removed subscription events (`customer.subscription.updated`, `invoice.paid`) →
//      200, no entitlement created (`rg` in CLAUDE.md's report proves no handler exists)
//
// CLEANUP: every user/entitlement/token/event this script creates is namespaced
// (`f66-…@tennis.test`, customer `cus_f66_…`, purchase ids `pi_f66_…`, event ids
// `evt_f66_…`, edition slug `f66-edition-…`). Deleted at the end (and defensively at the
// start). No Stripe test data is created (no outbound Stripe calls in these flows).

import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';

const prisma = new PrismaClient();

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? '';
const SECRET_KEY = process.env.STRIPE_SECRET_KEY?.trim() ?? '';

const EMAIL_PREFIX = 'f66-';
const EMAIL_DOMAIN = '@tennis.test';
const EUROPE_EDITION_ID = 'edition_europe';
const EUROPE_EDITION_SLUG = 'europe';

// ── Tiny assertion harness (matches verify-exact-location / verify-billing-checkout) ──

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

// ── Synthetic Stripe event signing ────────────────────────────────────────────────

// A Stripe client is only needed for its static `webhooks.generateTestHeaderString` — the
// same HMAC the API's `constructEvent` verifies. No network call is made here.
const stripe = new Stripe(SECRET_KEY || 'sk_test_dummy');

/** Wrap an event `type` + `object` into a minimal Stripe.Event envelope with a namespaced id. */
function makeEvent(type: string, object: Record<string, unknown>): Record<string, unknown> {
  return {
    id: `evt_f66_${randomBytes(8).toString('hex')}`,
    object: 'event',
    type,
    api_version: null,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object },
  };
}

/** A paid, mode='payment' checkout.session object for a specific edition purchase. */
function makeEditionCheckoutSession(opts: {
  id: string;
  customerId: string;
  userId: string;
  editionSlug: string;
  editionId: string;
  paymentIntentId: string;
  paymentStatus?: string;
}): Record<string, unknown> {
  return {
    id: opts.id,
    object: 'checkout.session',
    mode: 'payment',
    payment_status: opts.paymentStatus ?? 'paid',
    customer: opts.customerId,
    client_reference_id: opts.userId,
    payment_intent: opts.paymentIntentId,
    metadata: { userId: opts.userId, edition: opts.editionSlug, editionId: opts.editionId },
  };
}

/** Serialize + sign an event and POST it to the webhook. Returns status + parsed body. */
async function postWebhook(
  event: Record<string, unknown>,
  opts: { signed: boolean; badSignature?: boolean } = { signed: true },
): Promise<{ status: number; body: unknown }> {
  const payload = JSON.stringify(event);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.signed) {
    const sig = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: opts.badSignature ? `${WEBHOOK_SECRET}_tampered` : WEBHOOK_SECRET,
    });
    headers['stripe-signature'] = sig;
  }
  const res = await fetch(`${API_BASE}/webhooks/stripe`, {
    method: 'POST',
    headers,
    body: payload,
  });
  const body = await res.json().catch(() => undefined);
  return { status: res.status, body };
}

// ── Fixture builders ───────────────────────────────────────────────────────────────

/** Create the test user with a known stripeCustomerId; return { userId, customerId }. */
async function seedUser(email: string): Promise<{ userId: string; customerId: string }> {
  const customerId = `cus_f66_${randomBytes(6).toString('hex')}`;
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, authProvider: 'magic', stripeCustomerId: customerId },
    update: { stripeCustomerId: customerId },
    select: { id: true },
  });
  return { userId: user.id, customerId };
}

/** Mint a real bearer token for the user via the production `/v1/auth/verify` path. */
async function signIn(email: string): Promise<string> {
  const rawToken = randomBytes(32).toString('hex');
  await prisma.magicLinkToken.create({
    data: { email, tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() + 15 * 60_000) },
  });
  const res = await fetch(`${API_BASE}/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ token: rawToken }),
  });
  if (!res.ok) throw new Error(`POST /auth/verify → ${res.status}\n${await res.text().catch(() => '')}`);
  const session = (await res.json()) as { accessToken?: string };
  if (!session.accessToken) throw new Error(`verify returned no accessToken`);
  return session.accessToken;
}

async function getMe(token: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API_BASE}/me`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

async function getExactLocation(token: string, slug: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API_BASE}/me/courts/${encodeURIComponent(slug)}/exact-location`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

function assertNoProviderLeak(name: string, body: unknown): void {
  const leaked = collectStringValues(body).filter((s) => /^(cus_|sub_|pi_|cs_|whsec_|sk_)/.test(s));
  expectTrue(`${name}: no provider-id/secret values leaked`, leaked.length === 0, `leaked: ${leaked.join(', ')}`);
}

/** A real, published, PREMIUM (isLocked) court under the real seeded Europe edition. */
async function findPremiumEuropeCourtSlug(): Promise<string> {
  const court = await prisma.court.findFirst({
    where: { status: 'published', isLocked: true, country: { editionId: EUROPE_EDITION_ID } },
    select: { slug: true },
  });
  if (!court) {
    throw new Error(
      'No premium (isLocked) published court found under edition_europe — is the DB seeded?',
    );
  }
  return court.slug;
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
  // Namespaced webhook-event ledger rows (evt_f66_…).
  await prisma.processedWebhookEvent.deleteMany({ where: { id: { startsWith: 'evt_f66_' } } });
}

async function preflight(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/courts`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`GET /courts → ${res.status}`);
  } catch (err) {
    console.error('\n\x1b[31mCannot reach the API for verification.\x1b[0m');
    console.error(`  Tried: ${API_BASE}/courts`);
    console.error(`  Reason: ${describeError(err)}\n`);
    console.error('  Start the dependencies first (with the SAME Stripe env):');
    console.error('    pnpm db:up && pnpm --filter @tennis/api db:seed');
    console.error('    pnpm --filter @tennis/api dev    # (or: node apps/api/dist/main.js)\n');
    process.exit(2);
  }
}

async function main(): Promise<void> {
  console.log('TASK_87 — Stripe webhook fulfillment verification (one-time purchases, synthetic signature)');
  console.log(`API base: ${API_BASE}\n`);

  // OPT-IN GATE (mode A): no webhook secret (or no secret key) → skip cleanly, exit 0.
  if (!WEBHOOK_SECRET || !SECRET_KEY) {
    console.log(
      '\x1b[33mSKIPPED\x1b[0m — STRIPE_WEBHOOK_SECRET and/or STRIPE_SECRET_KEY not set.\n' +
        '          This harness is opt-in and needs both (the same values the API runs with)\n' +
        '          to sign + verify synthetic events. It does NOT hit the live Stripe API, so\n' +
        '          fake test values are fine (see the header). Exiting 0 (not a failure).\n',
    );
    process.exit(0);
  }

  await preflight();
  await cleanup();

  console.log('Scenarios');

  const email = `${EMAIL_PREFIX}buyer${EMAIL_DOMAIN}`;
  const { userId, customerId } = await seedUser(email);
  const token = await signIn(email);
  const premiumEuropeCourtSlug = await findPremiumEuropeCourtSlug();

  // A. unsigned → 400.
  {
    const { status } = await postWebhook(makeEvent('checkout.session.completed', {}), { signed: false });
    expectTrue('A unsigned webhook → 400', status === 400, `got ${status}`);
  }

  // B. bad signature → 400.
  {
    const { status } = await postWebhook(
      makeEvent('checkout.session.completed', {}),
      { signed: true, badSignature: true },
    );
    expectTrue('B bad-signature webhook → 400', status === 400, `got ${status}`);
  }

  // C. unsupported signed event → 200 AND recorded.
  {
    const evt = makeEvent('customer.updated', { id: customerId, object: 'customer' });
    const { status } = await postWebhook(evt);
    expectTrue('C unsupported event → 200', status === 200, `got ${status}`);
    const recorded = await prisma.processedWebhookEvent.findUnique({ where: { id: evt.id as string } });
    expectTrue('C unsupported event recorded in ProcessedWebhookEvent', recorded !== null);
  }

  // D. duplicate signed event → 200 both times, exactly one ProcessedWebhookEvent.
  {
    const evt = makeEvent('customer.updated', { id: customerId, object: 'customer' });
    const first = await postWebhook(evt);
    const second = await postWebhook(evt);
    expectTrue('D duplicate event → 200 both', first.status === 200 && second.status === 200, `${first.status}/${second.status}`);
    const count = await prisma.processedWebhookEvent.count({ where: { id: evt.id as string } });
    expectTrue('D duplicate event recorded exactly once', count === 1, `count: ${count}`);
  }

  // E. checkout.session.completed (edition purchase, paid) → one active edition_unlock.
  const editionPurchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
  const editionSessionId = `cs_f66_${randomBytes(6).toString('hex')}`;
  const editionCheckoutEvent = makeEvent(
    'checkout.session.completed',
    makeEditionCheckoutSession({
      id: editionSessionId,
      customerId,
      userId,
      editionSlug: EUROPE_EDITION_SLUG,
      editionId: EUROPE_EDITION_ID,
      paymentIntentId: editionPurchaseId,
    }),
  );
  {
    const { status } = await postWebhook(editionCheckoutEvent);
    expectTrue('E checkout.session.completed → 200', status === 200, `got ${status}`);
    const ents = await prisma.entitlement.findMany({ where: { userId } });
    expectTrue(
      'E one active edition_unlock entitlement created',
      ents.length === 1 && ents[0]?.kind === 'edition_unlock' && ents[0]?.status === 'active',
      `ents: ${JSON.stringify(ents.map((e) => ({ k: e.kind, s: e.status })))}`,
    );
    expectTrue(
      'E entitlement.editionId = edition_europe',
      ents[0]?.editionId === EUROPE_EDITION_ID,
      `editionId: ${ents[0]?.editionId}`,
    );
    expectTrue('E entitlement anchored on providerPurchaseId', ents[0]?.providerPurchaseId === editionPurchaseId, `providerPurchaseId: ${ents[0]?.providerPurchaseId}`);
  }

  // F. duplicate checkout event → still exactly one entitlement.
  {
    await postWebhook(editionCheckoutEvent);
    const distinct = makeEvent(
      'checkout.session.completed',
      makeEditionCheckoutSession({
        id: editionSessionId,
        customerId,
        userId,
        editionSlug: EUROPE_EDITION_SLUG,
        editionId: EUROPE_EDITION_ID,
        paymentIntentId: editionPurchaseId,
      }),
    );
    await postWebhook(distinct);
    const count = await prisma.entitlement.count({ where: { userId } });
    expectTrue('F duplicate checkout → still exactly one entitlement', count === 1, `count: ${count}`);
  }

  // G. /v1/me flips to 'lifetime' with ownedEditionSlugs=['europe'].
  {
    const { status, body } = await getMe(token);
    const me = body as { membership?: string; ownedEditionSlugs?: string[]; ownsAllEditions?: boolean } | undefined;
    expectTrue('G /v1/me → 200', status === 200, `got ${status}`);
    expectTrue("G /v1/me membership is 'lifetime' after grant", me?.membership === 'lifetime', `membership: ${String(me?.membership)}`);
    expectTrue(
      "G ownedEditionSlugs = ['europe']",
      Array.isArray(me?.ownedEditionSlugs) && me!.ownedEditionSlugs!.includes(EUROPE_EDITION_SLUG),
      `ownedEditionSlugs: ${JSON.stringify(me?.ownedEditionSlugs)}`,
    );
    expectTrue('G ownsAllEditions = false', me?.ownsAllEditions === false, `ownsAllEditions: ${String(me?.ownsAllEditions)}`);
    assertNoProviderLeak('G /v1/me', body);
  }

  // H. exact-location for a real PREMIUM Europe court flips 403 → 200.
  {
    const { status, body } = await getExactLocation(token, premiumEuropeCourtSlug);
    expectTrue('H exact-location → 200 after edition grant', status === 200, `got ${status}`);
    assertNoProviderLeak('H exact-location', body);
  }

  // I. a price change on the Edition row AFTER checkout does not change what was
  //    granted — re-fire the SAME event (simulating a retry after the admin changed the
  //    edition's price) and confirm the grant is unaffected (still edition_unlock/europe).
  {
    const original = await prisma.edition.findUniqueOrThrow({ where: { id: EUROPE_EDITION_ID } });
    await prisma.edition.update({
      where: { id: EUROPE_EDITION_ID },
      data: { priceCents: (original.priceCents ?? 0) + 12345 },
    });
    try {
      const retryEvent = makeEvent(
        'checkout.session.completed',
        makeEditionCheckoutSession({
          id: editionSessionId,
          customerId,
          userId,
          editionSlug: EUROPE_EDITION_SLUG,
          editionId: EUROPE_EDITION_ID,
          paymentIntentId: editionPurchaseId,
        }),
      );
      await postWebhook(retryEvent);
      const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: editionPurchaseId } });
      expectTrue(
        'I price change between checkout and webhook does not change the grant',
        ent?.kind === 'edition_unlock' && ent?.editionId === EUROPE_EDITION_ID && ent?.status === 'active',
        `ent: ${JSON.stringify(ent && { k: ent.kind, e: ent.editionId, s: ent.status })}`,
      );
    } finally {
      await prisma.edition.update({ where: { id: EUROPE_EDITION_ID }, data: { priceCents: original.priceCents } });
    }
  }

  // I2. TASK_87B — an edition switched to `coming_soon` AND re-priced BETWEEN checkout
  //     and webhook delivery is still granted: the webhook verifies existence + slug
  //     identity only, never current status/price (decision 2/4). A DEDICATED user (not
  //     the main `userId`) so this grant doesn't leave a stray active entitlement that
  //     would corrupt the later scenarios' revoke/`/v1/me` assertions for `userId`.
  {
    const i2Email = `${EMAIL_PREFIX}i2${EMAIL_DOMAIN}`;
    const { userId: i2UserId, customerId: i2CustomerId } = await seedUser(i2Email);

    const original = await prisma.edition.findUniqueOrThrow({ where: { id: EUROPE_EDITION_ID } });
    await prisma.edition.update({
      where: { id: EUROPE_EDITION_ID },
      data: { status: 'coming_soon', priceCents: (original.priceCents ?? 0) + 54321 },
    });
    try {
      const purchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
      const evt = makeEvent(
        'checkout.session.completed',
        makeEditionCheckoutSession({
          id: `cs_f66_${randomBytes(6).toString('hex')}`,
          customerId: i2CustomerId,
          userId: i2UserId,
          editionSlug: EUROPE_EDITION_SLUG,
          editionId: EUROPE_EDITION_ID,
          paymentIntentId: purchaseId,
        }),
      );
      const { status } = await postWebhook(evt);
      expectTrue('I2 checkout.session.completed → 200 even while the edition is coming_soon', status === 200, `got ${status}`);
      const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: purchaseId } });
      expectTrue(
        'I2 still granted (status+price change between checkout and webhook does not matter)',
        ent?.kind === 'edition_unlock' && ent?.editionId === EUROPE_EDITION_ID && ent?.status === 'active',
        `ent: ${JSON.stringify(ent && { k: ent.kind, e: ent.editionId, s: ent.status })}`,
      );
    } finally {
      await prisma.edition.update({
        where: { id: EUROPE_EDITION_ID },
        data: { status: original.status, priceCents: original.priceCents },
      });
    }
  }

  // J. payment_status='unpaid' at .completed → no grant; async_payment_succeeded grants.
  const asyncPurchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
  const asyncSessionId = `cs_f66_${randomBytes(6).toString('hex')}`;
  // A second namespaced user so this scenario's grant/no-grant is unambiguous.
  const asyncEmail = `${EMAIL_PREFIX}async${EMAIL_DOMAIN}`;
  const { userId: asyncUserId, customerId: asyncCustomerId } = await seedUser(asyncEmail);
  {
    const unpaidEvent = makeEvent(
      'checkout.session.completed',
      makeEditionCheckoutSession({
        id: asyncSessionId,
        customerId: asyncCustomerId,
        userId: asyncUserId,
        editionSlug: EUROPE_EDITION_SLUG,
        editionId: EUROPE_EDITION_ID,
        paymentIntentId: asyncPurchaseId,
        paymentStatus: 'unpaid',
      }),
    );
    const { status } = await postWebhook(unpaidEvent);
    expectTrue('J unpaid .completed → 200', status === 200, `got ${status}`);
    const countBefore = await prisma.entitlement.count({ where: { userId: asyncUserId } });
    expectTrue('J no grant yet (payment_status unpaid)', countBefore === 0, `count: ${countBefore}`);

    const succeededEvent = makeEvent(
      'checkout.session.async_payment_succeeded',
      makeEditionCheckoutSession({
        id: asyncSessionId,
        customerId: asyncCustomerId,
        userId: asyncUserId,
        editionSlug: EUROPE_EDITION_SLUG,
        editionId: EUROPE_EDITION_ID,
        paymentIntentId: asyncPurchaseId,
      }),
    );
    const succeeded = await postWebhook(succeededEvent);
    expectTrue('J async_payment_succeeded → 200', succeeded.status === 200, `got ${succeeded.status}`);
    const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: asyncPurchaseId } });
    expectTrue(
      'J async_payment_succeeded grants the edition',
      ent?.kind === 'edition_unlock' && ent?.editionId === EUROPE_EDITION_ID && ent?.status === 'active',
      `ent: ${JSON.stringify(ent && { k: ent.kind, e: ent.editionId, s: ent.status })}`,
    );
  }

  // K. async_payment_failed → 200, no grant.
  {
    const failedPurchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
    const failedEvent = makeEvent(
      'checkout.session.async_payment_failed',
      makeEditionCheckoutSession({
        id: `cs_f66_${randomBytes(6).toString('hex')}`,
        customerId: asyncCustomerId,
        userId: asyncUserId,
        editionSlug: EUROPE_EDITION_SLUG,
        editionId: EUROPE_EDITION_ID,
        paymentIntentId: failedPurchaseId,
      }),
    );
    const { status } = await postWebhook(failedEvent);
    expectTrue('K async_payment_failed → 200', status === 200, `got ${status}`);
    const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: failedPurchaseId } });
    expectTrue('K no entitlement created for the failed purchase', ent === null, `ent: ${JSON.stringify(ent)}`);
  }

  // L. malformed metadata → 200, nothing created.
  {
    const noEditionEvent = makeEvent('checkout.session.completed', {
      id: `cs_f66_${randomBytes(6).toString('hex')}`,
      object: 'checkout.session',
      mode: 'payment',
      payment_status: 'paid',
      customer: asyncCustomerId,
      client_reference_id: asyncUserId,
      payment_intent: `pi_f66_${randomBytes(6).toString('hex')}`,
      metadata: { userId: asyncUserId }, // no `edition`
    });
    const r1 = await postWebhook(noEditionEvent);
    expectTrue('L missing metadata.edition → 200', r1.status === 200, `got ${r1.status}`);

    const noEditionIdPurchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
    const noEditionIdEvent = makeEvent('checkout.session.completed', {
      id: `cs_f66_${randomBytes(6).toString('hex')}`,
      object: 'checkout.session',
      mode: 'payment',
      payment_status: 'paid',
      customer: asyncCustomerId,
      client_reference_id: asyncUserId,
      payment_intent: noEditionIdPurchaseId,
      metadata: { userId: asyncUserId, edition: 'some-slug' }, // no `editionId`
    });
    const r2 = await postWebhook(noEditionIdEvent);
    expectTrue('L missing metadata.editionId for a non-all edition → 200', r2.status === 200, `got ${r2.status}`);
    const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: noEditionIdPurchaseId } });
    expectTrue('L nothing created for malformed metadata', ent === null, `ent: ${JSON.stringify(ent)}`);
  }

  // L2. TASK_87B decision 2 — metadata.editionId that does not resolve to any real
  //     Edition → 200, nothing created, the event is still recorded (idempotency), and a
  //     duplicate delivery of the SAME event stays a no-op (never retried into existing).
  {
    const nonexistentEditionId = `f66-nonexistent-edition-${randomBytes(4).toString('hex')}`;
    const purchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
    const evt = makeEvent(
      'checkout.session.completed',
      makeEditionCheckoutSession({
        id: `cs_f66_${randomBytes(6).toString('hex')}`,
        customerId: asyncCustomerId,
        userId: asyncUserId,
        editionSlug: 'f66-ghost-slug',
        editionId: nonexistentEditionId,
        paymentIntentId: purchaseId,
      }),
    );
    const first = await postWebhook(evt);
    expectTrue('L2 non-existent editionId → 200', first.status === 200, `got ${first.status}`);
    const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: purchaseId } });
    expectTrue('L2 nothing created for a non-existent editionId', ent === null, `ent: ${JSON.stringify(ent)}`);
    const recorded = await prisma.processedWebhookEvent.findUnique({ where: { id: evt.id as string } });
    expectTrue('L2 event still recorded as processed', recorded !== null);

    const second = await postWebhook(evt);
    expectTrue('L2 duplicate delivery of the same event → 200 (idempotent no-op)', second.status === 200, `got ${second.status}`);
    const entAfterRetry = await prisma.entitlement.findUnique({ where: { providerPurchaseId: purchaseId } });
    expectTrue('L2 duplicate delivery still creates nothing', entAfterRetry === null, `ent: ${JSON.stringify(entAfterRetry)}`);
  }

  // L3. TASK_87B decision 2 — metadata.editionId resolves to a REAL Edition, but its
  //     CURRENT slug does not match metadata.edition (a stale/forged pairing) → 200,
  //     nothing created. Uses the real edition_europe id with a mismatched slug.
  {
    const purchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
    const evt = makeEvent(
      'checkout.session.completed',
      makeEditionCheckoutSession({
        id: `cs_f66_${randomBytes(6).toString('hex')}`,
        customerId: asyncCustomerId,
        userId: asyncUserId,
        editionSlug: 'f66-not-the-real-slug',
        editionId: EUROPE_EDITION_ID,
        paymentIntentId: purchaseId,
      }),
    );
    const { status } = await postWebhook(evt);
    expectTrue('L3 editionId/slug mismatch → 200', status === 200, `got ${status}`);
    const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: purchaseId } });
    expectTrue('L3 nothing created for an editionId/slug mismatch', ent === null, `ent: ${JSON.stringify(ent)}`);
  }

  // M. unresolvable user (bad client_reference_id, unknown customer) → 200, nothing created.
  {
    const purchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
    const evt = makeEvent('checkout.session.completed', {
      id: `cs_f66_${randomBytes(6).toString('hex')}`,
      object: 'checkout.session',
      mode: 'payment',
      payment_status: 'paid',
      customer: `cus_f66_unknown_${randomBytes(4).toString('hex')}`,
      client_reference_id: `nonexistent-user-${randomBytes(4).toString('hex')}`,
      payment_intent: purchaseId,
      metadata: { userId: 'irrelevant', edition: EUROPE_EDITION_SLUG, editionId: EUROPE_EDITION_ID },
    });
    const { status } = await postWebhook(evt);
    expectTrue('M unresolvable user → 200', status === 200, `got ${status}`);
    const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: purchaseId } });
    expectTrue('M nothing created for an unresolvable user', ent === null, `ent: ${JSON.stringify(ent)}`);
  }

  // N. bundle checkout (edition='all') → lifetime_unlock, editionId=null. The webhook
  //    grant path never reads ALL_EDITIONS_PRICE_CENTS/STRIPE_PRICE_ALL_EDITIONS (it only
  //    trusts session.metadata.edition==='all', stamped by BillingService at checkout
  //    time) — unlike verify:billing-checkout's eligibility gate, so this scenario runs
  //    unconditionally, independent of BUNDLE_CONFIGURED.
  const bundlePurchaseId = `pi_f66_${randomBytes(6).toString('hex')}`;
  {
    const bundleEvent = makeEvent('checkout.session.completed', {
      id: `cs_f66_${randomBytes(6).toString('hex')}`,
      object: 'checkout.session',
      mode: 'payment',
      payment_status: 'paid',
      customer: customerId,
      client_reference_id: userId,
      payment_intent: bundlePurchaseId,
      metadata: { userId, edition: 'all', editionId: '' },
    });
    const { status } = await postWebhook(bundleEvent);
    expectTrue('N bundle checkout.session.completed → 200', status === 200, `got ${status}`);
    const ent = await prisma.entitlement.findUnique({ where: { providerPurchaseId: bundlePurchaseId } });
    expectTrue(
      'N bundle grants lifetime_unlock with editionId=null',
      ent?.kind === 'lifetime_unlock' && ent?.editionId === null && ent?.status === 'active',
      `ent: ${JSON.stringify(ent && { k: ent.kind, e: ent.editionId, s: ent.status })}`,
    );
    const me = await getMe(token);
    const meBody = me.body as { ownsAllEditions?: boolean } | undefined;
    expectTrue('N ownsAllEditions = true after the bundle grant', meBody?.ownsAllEditions === true, `ownsAllEditions: ${String(meBody?.ownsAllEditions)}`);
  }

  // O. refund on the EDITION purchase → revoked; exact-location 403 again; the bundle
  //    entitlement (N) is unaffected (viewer still owns everything via the bundle).
  {
    const evt = makeEvent('charge.refunded', {
      id: `ch_f66_${randomBytes(6).toString('hex')}`,
      object: 'charge',
      payment_intent: editionPurchaseId,
      customer: customerId,
      refunded: true,
    });
    const { status } = await postWebhook(evt);
    expectTrue('O charge.refunded → 200', status === 200, `got ${status}`);
    const editionEnt = await prisma.entitlement.findUnique({ where: { providerPurchaseId: editionPurchaseId } });
    expectTrue('O edition entitlement status is refunded', editionEnt?.status === 'refunded', `status: ${editionEnt?.status}`);
    expectTrue(
      'O revokedReason = refund, revokedAt set',
      editionEnt?.revokedReason === 'refund' && editionEnt?.revokedAt !== null,
      `reason: ${editionEnt?.revokedReason}`,
    );
    const bundleEnt = await prisma.entitlement.findUnique({ where: { providerPurchaseId: bundlePurchaseId } });
    expectTrue('O the bundle entitlement is unaffected (still active)', bundleEnt?.status === 'active', `status: ${bundleEnt?.status}`);

    // The viewer still owns the bundle (all-access), so exact-location stays 200 — the
    // refund of the SPECIFIC edition purchase doesn't matter while all-access holds.
    const stillOpen = await getExactLocation(token, premiumEuropeCourtSlug);
    expectTrue(
      'O exact-location still 200 (bundle all-access still covers it)',
      stillOpen.status === 200,
      `got ${stillOpen.status}`,
    );
  }

  // P. dispute on the BUNDLE purchase → revoked; now access is fully gone, exact-location
  //    for the premium Europe court goes back to 403, /v1/me is 'free' again.
  {
    const evt = makeEvent('charge.dispute.created', {
      id: `dp_f66_${randomBytes(6).toString('hex')}`,
      object: 'dispute',
      payment_intent: bundlePurchaseId,
    });
    const { status } = await postWebhook(evt);
    expectTrue('P charge.dispute.created → 200', status === 200, `got ${status}`);
    const bundleEnt = await prisma.entitlement.findUnique({ where: { providerPurchaseId: bundlePurchaseId } });
    expectTrue('P bundle entitlement status is revoked', bundleEnt?.status === 'revoked', `status: ${bundleEnt?.status}`);
    expectTrue(
      'P revokedReason = chargeback, revokedAt set',
      bundleEnt?.revokedReason === 'chargeback' && bundleEnt?.revokedAt !== null,
      `reason: ${bundleEnt?.revokedReason}`,
    );

    const me = await getMe(token);
    const membership = (me.body as { membership?: string } | undefined)?.membership;
    expectTrue("P /v1/me is 'free' again after both revokes", membership === 'free', `membership: ${String(membership)}`);

    const exact = await getExactLocation(token, premiumEuropeCourtSlug);
    expectTrue('P exact-location → 403 after both revokes', exact.status === 403, `got ${exact.status}`);
  }

  // Q. removed subscription events → 200, no entitlement created (handlers are gone).
  {
    const before = await prisma.entitlement.count();
    const subUpdated = await postWebhook(
      makeEvent('customer.subscription.updated', {
        id: `sub_f66_${randomBytes(6).toString('hex')}`,
        object: 'subscription',
        customer: customerId,
        status: 'active',
      }),
    );
    expectTrue('Q customer.subscription.updated → 200 (unhandled no-op)', subUpdated.status === 200, `got ${subUpdated.status}`);
    const invoicePaid = await postWebhook(
      makeEvent('invoice.paid', {
        id: `in_f66_${randomBytes(6).toString('hex')}`,
        object: 'invoice',
        customer: customerId,
        subscription: `sub_f66_${randomBytes(6).toString('hex')}`,
      }),
    );
    expectTrue('Q invoice.paid → 200 (unhandled no-op)', invoicePaid.status === 200, `got ${invoicePaid.status}`);
    const after = await prisma.entitlement.count();
    expectTrue('Q no entitlement created by either removed-event type', after === before, `before=${before} after=${after}`);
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
  console.log(
    '\n\x1b[32mVERIFICATION PASSED — signature gate, idempotency, edition/bundle grants, async ' +
      'payment handling, price-change independence, malformed-metadata safety, refund/dispute ' +
      'revocation, and removed-subscription-event no-ops all hold (synthetic signatures; not a ' +
      'live Stripe delivery).\x1b[0m\n',
  );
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
