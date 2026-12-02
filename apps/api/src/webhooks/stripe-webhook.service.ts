import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import Stripe from 'stripe';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BILLING_CONFIG, type BillingConfig } from '../billing/billing.config';

// ─────────────────────────────────────────────────────────────────────────────
// StripeWebhookService — the ONE place a Stripe event fulfils or revokes an
// Entitlement (Feature 66, intake §5.3 / §2.3; TASK_87 reworked fulfillment to the
// one-time per-edition/bundle purchase model — subscription handling removed, there
// were no paying users yet). Public, signature-verified, idempotent.
//
// RESPONSIBILITIES (kept centralized + testable — prompt task 8):
//   1. Verify the `Stripe-Signature` header against the RAW body + STRIPE_WEBHOOK_SECRET
//      (constructEvent). A bad/missing signature → 400 BEFORE any DB work; the raw
//      Stripe error is logged, never returned.
//   2. Idempotency: record `event.id` in ProcessedWebhookEvent FIRST, inside the same
//      transaction as the write. A duplicate delivery hits the PK (P2002) and is a 200
//      no-op — no double-grant. `Entitlement.providerPurchaseId @unique` is the second
//      anchor (upsert), so even a distinct event for the same purchase can't double-grant.
//   3. Fulfil / revoke: create or revoke Entitlement rows per event type.
//
// EFFECTIVE-ACCESS DERIVATION IS NOT HERE. This service only WRITES Entitlement rows;
// "is the user premium? which editions does it own?" stays in EntitlementsService
// (read-only). A row written here with status=active/refunded/revoked is picked up by
// the next `/v1/me` or `/v1/editions` read.
//
// STRIPE CLIENT: lazy singleton built from BillingConfig (same idiom as BillingService),
// so the module boots with no Stripe env and only builds a client when a real event
// arrives. `apiVersion` omitted → the account's pinned version (Stripe's default). No
// event handled here ever needs to CALL Stripe (unlike the old subscription-period-end
// lookup) — every fact needed is already on the webhook payload — so the client exists
// only for `webhooks.constructEvent`.
//
// GRANT SOURCE OF TRUTH (decision 4, TASK_87): the grant reads `session.metadata.edition`
// / `.editionId` — the values `BillingService` stamped AT CHECKOUT TIME — never the
// Edition row's CURRENT price/status. A price change (or even an edition being
// unpublished) between checkout and webhook delivery must not change what was actually
// purchased and paid for.
//
// EDITION VERIFICATION BEFORE GRANTING (TASK_87B decision 2): a non-bundle grant looks
// the Edition up by `metadata.editionId` and requires its slug to still equal
// `metadata.edition` before writing anything. Without this, a stale/forged id would hit
// the Entitlement's FK constraint mid-transaction, rolling back the ENTIRE event
// (including the idempotency row) and returning a 500 — which Stripe would then retry
// forever. A failed lookup/mismatch here is instead a logged, recorded 200 no-op, same
// as every other "well-formed but unresolvable" case this service handles.
// ─────────────────────────────────────────────────────────────────────────────

/** Provider tag for the ProcessedWebhookEvent ledger (shared table, future IAP/CRM differ). */
const PROVIDER = 'stripe';

/** The event types this feature fulfils/revokes. Everything else is a recorded 200 no-op. */
const SUPPORTED_EVENTS = new Set<Stripe.Event['type']>([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'charge.refunded',
  'charge.dispute.created',
]);

@Injectable()
export class StripeWebhookService {
  private readonly logger = new Logger(StripeWebhookService.name);
  /** Lazily-built Stripe client (see `getStripe`). Undefined until first use. */
  private stripe: Stripe | undefined;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(BILLING_CONFIG) private readonly config: BillingConfig,
  ) {}

  /**
   * Handle one raw webhook request. `rawBody` is the exact bytes Stripe signed (captured
   * by `rawBody: true` in main.ts); `signature` is the `Stripe-Signature` header.
   *
   * Contract (task 4):
   *   - webhook not configured (no secret)      → 500 (safe message), before any Stripe call
   *   - missing/invalid signature or empty body → 400 (safe message), before any DB work
   *   - duplicate event                         → 200 no-op (idempotent)
   *   - accepted event (supported or not)       → 200 quickly (recorded either way)
   *
   * We DELIBERATELY do not throw on an unsupported or unresolvable-but-well-formed event
   * (it's recorded and 200'd) so Stripe does not retry forever — only a genuine internal
   * bug (unexpected DB failure) escapes as a 500 that Stripe may legitimately retry.
   */
  async handleEvent(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ): Promise<{ received: true }> {
    // Server-misconfig guard — the webhook can't verify anything without its secret.
    // A 500 here is correct: it's OUR misconfiguration, not the caller's fault. (We keep
    // the message generic; the log has the detail.)
    if (!this.config.configuredForWebhook) {
      this.logger.error(
        'Stripe webhook received but not configured (STRIPE_WEBHOOK_SECRET / STRIPE_SECRET_KEY missing).',
      );
      throw new InternalServerErrorException('Webhook is not configured.');
    }

    // 1. Verify signature over the RAW body. Any failure (missing header, empty/absent
    //    raw body, bad signature, malformed JSON) is a client-side 400 — we never touch
    //    the DB for an unverified payload. The raw Stripe error is logged, not returned.
    const event = this.verifySignature(rawBody, signature);

    // 2. Idempotency + fulfillment in ONE transaction. Record the event id FIRST; if it
    //    already exists (P2002 on the PK) the whole thing is a no-op 200.
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.processedWebhookEvent.create({
          data: { id: event.id, provider: PROVIDER, type: event.type },
        });
        // The create above committed us to processing this event exactly once. Do the
        // fulfillment/revocation write in the SAME transaction, so a mid-way failure
        // rolls BOTH back and Stripe's retry re-processes cleanly (§2.3).
        await this.processEvent(tx, event);
      });
    } catch (err) {
      if (this.isUniqueViolation(err)) {
        // The event id already exists → we've processed this delivery before. No-op 200.
        this.logger.log(`Duplicate Stripe event ${event.id} (${event.type}) — no-op.`);
        return { received: true };
      }
      // A real internal failure (DB down, unexpected shape mid-write). Let it surface as
      // a 500 so Stripe RETRIES — the transaction rolled back, so a retry is safe.
      this.logger.error(
        `Failed to process Stripe event ${event.id} (${event.type}): ${describe(err)}`,
      );
      throw new InternalServerErrorException('Could not process the webhook.');
    }

    return { received: true };
  }

  // ── Signature verification ────────────────────────────────────────────────────

  /**
   * `stripe.webhooks.constructEvent(rawBody, signature, secret)` — verifies the HMAC in
   * `Stripe-Signature` against the raw bytes and parses the event. Anything wrong (no
   * body, no signature, tampered payload, replayed-too-late timestamp) throws; we map ALL
   * of it to a single safe 400 and log the real reason internally (task 6 — no leak).
   */
  private verifySignature(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ): Stripe.Event {
    if (!rawBody || rawBody.length === 0) {
      // No raw body reached us — either not sent, or a parser consumed it. Client-side 400.
      this.logger.warn('Stripe webhook rejected: missing/empty raw request body.');
      throw new BadRequestException('Invalid webhook payload.');
    }
    if (!signature) {
      this.logger.warn('Stripe webhook rejected: missing Stripe-Signature header.');
      throw new BadRequestException('Missing signature.');
    }
    try {
      return this.getStripe().webhooks.constructEvent(
        rawBody,
        signature,
        this.config.stripeWebhookSecret,
      );
    } catch (err) {
      // Bad signature / tampered body / wrong secret. Log the detail; return a safe 400.
      this.logger.warn(`Stripe webhook signature verification failed: ${describe(err)}`);
      throw new BadRequestException('Invalid signature.');
    }
  }

  // ── Event routing ───────────────────────────────────────────────────────────

  /**
   * Route a verified event to its handler. Unsupported types are a recorded 200 no-op
   * (already recorded by the caller's `create`) — we don't throw, so Stripe won't retry
   * events we simply don't act on. This now includes every REMOVED subscription event
   * (`invoice.paid`, `customer.subscription.*`, …) — they fall through here cleanly;
   * no code anywhere creates a subscription entitlement any more (the `subscription`
   * `EntitlementKind` itself stays in the schema for data compatibility with any
   * historical row, CLAUDE.md §7).
   */
  private async processEvent(
    tx: Prisma.TransactionClient,
    event: Stripe.Event,
  ): Promise<void> {
    if (!SUPPORTED_EVENTS.has(event.type)) {
      this.logger.log(`Recorded unsupported Stripe event ${event.id} (${event.type}) — no-op.`);
      return;
    }

    switch (event.type) {
      case 'checkout.session.completed':
        await this.onCheckoutCompleted(tx, event.data.object);
        break;
      case 'checkout.session.async_payment_succeeded':
        await this.onAsyncPaymentSucceeded(tx, event.data.object);
        break;
      case 'checkout.session.async_payment_failed':
        this.onAsyncPaymentFailed(event.data.object);
        break;
      case 'charge.refunded':
        await this.onChargeRefunded(tx, event.data.object);
        break;
      case 'charge.dispute.created':
        await this.onDisputeCreated(tx, event.data.object);
        break;
      default:
        // Unreachable given SUPPORTED_EVENTS; keeps the switch exhaustive.
        this.logger.log(`No handler for supported event ${event.type} — no-op.`);
    }
  }

  // ── A. checkout.session.completed / async_payment_succeeded → grant ──────────

  /**
   * A completed Checkout Session. One-time purchases only now (`mode: 'payment'`) — a
   * `mode: 'subscription'` session (impossible going forward, since checkout no longer
   * offers one, but a stale/replayed historical event could still carry one) is a clean
   * no-op, not an error.
   *
   * Some payment methods (bank transfers, etc.) settle asynchronously: `payment_status`
   * is `'unpaid'` at `.completed` time and the ACTUAL grant arrives later via
   * `checkout.session.async_payment_succeeded` (same session shape) — so we only grant
   * here when `payment_status === 'paid'`; otherwise we wait for that follow-up event.
   */
  private async onCheckoutCompleted(
    tx: Prisma.TransactionClient,
    session: Stripe.Checkout.Session,
  ): Promise<void> {
    if (session.mode !== 'payment') {
      this.logger.log(
        `checkout.session.completed ${session.id}: mode=${session.mode} — not a one-time ` +
          'purchase (subscriptions are no longer offered). No-op.',
      );
      return;
    }
    if (session.payment_status !== 'paid') {
      this.logger.log(
        `checkout.session.completed ${session.id}: payment_status=${session.payment_status} — ` +
          'awaiting async payment resolution. No-op.',
      );
      return;
    }
    await this.grantFromSession(tx, session);
  }

  /** The async counterpart of the above — same session shape, already `payment_status: 'paid'`. */
  private async onAsyncPaymentSucceeded(
    tx: Prisma.TransactionClient,
    session: Stripe.Checkout.Session,
  ): Promise<void> {
    await this.grantFromSession(tx, session);
  }

  /** An async payment method ultimately failed — nothing to grant; log + ack. */
  private onAsyncPaymentFailed(session: Stripe.Checkout.Session): void {
    this.logger.log(
      `checkout.session.async_payment_failed ${session.id} ` +
        `(user ${session.metadata?.userId ?? session.client_reference_id ?? 'unknown'}) — ` +
        'async payment failed, no grant.',
    );
  }

  /**
   * Shared grant path for a paid one-time Checkout Session. Resolves the user, then
   * grants from `session.metadata` — NEVER by re-querying the Edition's current price
   * (decision 4: a price change between checkout and webhook must not matter).
   *
   *   - `metadata.edition === 'all'`         → `lifetime_unlock`, `editionId = null`
   *     (the existing "every edition, including ones created later" kind/shape —
   *     CLAUDE.md §13 "Access" — reused as-is for the bundle; no new kind needed).
   *   - `metadata.edition === <slug>`, with a non-empty `metadata.editionId` that
   *     resolves to a real Edition whose CURRENT slug still equals `metadata.edition`
   *     → `edition_unlock` for that one Edition.
   *
   * A session with no `metadata.edition`, a non-`'all'` edition with no
   * `metadata.editionId`, or an `editionId` that doesn't resolve/match, is
   * malformed/unresolvable (should never happen for a session `BillingService`
   * created, but a stale id must never reach the Entitlement FK) — logged with
   * context, acked 200, nothing written. The anchor for `upsert` is the PaymentIntent
   * id (durable across replays), falling back to the session id only if somehow absent.
   */
  private async grantFromSession(
    tx: Prisma.TransactionClient,
    session: Stripe.Checkout.Session,
  ): Promise<void> {
    const customerId = stringId(session.customer);
    const userId = await this.resolveUserId(tx, session.client_reference_id, customerId);
    if (!userId) {
      this.logger.warn(
        `${session.id}: could not resolve a User (client_reference_id=` +
          `${session.client_reference_id ?? 'null'}, customer=${customerId ?? 'null'}). No-op.`,
      );
      return;
    }

    const edition = session.metadata?.edition;
    if (!edition) {
      this.logger.warn(`${session.id}: no metadata.edition on a paid session. No-op.`);
      return;
    }

    const paymentIntentId = stringId(session.payment_intent);
    const purchaseId = paymentIntentId ?? session.id;
    const metadata = this.baseMetadata(session.id, 'checkout.session.completed', { edition });

    if (edition === 'all') {
      await this.upsertEntitlement(tx, {
        userId,
        kind: 'lifetime_unlock',
        purchaseId,
        customerId,
        editionId: null,
        metadata,
      });
      this.logger.log(`Granted all-editions bundle to user ${userId} (session ${session.id}).`);
      return;
    }

    const editionId = session.metadata?.editionId;
    if (!editionId) {
      this.logger.warn(
        `${session.id}: metadata.edition="${edition}" has no metadata.editionId. No-op.`,
      );
      return;
    }

    // Verify the edition BEFORE granting (TASK_87B decision 2): `editionId` is
    // required by the Entitlement FK, so a stale/forged/deleted id would otherwise
    // violate the constraint mid-transaction, rolling back the whole event (including
    // the `ProcessedWebhookEvent` row) and surfacing a 500 that Stripe retries forever.
    // We also require the id's CURRENT slug to still match `metadata.edition` — if
    // neither holds, log and ack 200 with nothing created; we never grant by
    // re-deriving the edition from the id alone (decision 4: only what was actually
    // paid for, per the checkout-time metadata, is ever granted).
    // Verify the edition BEFORE granting (TASK_87B decision 2): `editionId` is
    // required by the Entitlement FK, so a stale/forged/deleted id would otherwise
    // violate the constraint mid-transaction, rolling back the whole event (including
    // the `ProcessedWebhookEvent` row) and surfacing a 500 that Stripe retries forever.
    // We also require the id's CURRENT slug to still match `metadata.edition` — if
    // neither holds, log and ack 200 with nothing created; we never grant by
    // re-deriving the edition from the id alone (decision 4: only what was actually
    // paid for, per the checkout-time metadata, is ever granted).
    const editionRow = await tx.edition.findUnique({
      where: { id: editionId },
      select: { id: true, slug: true },
    });
    if (!editionRow || editionRow.slug !== edition) {
      this.logger.warn(
        `${session.id}: metadata.editionId="${editionId}" does not resolve to edition ` +
          `"${edition}" (found: ${editionRow ? `"${editionRow.slug}"` : 'none'}). No-op.`,
      );
      return;
    }

    await this.upsertEntitlement(tx, {
      userId,
      kind: 'edition_unlock',
      purchaseId,
      customerId,
      editionId,
      metadata,
    });
    this.logger.log(
      `Granted edition "${edition}" to user ${userId} (session ${session.id}).`,
    );
  }

  // ── B. charge.refunded / charge.dispute.created → revoke ──────────────────────

  /**
   * A refunded charge. Revoke the entitlement whose providerPurchaseId is the charge's
   * PaymentIntent (the same anchor every one-time grant above is upserted under).
   * status=refunded so effective access drops immediately. Matched only when the charge
   * is fully refunded — a partial refund is ambiguous, so we still revoke (a refund of a
   * purchase means the access is no longer owed); documented in the intake note.
   */
  private async onChargeRefunded(
    tx: Prisma.TransactionClient,
    charge: Stripe.Charge,
  ): Promise<void> {
    const paymentIntentId = stringId(charge.payment_intent);
    await this.revokeByPurchase(tx, paymentIntentId, 'refunded', 'refund', charge.id);
  }

  /**
   * A dispute/chargeback opened on a charge. Same effect as a refund — revoke the
   * entitlement (status=revoked, reason=chargeback). Matched by the charge's PaymentIntent.
   */
  private async onDisputeCreated(
    tx: Prisma.TransactionClient,
    dispute: Stripe.Dispute,
  ): Promise<void> {
    const paymentIntentId = stringId(dispute.payment_intent);
    await this.revokeByPurchase(tx, paymentIntentId, 'revoked', 'chargeback', dispute.id);
  }

  // ── Entitlement write helpers (centralized — task 8) ──────────────────────────

  /**
   * Create-or-refresh an active entitlement keyed on `providerPurchaseId @unique`.
   * Re-delivery of the same purchase (duplicate event id, OR a distinct event for the
   * same PaymentIntent, e.g. `.completed` followed by a replay) is an idempotent no-op
   * update — one-time purchases never expire and never need "reactivating": a genuinely
   * NEW purchase (a fresh PaymentIntent, e.g. buying again after a refund) always gets
   * its own row via the `create` branch.
   */
  private async upsertEntitlement(
    tx: Prisma.TransactionClient,
    args: {
      userId: string;
      kind: 'lifetime_unlock' | 'edition_unlock';
      purchaseId: string;
      customerId: string | null;
      editionId: string | null;
      metadata: Prisma.InputJsonValue;
    },
  ): Promise<void> {
    const { userId, kind, purchaseId, customerId, editionId, metadata } = args;

    await tx.entitlement.upsert({
      where: { providerPurchaseId: purchaseId },
      create: {
        userId,
        kind,
        status: 'active',
        source: 'stripe_web',
        startsAt: new Date(),
        expiresAt: null,
        providerCustomerId: customerId,
        providerSubscriptionId: null,
        providerPurchaseId: purchaseId,
        editionId,
        metadata,
      },
      update: {
        // Idempotent refresh — userId/kind/editionId stay stable for the same purchase.
        providerCustomerId: customerId,
        metadata,
      },
    });
  }

  /**
   * Revoke the entitlement matching `purchaseId` (a PaymentIntent id) for a refund/dispute.
   * Only flips rows still `active` (audit stays truthful; a re-delivered refund is a no-op).
   */
  private async revokeByPurchase(
    tx: Prisma.TransactionClient,
    purchaseId: string | null,
    status: 'refunded' | 'revoked',
    reason: 'refund' | 'chargeback',
    sourceEventObjectId: string,
  ): Promise<void> {
    if (!purchaseId) {
      this.logger.warn(
        `${reason} event ${sourceEventObjectId}: no payment_intent to match an entitlement. No-op.`,
      );
      return;
    }
    const result = await tx.entitlement.updateMany({
      where: { providerPurchaseId: purchaseId, status: 'active' },
      data: { status, revokedAt: new Date(), revokedReason: reason },
    });
    this.logger.log(
      `${reason} on purchase ${purchaseId} — revoked ${result.count} entitlement row(s).`,
    );
  }

  // ── Resolution + Stripe helpers ───────────────────────────────────────────────

  /**
   * Resolve the owning User id. Prefer the `client_reference_id` we stamped at checkout
   * (= userId) — but VERIFY it points at a real User (a forged/stale value must not create
   * a dangling entitlement). Fall back to `customer` (cus_…) → User.stripeCustomerId. Null
   * when neither resolves.
   */
  private async resolveUserId(
    tx: Prisma.TransactionClient,
    clientReferenceId: string | null | undefined,
    customerId: string | null,
  ): Promise<string | null> {
    if (clientReferenceId) {
      const byRef = await tx.user.findUnique({
        where: { id: clientReferenceId },
        select: { id: true },
      });
      if (byRef) return byRef.id;
    }
    if (customerId) {
      const byCustomer = await tx.user.findUnique({
        where: { stripeCustomerId: customerId },
        select: { id: true },
      });
      if (byCustomer) return byCustomer.id;
    }
    return null;
  }

  /**
   * Minimal, secret-free metadata: which Stripe object + event drove this write, plus any
   * caller-supplied EXTRA fields (coarse booleans/strings, never a provider id — the same
   * privacy bar as the rest of this blob).
   */
  private baseMetadata(
    objectId: string,
    eventType: string,
    extra?: Record<string, Prisma.InputJsonValue>,
  ): Prisma.InputJsonValue {
    return { stripeObjectId: objectId, eventType, ...extra };
  }

  /** Prisma P2002 = unique-constraint violation (duplicate event id, or purchase race). */
  private isUniqueViolation(err: unknown): boolean {
    return (
      err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
    );
  }

  /**
   * Lazily build (and cache) the Stripe client from config. Only called AFTER the
   * `configuredForWebhook` guard, so `stripeSecretKey` is non-empty. `apiVersion` omitted
   * so the SDK uses the account's pinned version. `stripeApiBase` (test-only) would
   * redirect this client too, but no handler here ever calls out to Stripe — it exists
   * solely for `webhooks.constructEvent`, which makes no network call either way.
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
}

// ── Module-private pure helpers (no `this`; keeps the class lean + unit-testable) ──

/** A Stripe field is often `string | { id } | null`. Normalize to the id string or null. */
function stringId(value: string | { id?: string } | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  return typeof value.id === 'string' ? value.id : null;
}

/** Error → safe string for logs (never surfaced to the client). */
function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
