import {
  CheckoutExpiryService,
  DEFAULT_CHECKOUT_EXPIRY_MINUTES,
} from './checkout-expiry.service';

/**
 * Returning store credit held by checkouts that were never paid for.
 *
 * The money is the point, so the cases that matter are the ones where it could
 * move twice or move when it should not: a capture landing mid-sweep, a
 * reservation a re-price already returned, and one bad row in a set of many.
 */
describe('CheckoutExpiryService', () => {
  function build(opts?: {
    orders?: Array<Record<string, unknown>>;
    updateCount?: number;
    alreadyReversed?: boolean;
    envMinutes?: string | number;
    releaseThrows?: boolean;
  }) {
    const orders = opts?.orders ?? [
      {
        id: 'order-1',
        brandId: 'brand-1',
        agencyId: null,
        creditsAppliedPaise: 2500,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    ];

    const updateMany = jest
      .fn()
      .mockResolvedValue({ count: opts?.updateCount ?? 1 });
    const findMany = jest.fn().mockResolvedValue(orders);
    const prismaMock = {
      order: { findMany },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) =>
        fn({ order: { updateMany } }),
      ),
    };

    const releaseCheckoutReservation = opts?.releaseThrows
      ? jest.fn().mockRejectedValue(new Error('wallet boom'))
      : jest.fn().mockResolvedValue({ balanceAfterPaise: 2500 });
    const walletMock = {
      hasCheckoutReversal: jest
        .fn()
        .mockResolvedValue(opts?.alreadyReversed ?? false),
      releaseCheckoutReservation,
    };

    const configMock = {
      get: jest.fn(
        (_key: string, fallback?: unknown) => opts?.envMinutes ?? fallback,
      ),
    };

    const service = new CheckoutExpiryService(
      prismaMock as never,
      configMock as never,
      walletMock as never,
    );
    return { service, prismaMock, walletMock, findMany, updateMany };
  }

  it('returns the reservation and expires the order', async () => {
    const { service, walletMock, updateMany } = build();

    await expect(service.run()).resolves.toEqual({ expired: 1 });

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'order-1',
          status: 'PENDING_PAYMENT',
        }),
        data: { status: 'PAYMENT_EXPIRED' },
      }),
    );
    expect(walletMock.releaseCheckoutReservation).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', amountPaise: 2500 }),
      expect.anything(),
    );
  });

  it('only considers unpaid checkouts that actually reserved credit', async () => {
    const { service, findMany } = build();

    await service.run();

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PENDING_PAYMENT',
          paidAt: null,
          creditsAppliedPaise: { gt: 0 },
          createdAt: expect.objectContaining({ lt: expect.any(Date) }),
        }),
      }),
    );
  });

  it('touches nothing when a capture lands before the transaction', async () => {
    // The conditional update matches no row, which is how a payment that
    // arrived mid-sweep announces itself.
    const { service, walletMock } = build({ updateCount: 0 });

    await expect(service.run()).resolves.toEqual({ expired: 0 });
    expect(walletMock.releaseCheckoutReservation).not.toHaveBeenCalled();
  });

  it('never returns a reservation twice', async () => {
    const { service, walletMock } = build({ alreadyReversed: true });

    // The order still closes — it is abandoned either way.
    await expect(service.run()).resolves.toEqual({ expired: 1 });
    expect(walletMock.releaseCheckoutReservation).not.toHaveBeenCalled();
  });

  it('keeps sweeping when one row fails', async () => {
    const { service } = build({
      releaseThrows: true,
      orders: [
        {
          id: 'order-1',
          brandId: 'brand-1',
          agencyId: null,
          creditsAppliedPaise: 2500,
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
    });

    // The failure is swallowed and reported, not rethrown: the rest of the set
    // is other brands' money.
    await expect(service.run()).resolves.toEqual({ expired: 0 });
  });

  it('skips an order with no wallet owner', async () => {
    const { service, walletMock } = build({
      orders: [
        {
          id: 'order-1',
          brandId: null,
          agencyId: null,
          creditsAppliedPaise: 2500,
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
    });

    await expect(service.run()).resolves.toEqual({ expired: 0 });
    expect(walletMock.releaseCheckoutReservation).not.toHaveBeenCalled();
  });

  it('refuses a window shorter than a payment attempt', async () => {
    const { service, findMany } = build({ envMinutes: 1 });
    const before = Date.now();

    await service.run();

    const cutoff: Date = findMany.mock.calls[0][0].where.createdAt.lt;
    const minutesBack = (before - cutoff.getTime()) / 60_000;
    expect(minutesBack).toBeGreaterThanOrEqual(
      DEFAULT_CHECKOUT_EXPIRY_MINUTES - 1,
    );
  });

  it('falls back rather than throwing on an unreadable window', async () => {
    const { service, findMany } = build({ envMinutes: 'soon' });
    const before = Date.now();

    await service.run();

    const cutoff: Date = findMany.mock.calls[0][0].where.createdAt.lt;
    const minutesBack = (before - cutoff.getTime()) / 60_000;
    expect(minutesBack).toBeGreaterThanOrEqual(
      DEFAULT_CHECKOUT_EXPIRY_MINUTES - 1,
    );
  });
});
