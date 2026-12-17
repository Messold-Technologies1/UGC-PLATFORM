import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { createBrandAccessMock } from '../brand-access/brand-access.test-util';

/**
 * Confirming the product arrived, including when nobody marked it sent.
 *
 * The brand marking a parcel shipped is paperwork; the creator having the
 * product in their hands is the fact the delivery clock is built on. When the
 * two disagree — and they do, because a brand that ships outside the platform
 * often never fills the courier form in — the creator used to be stuck: the
 * only route to PRODUCT_RECEIVED ran through PRODUCT_SHIPPED, so an order sat
 * at BRIEF_ACCEPTED with no deadline running and no way for either side to
 * start it except the brand remembering.
 */
describe('OrdersService markProductReceived', () => {
  function makeService(order: Record<string, unknown>) {
    const orderUpdate = jest.fn(async (args: { data: unknown }) => ({
      id: 'order-1',
      status: 'PRODUCT_RECEIVED',
      ...(args.data as Record<string, unknown>),
    }));
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(order),
        update: orderUpdate,
      },
      creatorProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'creator-1' }),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const orderRealtime = {
      emitOrderProductReceived: jest.fn().mockResolvedValue(undefined),
      emitOrderProductShipped: jest.fn().mockResolvedValue(undefined),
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
      {} as never,
      events as never,
      { get: () => undefined } as never,
      { enabledFor: () => false, sendEvent: jest.fn() } as never,
    );
    return { service, orderUpdate, orderRealtime, events };
  }

  const baseOrder = {
    id: 'order-1',
    brandId: 'brand-1',
    agencyId: null,
    creatorId: 'creator-1',
    requiresPhysicalProductShipment: true,
    deliveryDaysSnapshot: 5,
    productReceivedAt: null,
    deliveryDueAt: null,
    deliveryGraceDeadlineAt: null,
  };

  const confirm = { creatorUserId: 'user-1', orderId: 'order-1' };

  it('accepts receipt from BRIEF_ACCEPTED, when the brand never marked the parcel shipped', async () => {
    const { service, orderUpdate } = makeService({
      ...baseOrder,
      status: 'BRIEF_ACCEPTED',
    });

    const result = await service.markProductReceived(confirm);

    expect(result.status).toBe('PRODUCT_RECEIVED');
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PRODUCT_RECEIVED' }),
      }),
    );
  });

  it('starts the delivery clock at the confirmation, not at a shipment that was never recorded', async () => {
    // The whole point of the early route: the creator gets the package's full
    // delivery window from the day they say they have it. Anchoring anywhere
    // else would hand them a deadline set by the brand's paperwork — or, with
    // no dispatch date on the row at all, by nothing.
    const { service, orderUpdate } = makeService({
      ...baseOrder,
      status: 'BRIEF_ACCEPTED',
    });

    const before = Date.now();
    await service.markProductReceived(confirm);
    const after = Date.now();

    const data = orderUpdate.mock.calls[0][0].data as {
      productReceivedAt: Date;
      deliveryDueAt: Date;
      deliveryGraceDeadlineAt: Date;
    };
    expect(data.productReceivedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.productReceivedAt.getTime()).toBeLessThanOrEqual(after);

    const fiveDaysOn = new Date(data.productReceivedAt);
    fiveDaysOn.setDate(fiveDaysOn.getDate() + 5);
    expect(data.deliveryDueAt.toISOString()).toBe(fiveDaysOn.toISOString());

    const graceOn = new Date(data.deliveryDueAt);
    graceOn.setDate(graceOn.getDate() + 2);
    expect(data.deliveryGraceDeadlineAt.toISOString()).toBe(
      graceOn.toISOString(),
    );
  });

  it('leaves the shipment columns untouched, because nothing was shipped on the record', async () => {
    const { service, orderUpdate } = makeService({
      ...baseOrder,
      status: 'BRIEF_ACCEPTED',
    });

    await service.markProductReceived(confirm);

    const data = orderUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty('dispatchedAt');
    expect(data).not.toHaveProperty('courierName');
    expect(data).not.toHaveProperty('trackingId');
  });

  it('still accepts receipt the usual way, from PRODUCT_SHIPPED', async () => {
    const { service, orderUpdate } = makeService({
      ...baseOrder,
      status: 'PRODUCT_SHIPPED',
    });

    await service.markProductReceived(confirm);

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PRODUCT_RECEIVED' }),
      }),
    );
  });

  it('refuses receipt before the brief is accepted', async () => {
    // Earlier than BRIEF_ACCEPTED there is no agreed work and no delivery
    // window to start, so this is not a brand that forgot — it is an order
    // that has not begun.
    const { service, orderUpdate } = makeService({
      ...baseOrder,
      status: 'BRIEF_SUBMITTED',
    });

    await expect(service.markProductReceived(confirm)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('tells a brand marking the parcel shipped late that the creator already has it', async () => {
    // The brand's form is still open until the status moves, so a brand
    // filling it in after the creator confirmed used to be told to get the
    // order back to BRIEF_ACCEPTED — a state nothing can return it to.
    const { service, orderUpdate } = makeService({
      ...baseOrder,
      status: 'PRODUCT_RECEIVED',
    });

    await expect(
      service.markProductShipped({
        actorUserId: 'user-1',
        orderId: 'order-1',
        courierName: 'Delhivery',
        trackingId: 'TRK-1',
        dispatchDateYmd: '2026-12-17',
      }),
    ).rejects.toThrow('The creator has already confirmed receiving the product');
    expect(orderUpdate).not.toHaveBeenCalled();
  });
});
