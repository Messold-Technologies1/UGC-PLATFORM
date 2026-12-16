import { OrdersService } from './orders.service';
import { createBrandAccessMock } from '../brand-access/brand-access.test-util';

/**
 * Admin "act on behalf" for the order brief flow: an admin can accept / reject
 * the brief (creator side) or cancel the order (brand side), and every action
 * records the acting admin. Admin cancel/reject notifies both parties that
 * support ended the order (not the brand/creator wording). A reason note is
 * required for reject/cancel. Self-serve actions still record their own actor.
 */
describe('OrdersService admin brief actions on behalf', () => {
  function makeService(
    order: Record<string, unknown> | null,
    brandAccessOptions?: Parameters<typeof createBrandAccessMock>[0],
  ) {
    const orderUpdate = jest.fn().mockResolvedValue({
      id: 'order-1',
      status: 'BRIEF_ACCEPTED',
      briefAcceptedAt: new Date(),
      requiresPhysicalProductShipment: false,
      deliveryDueAt: null,
      deliveryGraceDeadlineAt: null,
    });
    const creatorFindUnique = jest.fn().mockResolvedValue({ id: 'creator-1' });
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(order),
        update: orderUpdate,
      },
      creatorProfile: { findUnique: creatorFindUnique },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const orderRealtime = {
      emitOrderCancelled: jest.fn().mockResolvedValue(undefined),
      emitOrderBriefAccepted: jest.fn().mockResolvedValue(undefined),
    };
    const brandAccess = createBrandAccessMock(brandAccessOptions);

    const wallet = {
      creditOrderCancellation: jest.fn().mockResolvedValue({
        balanceAfterPaise: 0,
      }),
    };

    const events = { emit: jest.fn().mockResolvedValue(undefined) };

    const service = new OrdersService(
      prisma as never,
      {} as never,
      orderRealtime as never,
      {} as never,
      brandAccess as never,
      {} as never,
      {} as never,
      {} as never,
      wallet as never,
      events as never, // notification events
      { get: () => undefined } as never, // config
      { enabledFor: () => false, sendEvent: jest.fn() } as never, // meta capi: off, so the Purchase event stays out of these tests
    );
    return { service, orderUpdate, orderRealtime, events, wallet, brandAccess };
  }

  const awaitingAcceptance = {
    id: 'order-1',
    brandId: 'brand-1',
    agencyId: null,
    creatorId: 'creator-1',
    status: 'BRIEF_SUBMITTED',
    briefSubmittedAt: new Date(),
    briefAcceptedAt: null,
    deliveryDaysSnapshot: 5,
    requiresPhysicalProductShipment: false,
    deliveryDueAt: null,
    deliveryGraceDeadlineAt: null,
    lastChatMessageId: null,
  };

  it('admin accepts the brief on the creator behalf, recording the admin', async () => {
    const { service, orderUpdate, orderRealtime } =
      makeService(awaitingAcceptance);

    await service.adminAcceptBriefOnBehalf({
      orderId: 'order-1',
      adminUserId: 'admin-9',
    });

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-1' },
        data: expect.objectContaining({
          status: 'BRIEF_ACCEPTED',
          briefAcceptedByUserId: 'admin-9',
        }),
      }),
    );
    expect(orderRealtime.emitOrderBriefAccepted).toHaveBeenCalled();
  });

  it('admin cancels on the brand behalf: records support actor + notifies support', async () => {
    const { service, events, orderUpdate, orderRealtime } =
      makeService(awaitingAcceptance);

    await service.adminCancelOrderOnBehalf({
      orderId: 'order-1',
      adminUserId: 'admin-9',
      note: 'Cancelled at the brand request.',
    });

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REJECTED',
          cancelledByUserId: 'admin-9',
          cancelledOnBehalfOf: 'BRAND',
          cancellationReason: 'Cancelled at the brand request.',
        }),
      }),
    );
    // Support wording, not the brand/creator-authored emails.
    expectEmitted(events, 'order-cancelled-by-support');
    expectNotEmitted(events, 'order-cancelled-for');
    expectNotEmitted(events, 'order-brief-rejected');
    expect(orderRealtime.emitOrderCancelled).toHaveBeenCalledWith(
      expect.objectContaining({ cancelledBy: 'BRAND', bySupport: true }),
    );
  });

  it('admin rejects the brief on the creator behalf: attributed to CREATOR side', async () => {
    const { service, events, orderUpdate } = makeService(awaitingAcceptance);

    await service.adminRejectBriefOnBehalf({
      orderId: 'order-1',
      adminUserId: 'admin-9',
      note: 'Creator asked us to decline.',
    });

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REJECTED',
          cancelledByUserId: 'admin-9',
          cancelledOnBehalfOf: 'CREATOR',
        }),
      }),
    );
    expectEmitted(events, 'order-cancelled-by-support');
  });

  it('requires a reason note for an admin cancellation', async () => {
    const { service, orderUpdate } = makeService(awaitingAcceptance);

    await expect(
      service.adminCancelOrderOnBehalf({
        orderId: 'order-1',
        adminUserId: 'admin-9',
        note: '   ',
      }),
    ).rejects.toThrow(/note is required/i);
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('refuses to cancel once the brief is already accepted', async () => {
    const { service, orderUpdate } = makeService({
      ...awaitingAcceptance,
      status: 'BRIEF_ACCEPTED',
    });

    await expect(
      service.adminCancelOrderOnBehalf({
        orderId: 'order-1',
        adminUserId: 'admin-9',
        note: 'too late',
      }),
    ).rejects.toThrow(/before the creator accepts/i);
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('cancelling a PAID order credits the brand and moves it to CANCELLED_CREDITED', async () => {
    const { service, orderUpdate, wallet } = makeService({
      ...awaitingAcceptance,
      paidAt: new Date(),
      creatorPaidAt: null,
      expectedAmountPaise: 500000,
    });

    await service.adminCancelOrderOnBehalf({
      orderId: 'order-1',
      adminUserId: 'admin-9',
      note: 'Cancelled after payment.',
    });

    expect(wallet.creditOrderCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        brandId: 'brand-1',
        orderId: 'order-1',
        amountPaise: 500000,
      }),
      expect.anything(),
    );
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED_CREDITED' }),
      }),
    );
  });

  it('cancelling an UNPAID order does not credit and stays REJECTED', async () => {
    const { service, orderUpdate, wallet } = makeService({
      ...awaitingAcceptance,
      paidAt: null,
      creatorPaidAt: null,
      expectedAmountPaise: 500000,
    });

    await service.adminCancelOrderOnBehalf({
      orderId: 'order-1',
      adminUserId: 'admin-9',
      note: 'Never paid.',
    });

    expect(wallet.creditOrderCancellation).not.toHaveBeenCalled();
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REJECTED' }),
      }),
    );
  });

  it('self-serve creator reject records the creator as actor (not support)', async () => {
    const { service, events, orderUpdate } = makeService(awaitingAcceptance);

    await service.rejectBrief({
      creatorUserId: 'creator-user-1',
      orderId: 'order-1',
      note: 'Outside my niche.',
    });

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REJECTED',
          cancelledByUserId: 'creator-user-1',
          cancelledOnBehalfOf: 'CREATOR',
        }),
      }),
    );
    expectEmitted(events, 'order-brief-rejected');
    expectNotEmitted(events, 'order-cancelled-by-support');
  });

  it('self-serve brand cancel owns brand orders via assertOwnsOrder', async () => {
    const { service, events, orderUpdate, brandAccess } =
      makeService(awaitingAcceptance);

    await service.cancelOrderByBrand({
      actorUserId: 'user-1',
      orderId: 'order-1',
      reasonCode: 'CAMPAIGN_POSTPONED',
      note: 'Changing brief scope.',
    });

    expect(brandAccess.assertOwnsOrder).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'brand-1', agencyId: null }),
      expect.objectContaining({ brandId: 'brand-1' }),
    );
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REJECTED',
          cancelledByUserId: 'user-1',
          cancelledOnBehalfOf: 'BRAND',
        }),
      }),
    );
    expectEmitted(events, 'order-cancelled-for');
  });

  it('self-serve agency cancel owns agency orders (not brandId compare)', async () => {
    const agencyOrder = {
      ...awaitingAcceptance,
      brandId: null,
      agencyId: 'agency-1',
    };
    const { service, orderUpdate, brandAccess } = makeService(agencyOrder, {
      brandId: null,
      agencyId: 'agency-1',
      actorUserId: 'agency-owner',
    });

    await service.cancelOrderByBrand({
      actorUserId: 'agency-owner',
      orderId: 'order-1',
      reasonCode: 'CAMPAIGN_POSTPONED',
      note: 'Client pulled the brief.',
    });

    expect(brandAccess.assertOwnsOrder).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: null, agencyId: 'agency-1' }),
      expect.objectContaining({ agencyId: 'agency-1' }),
    );
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cancelledByUserId: 'agency-owner',
          cancelledOnBehalfOf: 'BRAND',
        }),
      }),
    );
  });
});

/**
 * Each cancellation branch emits one key for the brand and one for the
 * creator, so the assertions are on the shared prefix rather than on two
 * nearly identical lines per case.
 */
function emittedKeys(events: { emit: jest.Mock }): string[] {
  return events.emit.mock.calls.map((c) => String(c[0]));
}
function expectEmitted(events: { emit: jest.Mock }, prefix: string) {
  expect(emittedKeys(events).filter((k) => k.startsWith(prefix))).toHaveLength(
    2,
  );
}
function expectNotEmitted(events: { emit: jest.Mock }, prefix: string) {
  expect(emittedKeys(events).filter((k) => k.startsWith(prefix))).toEqual([]);
}
