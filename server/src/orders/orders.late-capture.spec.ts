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
 * does, and the money is ours to hand back.
 *
 * Handing it back means store credit, never a gateway refund — the platform
 * returns money to the buyer's wallet and an admin settles withdrawals by
 * hand.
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
  };

  /** The Razorpay charge is the part store credit did not cover. */
  const CHARGE_PAISE =
    EXPIRED_WITH_CREDIT.expectedAmountPaise -
    EXPIRED_WITH_CREDIT.creditsAppliedPaise;

  function makeService(options?: {
    order?: Record<string, unknown> | null;
    /** Rows the conditional write claims. 0 = another writer won the race. */
    claimedRows?: number;
    reserveForCheckout?: jest.Mock;
    creditOrderCancellation?: jest.Mock;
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
        // Prisma rolls an interactive transaction back when the callback
        // throws, so the mock must let the throw through.
        return Promise.resolve(fn(tx));
      }),
    };

    const reserveForCheckout = options?.reserveForCheckout ?? jest.fn();
    const creditOrderCancellation =
      options?.creditOrderCancellation ?? jest.fn();
    const wallet = { reserveForCheckout, creditOrderCancellation };
    const orderRealtime = {
      emitOrderPayment: jest.fn(() => Promise.resolve()),
    };

    const service = new OrdersService(
      prisma as never,
      {} as never, // razorpay — the late-capture path never calls the gateway
      orderRealtime as never,
      {} as never, // storage
      {} as never, // brandAccess
      {} as never, // watermarkQueue
      {} as never, // orderPortfolioSync
      { recordRedemption: jest.fn() } as never, // coupons
      wallet as never,
      { emit: jest.fn().mockResolvedValue(undefined) } as never, // events
      { get: () => undefined } as never, // config
      { enabledFor: jest.fn(() => false) } as never, // metaCapi
    );

    return {
      service,
      prisma,
      tx,
      wallet,
      orderRealtime,
      reserveForCheckout,
      creditOrderCancellation,
    };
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
      const { service, creditOrderCancellation, prisma } = makeService({
        order: {
          ...EXPIRED_WITH_CREDIT,
          status: 'BRIEF_SUBMISSION_PENDING',
          razorpayPaymentId: 'pay_1',
        },
      });

      await expect(capture(service)).resolves.toBeNull();

      // The money bought the brand's order; it is not a return we owe.
      expect(creditOrderCancellation).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(captureException).not.toHaveBeenCalled();
    });

    it('does not credit twice once the order is already CANCELLED_CREDITED', async () => {
      const { service, creditOrderCancellation } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, status: 'CANCELLED_CREDITED' },
      });

      await expect(capture(service)).resolves.toBeNull();
      expect(creditOrderCancellation).not.toHaveBeenCalled();
    });
  });

  describe('reviving an expired checkout', () => {
    it('marks the order paid and re-reserves the credit the sweep returned', async () => {
      const { service, tx, reserveForCheckout, creditOrderCancellation } =
        makeService();

      await expect(capture(service)).resolves.toBe('order-1');

      expect(tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'order-1', status: 'PAYMENT_EXPIRED', paidAt: null },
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
      expect(creditOrderCancellation).not.toHaveBeenCalled();
    });

    it('does not touch the wallet when the order reserved no credit', async () => {
      const { service, reserveForCheckout } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, creditsAppliedPaise: 0 },
      });

      await expect(capture(service, { amountPaise: 150_000 })).resolves.toBe(
        'order-1',
      );
      expect(reserveForCheckout).not.toHaveBeenCalled();
    });
  });

  describe('crediting what cannot be fulfilled', () => {
    it('credits the captured amount when the brand has since spent the credit', async () => {
      const reserveForCheckout = jest.fn(() =>
        Promise.reject(new BadRequestException('Insufficient credit balance')),
      );
      const { service, creditOrderCancellation, tx } = makeService({
        reserveForCheckout,
      });

      await expect(capture(service)).resolves.toBeNull();

      // Only what Razorpay actually charged: the store-credit half went back
      // to the wallet when the sweep expired the order.
      expect(creditOrderCancellation).toHaveBeenCalledWith(
        expect.objectContaining({
          brandId: 'brand-1',
          orderId: 'order-1',
          amountPaise: CHARGE_PAISE,
        }),
        tx,
      );
      expect(tx.order.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'order-1',
            razorpayPaymentId: null,
          }),
          data: expect.objectContaining({
            status: 'CANCELLED_CREDITED',
            razorpayPaymentId: 'pay_1',
          }),
        }),
      );
    });

    it('credits a capture for a draft that was superseded', async () => {
      const { service, creditOrderCancellation, orderRealtime } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, status: 'REJECTED' },
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(creditOrderCancellation).toHaveBeenCalled();
      expect(orderRealtime.emitOrderPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'order-1',
          kind: 'refund_processed',
          audience: 'brand_only',
        }),
      );
      // Resolved, so it is a record rather than an alarm.
      expect(captureException).not.toHaveBeenCalled();
      expect(captureMessage).toHaveBeenCalled();
    });

    it('credits rather than reviving when the captured amount is not this order\u2019s charge', async () => {
      const { service, creditOrderCancellation, reserveForCheckout } =
        makeService();

      await expect(
        capture(service, { amountPaise: 9_900 }),
      ).resolves.toBeNull();

      expect(reserveForCheckout).not.toHaveBeenCalled();
      // What Razorpay took, not what the order expected.
      expect(creditOrderCancellation).toHaveBeenCalledWith(
        expect.objectContaining({ amountPaise: 9_900 }),
        expect.anything(),
      );
    });

    it('leaves an order already paid by a different payment to a human', async () => {
      const { service, creditOrderCancellation, prisma } = makeService({
        order: {
          ...EXPIRED_WITH_CREDIT,
          status: 'BRIEF_SUBMISSION_PENDING',
          razorpayPaymentId: 'pay_other',
        },
      });

      await expect(capture(service)).resolves.toBeNull();

      // Crediting here would hand the brand the order AND its money.
      expect(creditOrderCancellation).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          tags: expect.objectContaining({ reason: 'capture_after_expiry' }),
        }),
      );
    });

    it('asks for a human when the order has no wallet to credit', async () => {
      const { service, creditOrderCancellation } = makeService({
        order: {
          ...EXPIRED_WITH_CREDIT,
          status: 'REJECTED',
          brandId: null,
          agencyId: null,
        },
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(creditOrderCancellation).not.toHaveBeenCalled();
      expect(captureException).toHaveBeenCalled();
    });

    it('raises the manual issue when the credit cannot be written', async () => {
      const creditOrderCancellation = jest.fn(() =>
        Promise.reject(new Error('wallet unavailable')),
      );
      const { service } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, status: 'REJECTED' },
        creditOrderCancellation,
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          tags: expect.objectContaining({
            reason: 'capture_after_expiry_credit_failed',
          }),
        }),
      );
    });

    it('skips the credit when another writer settled the order first', async () => {
      const { service, creditOrderCancellation, orderRealtime } = makeService({
        order: { ...EXPIRED_WITH_CREDIT, status: 'REJECTED' },
        claimedRows: 0,
      });

      await expect(capture(service)).resolves.toBeNull();

      expect(creditOrderCancellation).not.toHaveBeenCalled();
      expect(orderRealtime.emitOrderPayment).not.toHaveBeenCalled();
    });
  });
});
