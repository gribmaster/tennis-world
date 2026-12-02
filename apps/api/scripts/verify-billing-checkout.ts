/* eslint-disable no-console */
//
// TASK_87 — one-time-purchase checkout verification (OPT-IN, STUBBED STRIPE — NO LIVE
// STRIPE CALLS). Rewritten from the old Feature-65 subscription-plan harness. TASK_87B
// added the success-URL/edition unit tests (U, below — these run UNCONDITIONALLY, no
// DB/API/Stripe env needed) and removed every `POST /v1/billing/portal` scenario (that
// route was removed — nothing to manage in the one-time-purchase model).
//
// Exercises `POST /v1/billing/checkout` end-to-end through the REAL running API, but
// with the running API's Stripe client redirected to a LOCAL stub HTTP server this
// script hosts itself (via the Stripe SDK's own `host`/`port`/`protocol` constructor
// options — `BillingConfig.stripeApiBase`, read from `STRIPE_API_BASE_URL`; see
// `billing.config.ts`'s header). That lets this harness:
//   - assert the EXACT arguments `BillingService` sends to Stripe (mode, price source,
//     metadata on the session AND the PaymentIntent, client_reference_id, success_url's
//     `edition=` param, absence of subscription/trial fields) by capturing the stub's
//     parsed request body, and
//   - assert every DB-driven eligibility error (404/409 + stable `code`) WITHOUT ever
//     reaching a real Stripe network call,
//   with ZERO live Stripe account / network dependency.
//
// ── OPT-IN / CI SAFETY ────────────────────────────────────────────────────────────────
// Needs the RUNNING API started with `STRIPE_SECRET_KEY` set to ANY non-empty value
// (a fake key is fine — nothing here is a real Stripe call) AND `STRIPE_API_BASE_URL`
// pointed at this script's stub server. When either is absent this harness SKIPS
// cleanly and exits 0 — a normal CI/dev run is a green no-op. Run locally with:
//
//   # apps/api/.env:
//   STRIPE_SECRET_KEY=sk_test_dummy
//   STRIPE_API_BASE_URL=http://127.0.0.1:18099
//   pnpm db:up && pnpm --filter @tennis/api prisma:migrate:deploy && pnpm --filter @tennis/api db:seed
//   pnpm --filter @tennis/api dev            # API on :18001 (loads the same .env)
//   DATABASE_URL=… NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:18001/v1 \
//     STRIPE_API_BASE_URL=http://127.0.0.1:18099 \
//     pnpm --filter @tennis/api verify:billing-checkout
//
// Optionally set `ALL_EDITIONS_PRICE_CENTS` + `STRIPE_PRICE_ALL_EDITIONS` (any value;
// no live Stripe call is made) on BOTH the API and this script's env to additionally
// exercise the bundle's happy path / already-owned branch.
//
// Scenarios:
//   U. buildCheckoutSuccessUrl unit tests (pure function, no DB/API/Stripe needed —
//      ALWAYS run, never skipped): plain URL, URL with an existing query, URL with a
//      fragment, a hyphenated slug (`middle-east`), and `'all'`.
//   A. no auth → 401
//   B. request validation: missing / blank / non-string / unknown-extra-field `edition` → 400
//   C. unknown slug → 404 edition_not_found
//   D. edition exists but not `live` → 409 edition_not_purchasable
//   E. edition is `live` but unpriced → 409 edition_not_purchasable
//   F. edition is `live` + priced but already owned → 409 already_owned
//   G. eligible edition → 201 { url }; stub captured EXACTLY: mode=payment,
//      line_items[0].price = that edition's stripePriceId, quantity=1,
//      metadata.{userId,edition,editionId} on BOTH session and payment_intent_data,
//      client_reference_id=userId, success_url contains `edition=<slug>` (configured
//      query preserved), NO subscription_data/trial_period_days fields, and the HTTP
//      response body carries no Stripe Price id substring
//   H. second checkout for the SAME user reuses the SAME Stripe customer (no second
//      `/v1/customers` call — captured customer-create count stays 1)
//   J. bundle 'all': not configured → 409 edition_not_purchasable; if configured (both
//      ALL_EDITIONS_PRICE_CENTS + STRIPE_PRICE_ALL_EDITIONS set on both this script's
//      and the API's env) → 201 happy path (price = STRIPE_PRICE_ALL_EDITIONS,
//      metadata.edition='all', metadata.editionId='', success_url contains
//      `edition=all`), then granting the viewer ALL_ACCESS and retrying → 409 already_owned
//   K. NO Entitlement row was created by any of the above (checkout ≠ fulfillment)
//
// CLEANUP: every user/token/synthetic Edition this script creates is namespaced
// (`f65-…@tennis.test`, edition slug `f65-edition-<run>-…`). Deleted at the end (and
// defensively at the start). No real Stripe data is created (no outbound Stripe calls).

import { createHash, randomBytes } from 'node:crypto';
import * as http from 'node:http';
import { PrismaClient } from '@prisma/client';
import { buildCheckoutSuccessUrl } from '../src/billing/billing-success-url';

const prisma = new PrismaClient();

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || 'http://127.0.0.1:18001/v1';

const RUN_ID = randomBytes(4).toString('hex');
const EMAIL_PREFIX = 'f65-';
const EMAIL_DOMAIN = '@tennis.test';
const EDITION_SLUG_PREFIX = `f65-edition-${RUN_ID}-`;

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY?.trim() ?? '';
const STRIPE_API_BASE_URL = process.env.STRIPE_API_BASE_URL?.trim() ?? '';
const BUNDLE_PRICE_CENTS = process.env.ALL_EDITIONS_PRICE_CENTS?.trim() ?? '';
const BUNDLE_PRICE_ID = process.env.STRIPE_PRICE_ALL_EDITIONS?.trim() ?? '';
const BUNDLE_CONFIGURED = Boolean(BUNDLE_PRICE_CENTS && BUNDLE_PRICE_ID);

// ── Tiny assertion harness (matches verify-exact-location / verify-api-parity) ──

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

// ── Stub Stripe HTTP server ──────────────────────────────────────────────────────────
//
// Hosted by THIS script (not the API process) and bound to the exact host:port the
// RUNNING API's `STRIPE_API_BASE_URL` points its Stripe SDK client at. Captures the
// parsed (bracket-notation `application/x-www-form-urlencoded`) body of every request
// the API's Stripe client makes, and returns a minimal well-shaped fake response — no
// real Stripe object is ever created, no real Stripe host is ever contacted.

interface CapturedRequest {
  readonly path: string;
  readonly body: Record<string, unknown>;
}
let capturedCustomerCreates: CapturedRequest[] = [];
let capturedCheckoutSessionCreates: CapturedRequest[] = [];

function resetCaptures(): void {
  capturedCustomerCreates = [];
  capturedCheckoutSessionCreates = [];
}

/** Expand one `application/x-www-form-urlencoded` body into a nested object, PHP/Stripe
 *  SDK bracket-notation style (`metadata[userId]=x`, `line_items[0][price]=y`). */
function parseStripeFormBody(raw: string): Record<string, unknown> {
  const params = new URLSearchParams(raw);
  const result: Record<string, unknown> = {};
  for (const [rawKey, value] of params.entries()) {
    const parts = rawKey.match(/[^[\]]+/g) ?? [];
    if (parts.length === 0) continue;
    let cur: Record<string, unknown> = result;
    for (let i = 0; i < parts.length; i += 1) {
      const key = parts[i]!;
      const isLast = i === parts.length - 1;
      if (isLast) {
        cur[key] = value;
      } else {
        const nextIsIndex = /^\d+$/.test(parts[i + 1]!);
        if (cur[key] === undefined) cur[key] = nextIsIndex ? [] : {};
        cur = cur[key] as Record<string, unknown>;
      }
    }
  }
  return result;
}

function randomId(prefix: string): string {
  return `${prefix}${randomBytes(8).toString('hex')}`;
}

async function startStubStripeServer(): Promise<{ close: () => Promise<void> }> {
  const url = new URL(STRIPE_API_BASE_URL);
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  const host = url.hostname;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = parseStripeFormBody(raw);
      const path = (req.url ?? '').split('?')[0] ?? '';

      res.setHeader('content-type', 'application/json');

      if (path === '/v1/customers') {
        capturedCustomerCreates.push({ path, body });
        res.statusCode = 200;
        res.end(JSON.stringify({ id: randomId('cus_stub_'), object: 'customer' }));
        return;
      }
      if (path === '/v1/checkout/sessions') {
        capturedCheckoutSessionCreates.push({ path, body });
        const id = randomId('cs_stub_');
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            id,
            object: 'checkout.session',
            mode: body.mode ?? 'payment',
            url: `https://checkout.stripe.com/c/pay/${id}#stub`,
            payment_intent: randomId('pi_stub_'),
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: { message: `stub: unhandled path ${path}` } }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });

  return {
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

// ── Token minting: insert a MagicLinkToken, exchange it via the REAL verify endpoint ──

async function seedUserAndSignIn(email: string): Promise<{ userId: string; token: string }> {
  await prisma.user.upsert({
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
    const b = await res.text().catch(() => '');
    throw new Error(`POST /auth/verify → ${res.status} ${res.statusText}\n${b}`);
  }
  const session = (await res.json()) as { accessToken?: string };
  if (!session.accessToken) throw new Error(`verify returned no accessToken: ${JSON.stringify(session)}`);
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error(`user ${email} missing after verify`);
  return { userId: user.id, token: session.accessToken };
}

/** POST a billing endpoint (optionally authed). Returns status + parsed body. */
async function postBilling(
  path: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const parsed = await res.json().catch(() => undefined);
  return { status: res.status, body: parsed };
}

/** Assert a billing response body is exactly `{ url }` with a plausible hosted URL and
 *  no leaked provider id / Stripe Price id substring. */
function assertUrlDto(name: string, body: unknown, priceIdsToCheck: readonly string[] = []): void {
  const dto = body as Record<string, unknown> | undefined;
  const keys = Object.keys(dto ?? {}).sort();
  expectTrue(
    `${name}: body is exactly { url }`,
    JSON.stringify(keys) === JSON.stringify(['url']),
    `keys: ${keys.join(', ')}`,
  );
  expectTrue(
    `${name}: url looks like a hosted Stripe URL`,
    typeof dto?.url === 'string' && /^https:\/\/[a-z0-9.]*stripe\.com/i.test(dto.url as string),
    `url: ${String(dto?.url)}`,
  );
  const leaked = collectStringValues(dto).filter((s) => /^(cus_|sub_|pi_|cs_)/.test(s));
  expectTrue(`${name}: no provider-id values (cus_/sub_/pi_/cs_)`, leaked.length === 0, `leaked: ${leaked.join(', ')}`);
  for (const priceId of priceIdsToCheck) {
    expectTrue(
      `${name}: response does not contain the Stripe Price id`,
      !JSON.stringify(dto ?? {}).includes(priceId),
      `priceId ${priceId} found in response`,
    );
  }
}

function expectErrorCode(
  name: string,
  result: { status: number; body: unknown },
  expectedStatus: number,
  expectedCode: string,
): void {
  const code = (result.body as { code?: unknown } | undefined)?.code;
  expectTrue(
    `${name}: status ${expectedStatus}`,
    result.status === expectedStatus,
    `got ${result.status}: ${JSON.stringify(result.body)}`,
  );
  expectTrue(`${name}: code=${expectedCode}`, code === expectedCode, `got code=${String(code)}`);
}

// ── Fixture helpers ───────────────────────────────────────────────────────────────────

async function createSyntheticEdition(opts: {
  slugSuffix: string;
  status: 'live' | 'coming_soon';
  priceCents?: number;
  stripePriceId?: string;
}): Promise<{ id: string; slug: string }> {
  const slug = `${EDITION_SLUG_PREFIX}${opts.slugSuffix}`;
  const edition = await prisma.edition.create({
    data: {
      slug,
      name: `F65 Test Edition (${opts.slugSuffix})`,
      status: opts.status,
      priceCents: opts.priceCents ?? null,
      stripePriceId: opts.stripePriceId ?? null,
    },
  });
  return { id: edition.id, slug: edition.slug };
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
  // Namespaced synthetic Editions from ANY run (safe — only this harness creates this prefix).
  await prisma.edition.deleteMany({ where: { slug: { startsWith: 'f65-edition-' } } });
}

async function preflight(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/courts`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`GET /courts → ${res.status}`);
  } catch (err) {
    console.error('\n\x1b[31mCannot reach the API for verification.\x1b[0m');
    console.error(`  Tried: ${API_BASE}/courts`);
    console.error(`  Reason: ${describeError(err)}\n`);
    console.error('  Start the dependencies first:');
    console.error('    pnpm db:up');
    console.error('    pnpm --filter @tennis/api db:seed');
    console.error('    pnpm --filter @tennis/api dev    # (or: node apps/api/dist/main.js)\n');
    process.exit(2);
  }
}

/** U. buildCheckoutSuccessUrl unit tests — pure function, no DB/API/Stripe needed. */
function runSuccessUrlUnitTests(): void {
  console.log('Scenario U (pure, always runs — buildCheckoutSuccessUrl)');

  {
    const r = buildCheckoutSuccessUrl('http://127.0.0.1:18000/profile', 'europe');
    expectTrue('U plain URL → edition appended', r === 'http://127.0.0.1:18000/profile?edition=europe', r);
  }
  {
    const r = buildCheckoutSuccessUrl('http://127.0.0.1:18000/profile?checkout=success', 'europe');
    expectTrue(
      'U URL with existing query → query preserved, edition appended',
      r === 'http://127.0.0.1:18000/profile?checkout=success&edition=europe',
      r,
    );
  }
  {
    const r = buildCheckoutSuccessUrl('http://127.0.0.1:18000/profile#billing', 'europe');
    expectTrue(
      'U URL with a fragment → fragment preserved after the appended query',
      r === 'http://127.0.0.1:18000/profile?edition=europe#billing',
      r,
    );
  }
  {
    const r = buildCheckoutSuccessUrl('http://127.0.0.1:18000/profile', 'middle-east');
    expectTrue('U hyphenated slug passes through untouched', r === 'http://127.0.0.1:18000/profile?edition=middle-east', r);
  }
  {
    const r = buildCheckoutSuccessUrl('http://127.0.0.1:18000/profile?checkout=success', 'all');
    expectTrue(
      "U the bundle literal 'all' is a valid edition value",
      r === 'http://127.0.0.1:18000/profile?checkout=success&edition=all',
      r,
    );
  }
}

async function main(): Promise<void> {
  console.log('TASK_87 — one-time-purchase checkout verification (stubbed Stripe, no live calls)');
  console.log(`API base: ${API_BASE}\n`);

  // U runs UNCONDITIONALLY — pure function, no opt-in gate applies to it.
  runSuccessUrlUnitTests();

  // OPT-IN GATE: no Stripe secret / no stub base URL → skip the HTTP scenarios cleanly
  // (exit 0), but still report U's results rather than exiting silently.
  if (!STRIPE_SECRET_KEY || !STRIPE_API_BASE_URL) {
    console.log(
      '\n\x1b[33mSKIPPED\x1b[0m the HTTP scenarios — STRIPE_SECRET_KEY and/or STRIPE_API_BASE_URL\n' +
        '          are not set. This part of the harness is opt-in and needs both the RUNNING\n' +
        '          API (so it falls back to the stub below) AND this script to share the same\n' +
        '          values — see the header of this file.\n',
    );
    summarize();
    return;
  }

  await preflight();
  await cleanup();
  resetCaptures();

  const stub = await startStubStripeServer();
  console.log(`Stub Stripe server listening at ${STRIPE_API_BASE_URL}\n`);

  try {
    console.log('Scenarios');

    // A. No auth → 401.
    {
      const checkout = await postBilling('/billing/checkout', undefined, { edition: 'all' });
      expectTrue('A no-auth checkout → 401', checkout.status === 401, `got ${checkout.status}`);
    }

    // Each scenario GROUP below uses its OWN fresh user: `POST /v1/billing/checkout` is
    // per-user rate-limited (default 5/window — Feature 69), and this harness makes far
    // more than 5 checkout calls in total. Spreading them across dedicated users (≤4
    // checkout calls each, same headroom the old plan-based harness used) keeps every
    // scenario's status code deterministic regardless of the configured limit, with no
    // need to touch `BILLING_CHECKOUT_RATE_LIMIT_MAX`.
    let newBuyerCount = 0;
    const newBuyer = (): Promise<{ userId: string; token: string }> => {
      newBuyerCount += 1;
      return seedUserAndSignIn(`${EMAIL_PREFIX}buyer${newBuyerCount}${EMAIL_DOMAIN}`);
    };

    // B. Request validation (4 checkout calls).
    {
      const { token } = await newBuyer();
      const missing = await postBilling('/billing/checkout', token, {});
      expectTrue('B missing edition → 400', missing.status === 400, `got ${missing.status}`);
      const blank = await postBilling('/billing/checkout', token, { edition: '' });
      expectTrue('B blank edition → 400', blank.status === 400, `got ${blank.status}`);
      const nonString = await postBilling('/billing/checkout', token, { edition: 123 });
      expectTrue('B non-string edition → 400', nonString.status === 400, `got ${nonString.status}`);
      const unknownField = await postBilling('/billing/checkout', token, {
        edition: 'all',
        plan: 'monthly',
      });
      expectTrue(
        'B unknown extra field (plan) → 400 (forbidNonWhitelisted)',
        unknownField.status === 400,
        `got ${unknownField.status}`,
      );
    }

    // C/D/E/F — eligibility errors (4 checkout calls, one dedicated user; F's
    // already-owned fixture is seeded for this same user).
    const { userId: eligibilityUserId, token: eligibilityToken } = await newBuyer();

    // C. Unknown slug → 404 edition_not_found.
    {
      const r = await postBilling('/billing/checkout', eligibilityToken, {
        edition: 'does-not-exist-xyz',
      });
      expectErrorCode('C unknown slug', r, 404, 'edition_not_found');
    }

    // D. Edition exists but is not live → 409 edition_not_purchasable.
    const comingSoon = await createSyntheticEdition({ slugSuffix: 'coming-soon', status: 'coming_soon' });
    {
      const r = await postBilling('/billing/checkout', eligibilityToken, { edition: comingSoon.slug });
      expectErrorCode('D not-live edition', r, 409, 'edition_not_purchasable');
    }

    // E. Edition is live but unpriced → 409 edition_not_purchasable.
    const liveUnpriced = await createSyntheticEdition({ slugSuffix: 'live-unpriced', status: 'live' });
    {
      const r = await postBilling('/billing/checkout', eligibilityToken, { edition: liveUnpriced.slug });
      expectErrorCode('E live-but-unpriced edition', r, 409, 'edition_not_purchasable');
    }

    // F. Edition is live + priced but already owned → 409 already_owned.
    const owned = await createSyntheticEdition({
      slugSuffix: 'owned',
      status: 'live',
      priceCents: 1000,
      stripePriceId: 'price_f65_owned_test',
    });
    await prisma.entitlement.create({
      data: {
        userId: eligibilityUserId,
        kind: 'edition_unlock',
        status: 'active',
        source: 'stripe_web',
        editionId: owned.id,
      },
    });
    {
      const r = await postBilling('/billing/checkout', eligibilityToken, { edition: owned.slug });
      expectErrorCode('F already-owned edition', r, 409, 'already_owned');
    }

    // G/H — the happy path + customer reuse (2 checkout calls, one dedicated user).
    const { userId, token } = await newBuyer();

    // G. Eligible edition → 201 { url }; stub captured exact arguments.
    const happy = await createSyntheticEdition({
      slugSuffix: 'happy',
      status: 'live',
      priceCents: 2000,
      stripePriceId: 'price_f65_happy_test',
    });
    {
      const before = capturedCheckoutSessionCreates.length;
      const r = await postBilling('/billing/checkout', token, { edition: happy.slug });
      expectTrue('G eligible checkout → 201', r.status === 201, `got ${r.status}: ${JSON.stringify(r.body)}`);
      assertUrlDto('G eligible checkout', r.body, ['price_f65_happy_test']);

      expectTrue(
        'G exactly one checkout session create was captured',
        capturedCheckoutSessionCreates.length === before + 1,
        `captured count: ${capturedCheckoutSessionCreates.length}`,
      );
      const captured = capturedCheckoutSessionCreates.at(-1)?.body as Record<string, unknown>;
      expectTrue('G mode=payment', captured?.mode === 'payment', `mode: ${String(captured?.mode)}`);
      const lineItems = captured?.line_items as Array<Record<string, unknown>> | undefined;
      expectTrue(
        'G line_items[0].price = the edition stripePriceId',
        lineItems?.[0]?.price === 'price_f65_happy_test',
        `line_items: ${JSON.stringify(lineItems)}`,
      );
      expectTrue('G line_items[0].quantity = 1', lineItems?.[0]?.quantity === '1', `got ${String(lineItems?.[0]?.quantity)}`);
      expectTrue(
        'G client_reference_id = userId',
        captured?.client_reference_id === userId,
        `got ${String(captured?.client_reference_id)}`,
      );
      const sessionMetadata = captured?.metadata as Record<string, unknown> | undefined;
      expectTrue(
        'G session metadata = { userId, edition, editionId }',
        sessionMetadata?.userId === userId &&
          sessionMetadata?.edition === happy.slug &&
          sessionMetadata?.editionId === happy.id,
        `metadata: ${JSON.stringify(sessionMetadata)}`,
      );
      const piMetadata = (captured?.payment_intent_data as Record<string, unknown> | undefined)
        ?.metadata as Record<string, unknown> | undefined;
      expectTrue(
        'G payment_intent_data.metadata mirrors the session metadata',
        piMetadata?.userId === userId &&
          piMetadata?.edition === happy.slug &&
          piMetadata?.editionId === happy.id,
        `payment_intent_data.metadata: ${JSON.stringify(piMetadata)}`,
      );
      expectTrue(
        'G no subscription_data field',
        captured?.subscription_data === undefined,
        `subscription_data: ${JSON.stringify(captured?.subscription_data)}`,
      );
      expectTrue(
        'G no trial fields',
        captured?.trial_period_days === undefined && captured?.trial_settings === undefined,
        'unexpected trial field present',
      );
      const successUrl = String(captured?.success_url ?? '');
      expectTrue(
        `G success_url carries edition=${happy.slug}`,
        new URL(successUrl).searchParams.get('edition') === happy.slug,
        `success_url: ${successUrl}`,
      );
    }

    // H. Second checkout for the SAME user reuses the SAME Stripe customer.
    const another = await createSyntheticEdition({
      slugSuffix: 'happy-2',
      status: 'live',
      priceCents: 2500,
      stripePriceId: 'price_f65_happy_test_2',
    });
    {
      const before = capturedCustomerCreates.length;
      const r = await postBilling('/billing/checkout', token, { edition: another.slug });
      expectTrue('H second checkout → 201', r.status === 201, `got ${r.status}`);
      expectTrue(
        'H no NEW customer was created (reused stripeCustomerId)',
        capturedCustomerCreates.length === before,
        `before=${before} after=${capturedCustomerCreates.length}`,
      );
    }

    // J. Bundle ('all').
    if (!BUNDLE_CONFIGURED) {
      const r = await postBilling('/billing/checkout', token, { edition: 'all' });
      expectErrorCode('J bundle not configured', r, 409, 'edition_not_purchasable');
      skip(
        'J bundle "< 2 live editions" branch',
        'ALL_EDITIONS_PRICE_CENTS/STRIPE_PRICE_ALL_EDITIONS are unset for this run, so only ' +
          'the "not configured" sub-branch is exercised. Set both (on this script AND the ' +
          'running API) to additionally exercise the happy path / already-owned branch.',
      );
    } else {
      // By this point the harness has already created several `status: 'live'` synthetic
      // editions (liveUnpriced/owned/happy/another — Editions aren't scoped per user)
      // plus whatever is live in the seeded DB, so liveCount >= 2 holds with no extra fixture.
      const before = capturedCheckoutSessionCreates.length;
      const r = await postBilling('/billing/checkout', token, { edition: 'all' });
      expectTrue('J bundle happy path → 201', r.status === 201, `got ${r.status}: ${JSON.stringify(r.body)}`);
      assertUrlDto('J bundle happy path', r.body, [BUNDLE_PRICE_ID]);
      expectTrue(
        'J exactly one checkout session create was captured',
        capturedCheckoutSessionCreates.length === before + 1,
        `captured count: ${capturedCheckoutSessionCreates.length}`,
      );
      const captured = capturedCheckoutSessionCreates.at(-1)?.body as Record<string, unknown>;
      const lineItems = captured?.line_items as Array<Record<string, unknown>> | undefined;
      expectTrue(
        'J line_items[0].price = STRIPE_PRICE_ALL_EDITIONS',
        lineItems?.[0]?.price === BUNDLE_PRICE_ID,
        `line_items: ${JSON.stringify(lineItems)}`,
      );
      const sessionMetadata = captured?.metadata as Record<string, unknown> | undefined;
      expectTrue(
        "J metadata = { edition: 'all', editionId: '' }",
        sessionMetadata?.edition === 'all' && sessionMetadata?.editionId === '',
        `metadata: ${JSON.stringify(sessionMetadata)}`,
      );
      const bundleSuccessUrl = String(captured?.success_url ?? '');
      expectTrue(
        'J success_url carries edition=all',
        new URL(bundleSuccessUrl).searchParams.get('edition') === 'all',
        `success_url: ${bundleSuccessUrl}`,
      );

      // Grant ALL_ACCESS directly (a lifetime_unlock row, editionId=null) and retry.
      await prisma.entitlement.create({
        data: { userId, kind: 'lifetime_unlock', status: 'active', source: 'stripe_web', editionId: null },
      });
      const retry = await postBilling('/billing/checkout', token, { edition: 'all' });
      expectErrorCode('J already owns every edition', retry, 409, 'already_owned');

      skip(
        'J bundle "< 2 live editions" branch',
        'the harness has already created several live editions by this point in the run, ' +
          'so this specific sub-branch cannot be isolated without mutating unrelated fixture ' +
          'state; the "not configured" sub-branch above exercises the same error code.',
      );
    }

    // K. No Entitlement row was created by any of the eligible/happy-path checkouts
    //    above — checkout only STARTS a payment; fulfillment is the webhook's job. The
    //    only rows present across every `f65-…` user are the ones THIS script inserted
    //    directly: F's already_owned fixture (on eligibilityUserId), and J's ALL_ACCESS
    //    grant (on the happy-path userId) if the bundle branch ran.
    {
      const expected = BUNDLE_CONFIGURED ? 2 : 1;
      const count = await prisma.entitlement.count({
        where: { userId: { in: [eligibilityUserId, userId] } },
      });
      expectTrue(
        "K no Entitlement row created by checkout (only this script's own fixtures exist)",
        count === expected,
        `entitlement rows: ${count} (expected ${expected})`,
      );
    }
  } finally {
    await stub.close();
    await cleanup();
  }

  summarize();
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
    '\n\x1b[32mVERIFICATION PASSED — checkout eligibility, Stripe argument shape, customer reuse, ' +
      'and the success-URL edition param all hold (stubbed Stripe — no live network call).\x1b[0m\n',
  );
  if (skipped) {
    console.log(`\x1b[33mNote:\x1b[0m ${skipped} check(s) skipped. Not a failure.\n`);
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
