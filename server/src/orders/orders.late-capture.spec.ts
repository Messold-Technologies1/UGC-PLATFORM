import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';

const captureException = jest.fn();
const captureMessage = jest.fn();
// Only the two reporting calls are stubbed: the rest of the module is kept so
// the `@SentryCron` decorators on services this file pulls in still resolve.
jest.mock('@sentry/nestjs', () => ({
  ...jest.requireActual<Record<string, unknown>>('@sentry/nestjs'),
  captureException: (...args: unknown[]) => {
    captureException(...args);
  },
  captureMessage: (...args: unknown[]) => {
    captureMessage(...args);
  },
}));

/**
 * `payment.captured` arriving for an order that is no longer awaiting payment.
 *
 * Razorpay Orders never expire, so the charge outlives the checkout. How far
 * it outlives it is the Dashboard's auto-capture timeout: at 12 minutes a
 * capture could never outrun the 30-minute reclaim sweep and Razorpay
 * auto-refunded late authorisations itself; at the 3-day maximum it routinely
 * does, and the money is ours to give back.
 */
describe('OrdersService late capture', () => {
  type FindUniqueArgs = {
    where?: { razorpayOrderId?: string; id?: string };
    select?: Record<string, unknown>;
  };

  const EXPIRED_WITH_CREDIT = {
    id: 'order-1',
    status: 'PAYMENT_EXPIRED',
    expectedAmountPaise: 150_000,
    creditsAppliedPaise: 50_000,
    brandId: 'brand-1',
    agencyId: null,
    couponId: null,
    discountAmountPaise: 0,
    razorpayPaymentId: null,
    razorpayRefundId: null,
  };

  /** The Razorpay charge is the part credit did not cover. */
  const CHARGE_PAISE =
    EXPIRED_WITH_CREDIT.expectedAmountPaise -
    EXPIRED_WITH_CREDIT.creditsAppliedPaise;

  function makeService(options?: {
    order?: Record<string, unknown> | null;
    /** Rows the conditional revival write claims. 0 = someone else won. */
    claimedRows?: number;
    reserveForCheckout?: jest.Mock;
    refundPayment?: jest.Mock;
    autoRefundEnabled?: string;
  }) {
    const order = options?.order ?? EXPIRED_WITH_CREDIT;

    const tx = {
      order: {
        updateMany: jest.fn(() =>
          Promise.resolve({ count: options?.claimedRows ?? 1 }),
        ),
      },
    };
    const prisma = {
      order: {
        findUnique: jest.fn((args: FindUniqueArgs) => {
          if (args?.where?.razorpayOrderId) return Promise.resolve(order);
          return Promise.resolve(null);
        }),
        update: jest.fn(() => Promise.resolve({})),
      },
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => {
        // Prisma rolls the whole interactive transaction back when the
        // callback throws, so the mock must let the throw through.
        return Promise.resolve(fn(tx));
      }),
    };

    const refundPayment =
      options?.refundPayment ??
      jest.fn(() =>
        Promise.resolve({
          id: 'rfnd_1',
          status: 'processed',
          speedProcessed: 'instant',
        }),
      );
    const razorpay = {
      refundPayment,
      getKeyMode: jest.fn(() => 'live' as const),
    };

    const reserveForCheckout = options?.reserveForCheckout ?? jest.fn();
    const wallet = { reserveForCheckout };

    const service = new OrdersService(
      prisma as never,
      razorpay as never,
      {} as never, // orderRealtime
      {} as never, // storage
      {} as never, // brandAccess
      {} as never, // watermarkQueue
      {} as never, // orderPortfolioSync
      { recordRedemption: jest.fn() } as never, // coupons
      wallet as never,
      { emit: jest.fn().mockResolvedValue(undefined) } as never, // events
      {
        get: (key: string) =>
          key === 'RAZORPAY_AUTO_REFUND_LATE_CAPTURES'
            ? options?.autoRefundEnabled
            : undefined,
      } as never,
      { enabledFor: jest.fn(() => false) } as never, // metaCapi
    );

    return { service, prisma, tx, refundPayment, reserveForCheckout };
  }

  function capture(
    service: OrdersService,
    overrides?: { amountPaise?: number },
  ) {
    return service.markPaidFromWebhook({
      razorpayOrderId: 'rzp_order_1',
      razorpayPaymentId: 'pay_1',
      paidAt: new Date('2026-12-20T10:00:00Z'),
      amountPaise: overrides?.amountPaise ?? CHARGE_PAISE,
    });
  }

  beforeEach(() => {
    captureException.mockClear();
    captureMessage.mockClear();
  });

  describe('webhook replay', () => {
    it('ignores a redelivery of a capture already recorded on the order', async () => {
      const { service, refundPayment, prisma } = makeService({
        order: {
          ...EXPIRED_WITH_CREDIT,
          status: 'BRIEF_SUBMISSION_PENDING',
          razorpayPaymentId: 'pay_1',
        },
      });

      await expect(capture(service)).resolves.toBeNull();

      // The money is the brand's order, not a refund we owe.
      expect(refundPayment).not.toHaveBeenCalled();
      expect(prisma.order.update).not.toHaveBeenCalled();
      expect(captureException).not.toHaveBeenCalled();
    });
  });

  describe('reviving an expired checkout', () => {
    it('marks the order paid and re-reserves the credit the sweep returned', async () => {
      const { service, tx, reserveForCheckout, refundPayment } = makeService();

      await expect(capture(service)).resolves.toBe('order-1');

      expect(tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'order-1',
            status: 'PAYMENT_EXPIRED',
            paidAt: null,
          },
          data: expect.objectContaining({
            status: 'BRIEF_SUBMISSION_PENDING',
            razorpayPaymentId: 'pay_1',
          }),
        }),
      );
      expect(reserveForCheckout).toHaveBeenCalledWith(
        expect.objectContaining({
          brandId: 'brand-1',
          orderId: 'order-1',
          amountPaise: 50_000,
        }),
        tx,
      );
      expect(refundPayment).not.toHaveBeenCalled();
    });

    it('does not touch the wallet when the order reserved no credit', async () => {
      const { service, reserveForCheckout } = makeService({
        order: {
          ...EXPIRED_WITH_CREDIT,
          creditsAppliedPaise: 0,
        },
      });

      await expect(capture(service, { amountPaise: 150_000 })).resolves.toBe(
        'order-1',
      );
      expect(reserveForCheckout).not.toHaveBeenCalled();
    });

    it('refunds instead when the brand has since spent the credit', async () => {
      const reserveForCheckout = jest.fn(() =>
        Promise.reject(new BadRequestException('Insufficient credit balance')),
      );
      const { service, refundPayment, prisma } = makeService({
        reserveForCheckout,
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(refundPayment).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: 'pay_1' }),
      );
      expect(prisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            razorpayRefundId: 'rfnd_1',
            razorpayPaymentId: 'pay_1',
          }),
        }),
      );
    });

    it('refunds rather than reviving when the captured amount is not this order\u2019s charge', async () => {
      const { service, refundPayment, tx } = makeService();

      await expect(
        capture(service, { amountPaise: 9_900 }),
      ).resolves.toBeNull();

      expect(tx.order.updateMany).not.toHaveBeenCalled();
      expect(refundPayment).toHaveBeenCalled();
    });

    it('refunds when another writer claimed the row first', async () => {
      const { service, refundPayment, reserveForCheckout } = makeService({
        claimedRows: 0,
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(reserveForCheckout).not.toHaveBeenCalled();
      expect(refundPayment).toHaveBeenCalled();
    });
  });

  describe('refunding what cannot be fulfilled', () => {
    it('refunds a capture for a draft that was rejected', async () => {
      const { service, refundPayment } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, status: 'REJECTED' },
      });

      await expect(capture(service)).resolves.toBeNull();
      expect(refundPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentId: 'pay_1',
          notes: expect.objectContaining({
            reason: 'order_no_longer_payable',
            orderId: 'order-1',
          }),
        }),
      );
      // Resolved, so it is a record rather than an alarm.
      expect(captureException).not.toHaveBeenCalled();
      expect(captureMessage).toHaveBeenCalled();
    });

    it('does not refund twice when the webhook is redelivered', async () => {
      const { service, refundPayment } = makeService({
        order: {
          ...EXPIRED_WITH_CREDIT,
          status: 'REJECTED',
          razorpayRefundId: 'rfnd_1',
        },
      });

      await expect(capture(service)).resolves.toBeNull();
      expect(refundPayment).not.toHaveBeenCalled();
    });

    it('leaves an order already paid by a different payment to a human', async () => {
      const { service, refundPayment, prisma } = makeService({
        order: {
          ...EXPIRED_WITH_CREDIT,
          status: 'BRIEF_SUBMISSION_PENDING',
          razorpayPaymentId: 'pay_other',
        },
      });

      await expect(capture(service)).resolves.toBeNull();

      // Writing refund bookkeeping here would mark a live order refunded.
      expect(refundPayment).not.toHaveBeenCalled();
      expect(prisma.order.update).not.toHaveBeenCalled();
      expect(captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          tags: expect.objectContaining({ reason: 'capture_after_expiry' }),
        }),
      );
    });

    it('raises the manual-refund issue when Razorpay refuses the refund', async () => {
      const refundPayment = jest.fn(() =>
        Promise.reject(new Error('invalid request sent')),
      );
      const { service, prisma } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, status: 'REJECTED' },
        refundPayment,
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(prisma.order.update).not.toHaveBeenCalled();
      expect(captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          tags: expect.objectContaining({
            reason: 'capture_after_expiry_refund_failed',
          }),
        }),
      );
    });

    it('falls back to the manual flow when auto-refund is switched off', async () => {
      const { service, refundPayment } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, status: 'REJECTED' },
        autoRefundEnabled: 'false',
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(refundPayment).not.toHaveBeenCalled();
      expect(captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          tags: expect.objectContaining({ reason: 'capture_after_expiry' }),
        }),
      );
    });
  });
});
