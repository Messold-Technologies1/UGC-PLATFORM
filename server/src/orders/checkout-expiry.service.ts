import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { SentryCron } from '@sentry/nestjs';
import { PrismaService } from '../prisma/prisma.service';
import { WalletService } from '../wallet/wallet.service';
import {
  CRON_TIMEZONE,
  RECONCILE_BACKSTOP_CRON,
} from '../util/reconcile-schedule';

/** Orders reclaimed per run. A bound, not a target — the set should be tiny. */
export const CHECKOUT_EXPIRY_MAX_PER_RUN = 500;

/**
 * Minutes an unpaid checkout is left alone before its credit is reclaimed.
 *
 * Short on purpose. To the brand the order was never placed, so the money
 * should be theirs to spend on a different creator rather than something they
 * have to ask support about — which is how this surfaced.
 *
 * Half an hour is safe here specifically because the app never hands out a
 * Razorpay payment link. Orders are created through the Orders API, which has
 * no `expire_by`, so the charge technically stays payable forever; but the
 * only place that `razorpayOrderId` is ever re-surfaced is the pending-order
 * reuse path, and that refuses a credit-reserved order outright. So a brand
 * cannot return to an abandoned credit checkout through the product at all —
 * they would have to still have the Razorpay modal open from before, or their
 * bank has to authorise late (which Razorpay honours for as long as the
 * Dashboard's auto-capture timeout allows — up to three days).
 *
 * This window does not have to cover that case. `markPaidFromWebhook` settles
 * a capture that lands after this sweep: it revives the order if the credit
 * can be re-reserved, and otherwise puts the captured amount into the brand's
 * Credits balance, where every other return on this platform goes. So the only
 * cost of expiring early is the rare revived order, not stranded money.
 *
 * Tunable without a deploy if real traffic says otherwise.
 */
export const DEFAULT_CHECKOUT_EXPIRY_MINUTES = 30;

/**
 * Returns the store credit held by checkouts that were never paid for.
 *
 * Credit is reserved — actually debited — the moment a credit checkout creates
 * the order, because it reduces what Razorpay is asked to charge. Three paths
 * returned it, and only one covered a failure: the `payment.failed` webhook.
 * Razorpay never sends that when the brand simply abandons the payment, so an
 * abandoned checkout held the credit forever, and nothing expired the order.
 *
 * The cost was not only the locked money. `createCheckout` refuses to reuse a
 * credit-reserved pending order, correctly, because its Razorpay charge was
 * for the discounted amount — so the brand's next attempt billed the full
 * price while their credit stayed stranded against the dead order. They paid
 * twice over.
 *
 * Scoped to orders that actually reserved credit. Expiring every unpaid order
 * would be a far larger behavioural change than the problem calls for, and
 * there is nothing to return on an order that reserved nothing.
 */
@Injectable()
export class CheckoutExpiryService {
  private readonly logger = new Logger(CheckoutExpiryService.name);
  /** Guards against a slow run overlapping the next tick in one process. */
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly wallet: WalletService,
  ) {}

  /**
   * The window, from CHECKOUT_EXPIRY_MINUTES.
   *
   * Floored at five minutes: a window shorter than a payment attempt would
   * reclaim credit from brands who are still on the Razorpay screen. Anything
   * unreadable falls back rather than throwing, since a typo in a deploy
   * variable should not stop the sweep running at all.
   */
  private windowMinutes(): number {
    const raw = this.config.get<string | number>(
      'CHECKOUT_EXPIRY_MINUTES',
      DEFAULT_CHECKOUT_EXPIRY_MINUTES,
    );
    const minutes = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isFinite(minutes) || minutes < 5) {
      return DEFAULT_CHECKOUT_EXPIRY_MINUTES;
    }
    return Math.floor(minutes);
  }

  @Cron(RECONCILE_BACKSTOP_CRON, { timeZone: CRON_TIMEZONE })
  @SentryCron('checkout-expiry', {
    // Nest accepts 6-field (second-precision) expressions; Sentry monitors
    // take standard 5-field crontab, so the equivalent is spelled out.
    schedule: { type: 'crontab', value: '0 * * * *' },
    timezone: CRON_TIMEZONE,
  })
  async run(): Promise<{ expired: number }> {
    if (this.running) return { expired: 0 };
    this.running = true;

    try {
      const cutoff = new Date(Date.now() - this.windowMinutes() * 60_000);
      const candidates = await this.prisma.order.findMany({
        where: {
          status: 'PENDING_PAYMENT',
          paidAt: null,
          creditsAppliedPaise: { gt: 0 },
          createdAt: { lt: cutoff },
        },
        select: {
          id: true,
          brandId: true,
          agencyId: true,
          creditsAppliedPaise: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
        take: CHECKOUT_EXPIRY_MAX_PER_RUN,
      });

      let expired = 0;
      for (const order of candidates) {
        if (await this.expireOne(order)) expired += 1;
      }

      if (expired > 0) {
        this.logger.log(
          `checkout-expiry: reclaimed ${expired} abandoned checkout(s)`,
        );
      }
      return { expired };
    } finally {
      this.running = false;
    }
  }

  private async expireOne(order: {
    id: string;
    brandId: string | null;
    agencyId: string | null;
    creditsAppliedPaise: number;
    createdAt: Date;
  }): Promise<boolean> {
    if (!order.brandId && !order.agencyId) {
      // Credit only exists on a brand or agency wallet, so an order with
      // neither cannot have reserved any. Nothing to return.
      return false;
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Conditional write, not a read-then-write: a capture can land between
        // the query above and this transaction, and the status is what decides
        // who owns the money. If the row is no longer PENDING_PAYMENT the
        // brand paid, and the reservation is theirs to have spent.
        const { count } = await tx.order.updateMany({
          where: { id: order.id, status: 'PENDING_PAYMENT', paidAt: null },
          data: { status: 'PAYMENT_EXPIRED' as never },
        });
        if (count === 0) return false;

        // The order moves either way; the credit moves only once. A re-price
        // may already have returned this reservation while leaving the order
        // pending.
        if (await this.wallet.hasCheckoutReversal(order.id, tx)) {
          this.logger.warn(
            `checkout-expiry: order ${order.id} expired, reservation already returned`,
          );
          return true;
        }

        await this.wallet.releaseCheckoutReservation(
          {
            brandId: order.brandId,
            agencyId: order.agencyId,
            orderId: order.id,
            amountPaise: order.creditsAppliedPaise,
          },
          tx,
        );

        this.logger.log(
          `checkout-expiry: order ${order.id} expired, returned ` +
            `${order.creditsAppliedPaise} paise reserved at ${order.createdAt.toISOString()}`,
        );
        return true;
      });
    } catch (err) {
      // One bad row must not stop the sweep: the rest of the set is other
      // brands' money.
      this.logger.error(
        `checkout-expiry: failed to expire order ${order.id}: ${(err as Error)?.message}`,
      );
      return false;
    }
  }
}
