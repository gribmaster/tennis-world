import {
  BadGatewayException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import Stripe from 'stripe';
import type { CheckoutSessionDTO } from '@tennis/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ownsEdition } from '../entitlements/edition-access';
import { BILLING_CONFIG, type BillingConfig } from './billing.config';
import { BUNDLE_CONFIG, type BundleConfig } from '../editions/bundle.config';
import type { EditionCheckoutRequestClass } from './billing.dto';
import { buildCheckoutSuccessUrl } from './billing-success-url';

// ─────────────────────────────────────────────────────────────────────────────
// BillingService — Stripe Checkout for the authed user (TASK_87 — one-time
// purchases: a single edition, or the "all editions" bundle; subscriptions removed,
// there were no paying users yet). The Customer Portal endpoint existed for
// subscription management and was REMOVED in TASK_87B (nothing to manage in a
// one-time-purchase model) — `ensureStripeCustomer` stays, checkout still needs it.
// Server-side ONLY: the Stripe secret key never leaves this process, and a response
// carries only a hosted redirect `url` — no session id, no `cus_`/`sub_`/`pi_`/`cs_`,
// no secret, no Stripe Price id (the HARD PRIVACY RULE, contracts/billing.ts).
//
// SCOPE: this feature creates NO Entitlement, marks NO user premium, and adds NO
// webhook. Checkout only STARTS a payment; fulfillment (the Entitlement grant) is the
// signature-verified webhook's job (`StripeWebhookService`). So `/v1/me` stays as-is
// after a checkout call here until that webhook lands.
//
// ELIGIBILITY (decided here, against the DB, BEFORE any Stripe call — see
// `resolveCheckoutTarget`): slug unknown → 404; edition not live / unpriced → 409;
// already owned → 409; `'all'` additionally needs the bundle configured AND ≥2 live
// editions. Every error carries a stable `code` (never translated client copy) so the
// web can branch on it without string-matching `message`.
//
// METADATA (decision 3, TASK_87): `{ userId, edition: <slug|'all'>, editionId: <id|''> }`
// on BOTH the session and the PaymentIntent (the refund/dispute webhook handlers see
// charges, not sessions) — the webhook grants from THIS metadata, never by re-deriving
// the edition from its current price, so a price change between checkout and webhook
// delivery can never change what was actually purchased.
//
// STRIPE CLIENT (lazy singleton): built on first use from `BillingConfig`, not at
// construction — so the module boots with NO Stripe env (lint/typecheck/build/dev and
// the non-Stripe harnesses need no key), and a request with missing config fails
// cleanly (§9) instead of the app failing to start. `apiVersion` is intentionally
// omitted so the SDK uses the account's pinned version (Stripe's recommended default).
// `BillingConfig.stripeApiBase` (test-only) redirects the SDK to a local stub server —
// see `billing.config.ts`'s header.
//
// CUSTOMER REUSE (task 6): one Stripe Customer per User, stored on
// `User.stripeCustomerId` (@unique). Created lazily on the first checkout/portal call
// and reused on every subsequent call — the row is the single source of truth, and a
// concurrent double-create is reconciled below.
// ─────────────────────────────────────────────────────────────────────────────

/** A resolved, purchasable target: the Stripe Price id + the metadata to stamp. */
interface CheckoutTarget {
  readonly priceId: string;
  /** The exact string the client sent — a slug, or `'all'`. */
  readonly edition: string;
  /** The Edition row id, or `''` for the bundle (no single Edition). */
  readonly editionId: string;
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);
  /** Lazily-built Stripe client (see `getStripe`). Undefined until first use. */
  private stripe: Stripe | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    @Inject(BILLING_CONFIG) private readonly config: BillingConfig,
    @Inject(BUNDLE_CONFIG) private readonly bundleConfig: BundleConfig,
  ) {}

  /**
   * POST /v1/billing/checkout — start a hosted Stripe Checkout for the authed user.
   *
   *   - resolve `{ edition }` (a slug, or `'all'`) → a Stripe price id, checking
   *     eligibility against the DB (never trusting a client-supplied price).
   *   - create/reuse the user's Stripe Customer, persisting `stripeCustomerId`.
   *   - create a one-time (`mode: 'payment'`) Checkout Session (customer, one
   *     server-priced line item, success/cancel URLs, `client_reference_id = userId`,
   *     metadata on both the session and the PaymentIntent).
   *   - return `{ url }` — the hosted redirect only. NO Entitlement is created.
   */
  async createCheckoutSession(
    userId: string,
    body: EditionCheckoutRequestClass,
  ): Promise<CheckoutSessionDTO> {
    // Missing secret key / return URLs → the billing surface is misconfigured on the
    // SERVER, not a client error → 500 (task 9). Guarded before any DB/Stripe work, and
    // its position (first) is unchanged from the pre-TASK_87 behaviour.
    this.assertConfigured();

    const access = await this.entitlements.getAccess(userId);
    const target = await this.resolveCheckoutTarget(body.edition, access);

    const user = await this.loadUser(userId);
    const customerId = await this.ensureStripeCustomer(user);

    const metadata = {
      userId,
      edition: target.edition,
      editionId: target.editionId,
    };

    let session: Stripe.Checkout.Session;
    try {
      session = await this.getStripe().checkout.sessions.create({
        customer: customerId,
        mode: 'payment',
        line_items: [{ price: target.priceId, quantity: 1 }],
        // The web's /billing/return (TASK_88) needs to know which edition this
        // checkout was for — stamp it on the success URL (TASK_87B decision 1),
        // never from client-supplied text, only the resolved target.
        success_url: buildCheckoutSuccessUrl(this.config.successUrl, target.edition),
        cancel_url: this.config.cancelUrl,
        // Belt-and-braces for the webhook: fulfillment maps `customer` → User via
        // stripeCustomerId, and `client_reference_id` is a fallback. Metadata is echoed
        // back on the session for triage, and ALSO stamped on the PaymentIntent (the
        // refund/dispute webhook handlers see charges, which carry the PaymentIntent's
        // metadata, not the session's).
        client_reference_id: userId,
        metadata,
        payment_intent_data: { metadata },
      });
    } catch (err) {
      throw this.toStripeHttpError('create Checkout Session', err);
    }

    if (!session.url) {
      // A created session with no hosted URL is a Stripe-side anomaly, not a client
      // error — surface a safe 502 (task 9) rather than returning an empty `url`.
      this.logger.error(
        `Checkout Session ${session.id} created without a redirect URL (user ${userId}).`,
      );
      throw new BadGatewayException('Could not start checkout. Please try again.');
    }

    return { url: session.url };
  }

  // ── Internals ───────────────────────────────────────────────────────────────

  /**
   * Resolve `edition` (a slug, or the literal `'all'`) to a purchasable
   * {@link CheckoutTarget}, or throw the matching eligibility error. Every error
   * carries a stable `code` alongside `message` (the repo's existing exception-body
   * shape — see e.g. `admin-courts.service.ts`'s `{ message, missing }`).
   *
   * Order (decision 2, docs/TASK_87_ONE_TIME_BILLING.md):
   *   slug unknown → 404 `edition_not_found`
   *   not live / unpriced → 409 `edition_not_purchasable`
   *   already owned → 409 `already_owned`
   * and for `'all'`:
   *   bundle not configured, or < 2 live editions → 409 `edition_not_purchasable`
   *   viewer already owns every edition → 409 `already_owned`
   * A viewer who owns SOME (but not all) editions may still buy the bundle (full
   * price) — only `access.allEditions` blocks it.
   */
  private async resolveCheckoutTarget(
    edition: string,
    access: Awaited<ReturnType<EntitlementsService['getAccess']>>,
  ): Promise<CheckoutTarget> {
    if (edition === 'all') {
      if (this.bundleConfig.priceCents === null || this.bundleConfig.stripePriceId === null) {
        throw new ConflictException({
          message: 'The all-editions bundle is not currently purchasable.',
          code: 'edition_not_purchasable',
        });
      }
      const liveCount = await this.prisma.edition.count({ where: { status: 'live' } });
      if (liveCount < 2) {
        throw new ConflictException({
          message: 'The all-editions bundle is not currently purchasable.',
          code: 'edition_not_purchasable',
        });
      }
      if (access.allEditions) {
        throw new ConflictException({
          message: 'You already own every edition.',
          code: 'already_owned',
        });
      }
      return { priceId: this.bundleConfig.stripePriceId, edition: 'all', editionId: '' };
    }

    const row = await this.prisma.edition.findUnique({ where: { slug: edition } });
    if (!row) {
      throw new NotFoundException({
        message: `Edition "${edition}" was not found.`,
        code: 'edition_not_found',
      });
    }
    if (row.status !== 'live' || row.priceCents === null || row.stripePriceId === null) {
      throw new ConflictException({
        message: `Edition "${edition}" is not currently purchasable.`,
        code: 'edition_not_purchasable',
      });
    }
    if (ownsEdition(access, row.id)) {
      throw new ConflictException({
        message: `You already own the "${edition}" edition.`,
        code: 'already_owned',
      });
    }
    return { priceId: row.stripePriceId, edition: row.slug, editionId: row.id };
  }

  /**
   * Account-level server-misconfig guard: no secret key / no return URLs → 500
   * (task 9). Does NOT check any specific edition's price — that's
   * `resolveCheckoutTarget`, run right after this.
   */
  private assertConfigured(): void {
    if (!this.config.configuredForCheckout) {
      this.logger.error(
        'Billing is not configured (STRIPE_SECRET_KEY / return URLs missing).',
      );
      throw new InternalServerErrorException('Billing is not configured.');
    }
  }

  /**
   * Load the authed user's billing-relevant fields. A valid token whose User row is
   * gone is a STALE identity → 401 (the same rule MeService uses), not a 404.
   */
  private async loadUser(
    userId: string,
  ): Promise<{ id: string; email: string; name: string | null; stripeCustomerId: string | null }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, stripeCustomerId: true },
    });
    if (!user) {
      throw new UnauthorizedException('Session is no longer valid.');
    }
    return user;
  }

  /**
   * Create-or-reuse the user's Stripe Customer and persist `stripeCustomerId`.
   *
   *   - already has an id → reuse it (no Stripe call, no write).
   *   - otherwise create a Stripe Customer (email + userId metadata for support/
   *     reconciliation) and store the id on the User row.
   *
   * CONCURRENCY: `stripeCustomerId` is `@unique`. If two requests race and both create
   * a customer, the second `update` hits the unique constraint (P2002); we re-read the
   * row and reuse whichever id won, so we never return a customer id that isn't the
   * one persisted. (The orphaned Stripe customer created by the loser is harmless and
   * left for later reconciliation — deleting it isn't in scope here.)
   */
  private async ensureStripeCustomer(user: {
    id: string;
    email: string;
    name: string | null;
    stripeCustomerId: string | null;
  }): Promise<string> {
    if (user.stripeCustomerId) {
      return user.stripeCustomerId;
    }

    let customer: Stripe.Customer;
    try {
      customer = await this.getStripe().customers.create({
        email: user.email,
        name: user.name ?? undefined,
        // Reverse link for support/reconciliation; the authoritative link is the
        // `stripeCustomerId` column, resolved by the webhook.
        metadata: { userId: user.id },
      });
    } catch (err) {
      throw this.toStripeHttpError('create Stripe Customer', err);
    }

    try {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { stripeCustomerId: customer.id },
      });
      return customer.id;
    } catch (err) {
      // A concurrent request already stored a customer id (unique violation) — reuse
      // the persisted one so the row stays the single source of truth.
      if (this.isUniqueViolation(err)) {
        const fresh = await this.prisma.user.findUnique({
          where: { id: user.id },
          select: { stripeCustomerId: true },
        });
        if (fresh?.stripeCustomerId) {
          return fresh.stripeCustomerId;
        }
      }
      throw err;
    }
  }

  /** Prisma P2002 = unique-constraint violation (the concurrent-create race). */
  private isUniqueViolation(err: unknown): boolean {
    return (
      typeof err === 'object' &&
      err !== null &&
      (err as { code?: string }).code === 'P2002'
    );
  }

  /**
   * Lazily build (and cache) the Stripe client from config. Called only AFTER
   * `assertConfigured`, so `stripeSecretKey` is non-empty here. `apiVersion` is
   * omitted so the SDK uses the account's pinned version. `stripeApiBase` (test-only)
   * redirects the client to a local stub server — see `billing.config.ts`.
   */
  private getStripe(): Stripe {
    if (!this.stripe) {
      this.stripe = new Stripe(
        this.config.stripeSecretKey,
        this.config.stripeApiBase
          ? {
              host: this.config.stripeApiBase.host,
              port: this.config.stripeApiBase.port,
              protocol: this.config.stripeApiBase.protocol,
            }
          : undefined,
      );
    }
    return this.stripe;
  }

  /**
   * Map a thrown Stripe error to a SAFE HTTP exception (task 9): log the raw detail
   * internally, but never leak Stripe's message/secrets to the client. A Stripe API
   * error becomes a 502 (upstream provider failure); anything else a generic 500.
   */
  private toStripeHttpError(action: string, err: unknown): Error {
    const detail = err instanceof Error ? err.message : String(err);
    this.logger.error(`Stripe failure while trying to ${action}: ${detail}`);
    if (err instanceof Stripe.errors.StripeError) {
      return new BadGatewayException(
        'The payment provider is currently unavailable. Please try again.',
      );
    }
    return new InternalServerErrorException('Could not process the billing request.');
  }
}
