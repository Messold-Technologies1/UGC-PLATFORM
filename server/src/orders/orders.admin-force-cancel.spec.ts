import { OrdersService } from './orders.service';
import { createBrandAccessMock } from '../brand-access/brand-access.test-util';

/**
 * Admin force-cancel: end an order at ANY open stage, not just before the
 * creator accepts the brief.
 *
 * What these tests pin down is the money, because that is what separates this
 * from the narrower `adminCancelOrderOnBehalf`: a late cancellation credits the
 * brand's wallet in full and lands on CANCELLED_CREDITED, and it is refused
 * outright once the creator has been paid rather than silently downgraded to an
 * uncredited REJECTED.
 */
describe('OrdersService admin force-cancel', () => {
  function makeService(order: Record<string, unknown> | null) {
    const orderUpdate = jest.fn().mockResolvedValue({ id: 'order-1' });
    const orderFindUnique = jest.fn().mockResolvedValue(order);
    const prisma = {
      order: {
        findUnique: orderFindUnique,
        update: orderUpdate,
      },
      creatorProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'creator-1' }),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const orderRealtime = {
      emitOrderCancelled: jest.fn().mockResolvedValue(undefined),
    };
    const wallet = {
      creditOrderCancellation: jest
        .fn()
        .mockResolvedValue({ balanceAfterPaise: 0 }),
    };
    const events = { emit: jest.fn().mockResolvedValue(undefined) };

    const service = new OrdersService(
      prisma as never,
      {} as never,
      orderRealtime as never,
      {} as never,
      createBrandAccessMock() as never,
      {} as never,
      {} as never,
      {} as never,
      wallet as never,
      events as never,
      { get: () => undefined } as never,
      { enabledFor: () => false, sendEvent: jest.fn() } as never,
    );
    return {
      service,
      orderUpdate,
      orderFindUnique,
      orderRealtime,
      wallet,
      events,
    };
  }

  const paidOrder = (overrides: Record<string, unknown> = {}) => ({
    id: 'order-1',
    brandId: 'brand-1',
    agencyId: null,
    creatorId: 'creator-1',
    status: 'DELIVERED',
    paidAt: new Date('2026-06-01T00:00:00.000Z'),
    creatorPaidAt: null,
    expectedAmountPaise: 150000,
    lastChatMessageId: null,
    ...overrides,
  });

  it('cancels a delivered order, crediting the brand the full amount', async () => {
    // The stage the old admin cancel could not touch: the creator has accepted
    // the brief and delivered, and the money is still on the platform.
    const { service, orderUpdate, wallet } = makeService(paidOrder());

    await service.adminForceCancelOrder({
      orderId: 'order-1',
      adminUserId: 'admin-9',
      reason: 'Creator went unresponsive after delivery.',
    });

    expect(wallet.creditOrderCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        brandId: 'brand-1',
        orderId: 'order-1',
        amountPaise: 150000,
      }),
      expect.anything(),
    );
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CANCELLED_CREDITED',
          cancellationReason: 'Creator went unresponsive after delivery.',
          cancelledByUserId: 'admin-9',
          cancelledOnBehalfOf: 'BRAND',
        }),
      }),
    );
  });

  it('tells both sides support ended the order', async () => {
    const { service, events, orderRealtime } = makeService(paidOrder());

    await service.adminForceCancelOrder({
      orderId: 'order-1',
      adminUserId: 'admin-9',
      reason: 'Brand asked to cancel.',
    });

    expect(orderRealtime.emitOrderCancelled).toHaveBeenCalledWith(
      expect.objectContaining({
        bySupport: true,
        reason: 'Brand asked to cancel.',
      }),
    );
    const emitted = events.emit.mock.calls.map((call) => call[0]);
    expect(emitted).toContain('order-cancelled-by-support-for-brand');
    expect(emitted).toContain('order-cancelled-by-support-for-creator');
  });

  it('refuses once the creator has been paid, rather than crediting a loss', async () => {
    const { service, wallet, orderUpdate } = makeService(
      paidOrder({
        status: 'CREATOR_PAYMENT_DONE',
        creatorPaidAt: new Date('2026-06-10T00:00:00.000Z'),
      }),
    );

    await expect(
      service.adminForceCancelOrder({
        orderId: 'order-1',
        adminUserId: 'admin-9',
        reason: 'Too late.',
      }),
    ).rejects.toThrow(/already been paid/i);

    expect(wallet.creditOrderCancellation).not.toHaveBeenCalled();
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('refuses an order that is already closed', async () => {
    const { service, orderUpdate } = makeService(
      paidOrder({ status: 'CANCELLED_CREDITED' }),
    );

    await expect(
      service.adminForceCancelOrder({
        orderId: 'order-1',
        adminUserId: 'admin-9',
        reason: 'Double cancel.',
      }),
    ).rejects.toThrow(/already closed/i);
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('requires a reason', async () => {
    const { service, orderFindUnique } = makeService(paidOrder());

    await expect(
      service.adminForceCancelOrder({
        orderId: 'order-1',
        adminUserId: 'admin-9',
        reason: '   ',
      }),
    ).rejects.toThrow(/reason is required/i);
    // Refused before the order is even read.
    expect(orderFindUnique).not.toHaveBeenCalled();
  });

  it('closes an unpaid order without crediting anything', async () => {
    const { service, wallet, orderUpdate } = makeService(
      paidOrder({
        status: 'BRIEF_SUBMITTED',
        paidAt: null,
        expectedAmountPaise: 0,
      }),
    );

    await service.adminForceCancelOrder({
      orderId: 'order-1',
      adminUserId: 'admin-9',
      reason: 'Never paid for.',
    });

    expect(wallet.creditOrderCancellation).not.toHaveBeenCalled();
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REJECTED' }),
      }),
    );
  });
});
