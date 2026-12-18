import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { createBrandAccessMock } from '../brand-access/brand-access.test-util';

/**
 * Support moving an order's stage by hand.
 *
 * The stage columns and the stamps that justify them have to move together.
 * A status rolled back on its own leaves a delivery clock counting from a
 * receipt the order no longer claims, or courier details on an order that is
 * back to waiting for a parcel — both of which read as live facts everywhere
 * else in the product.
 */
describe('OrdersService adminSetOrderStage', () => {
  function makeService(order: Record<string, unknown>) {
    const orderUpdate = jest.fn().mockResolvedValue({ id: 'order-1' });
    const auditCreate = jest.fn().mockResolvedValue({ id: 'audit-1' });
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(order),
        update: orderUpdate,
      },
      orderStageChange: { create: auditCreate },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const orderRealtime = {
      emitOrderProductShipped: jest.fn().mockResolvedValue(undefined),
      emitOrderProductReceived: jest.fn().mockResolvedValue(undefined),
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
    return { service, orderUpdate, auditCreate, orderRealtime, events, prisma };
  }

  const shippingOrder = {
    id: 'order-1',
    requiresPhysicalProductShipment: true,
    briefAcceptedAt: new Date('2026-12-01T00:00:00Z'),
    deliveryDaysSnapshot: 5,
    courierName: null,
    trackingId: null,
    dispatchedAt: null,
    productReceivedAt: null,
  };

  const received = {
    ...shippingOrder,
    status: 'PRODUCT_RECEIVED',
    courierName: 'BlueDart',
    trackingId: 'AWB1',
    dispatchedAt: new Date('2026-12-10T00:00:00Z'),
    productReceivedAt: new Date('2026-12-12T00:00:00Z'),
  };

  const admin = { adminUserId: 'admin-1', orderId: 'order-1' };

  it('marks an order shipped with the courier details the creator mail prints', async () => {
    const { service, orderUpdate, orderRealtime, events } = makeService({
      ...shippingOrder,
      status: 'BRIEF_ACCEPTED',
    });

    const result = await service.adminSetOrderStage({
      ...admin,
      status: 'PRODUCT_SHIPPED',
      notify: true,
      courierName: ' BlueDart ',
      trackingId: ' AWB123 ',
      dispatchDateYmd: '2026-12-15',
    });

    expect(result.status).toBe('PRODUCT_SHIPPED');
    expect(result.notified).toBe(true);
    const data = orderUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.status).toBe('PRODUCT_SHIPPED');
    expect(data.courierName).toBe('BlueDart');
    expect(data.trackingId).toBe('AWB123');
    expect(orderRealtime.emitOrderProductShipped).toHaveBeenCalled();
    expect(events.emit).toHaveBeenCalledWith(
      'order-product-shipped-for-creator',
      { entityId: 'order-1' },
    );
  });

  it('starts the delivery clock at the confirmation when support marks receipt', async () => {
    // Same anchor as the creator's own confirmation: support acting for them
    // must not hand the creator a deadline counted from anywhere else.
    const { service, orderUpdate, events } = makeService({
      ...shippingOrder,
      status: 'PRODUCT_SHIPPED',
      courierName: 'BlueDart',
      dispatchedAt: new Date('2026-12-10T00:00:00Z'),
    });

    const before = Date.now();
    const result = await service.adminSetOrderStage({
      ...admin,
      status: 'PRODUCT_RECEIVED',
      notify: true,
    });
    const after = Date.now();

    const data = orderUpdate.mock.calls[0][0].data as {
      productReceivedAt: Date;
      deliveryDueAt: Date;
    };
    expect(data.productReceivedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.productReceivedAt.getTime()).toBeLessThanOrEqual(after);
    const fiveDaysOn = new Date(data.productReceivedAt);
    fiveDaysOn.setDate(fiveDaysOn.getDate() + 5);
    expect(data.deliveryDueAt.toISOString()).toBe(fiveDaysOn.toISOString());
    expect(result.notified).toBe(true);
    expect(events.emit).toHaveBeenCalledWith('order-product-received-for-brand', {
      entityId: 'order-1',
    });
    expect(events.emit).toHaveBeenCalledWith(
      'order-product-received-for-creator',
      { entityId: 'order-1' },
    );
  });

  it('sends nothing at all when the admin turns notifications off', async () => {
    // Including the realtime push: a toast on the creator's open page is a
    // notification too, and an admin correcting a mis-click asked for silence.
    const { service, orderUpdate, orderRealtime, events } = makeService({
      ...shippingOrder,
      status: 'PRODUCT_SHIPPED',
      courierName: 'BlueDart',
      dispatchedAt: new Date('2026-12-10T00:00:00Z'),
    });

    const result = await service.adminSetOrderStage({
      ...admin,
      status: 'PRODUCT_RECEIVED',
      notify: false,
    });

    expect(orderUpdate).toHaveBeenCalled();
    expect(result.notified).toBe(false);
    expect(events.emit).not.toHaveBeenCalled();
    expect(orderRealtime.emitOrderProductReceived).not.toHaveBeenCalled();
  });

  it('clears the receipt and its delivery clock when rolling back to shipped', async () => {
    // The clock is the whole point. Left alone it would keep counting from a
    // receipt the order has just stopped claiming, and the creator would be
    // marked late for a product the platform now says never arrived.
    const { service, orderUpdate, events } = makeService(received);

    const result = await service.adminSetOrderStage({
      ...admin,
      status: 'PRODUCT_SHIPPED',
      notify: true,
      courierName: 'BlueDart',
      trackingId: 'AWB1',
      dispatchDateYmd: '2026-12-10',
    });

    const data = orderUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.productReceivedAt).toBeNull();
    expect(data.deliveryDueAt).toBeNull();
    expect(data.deliveryGraceDeadlineAt).toBeNull();
    expect(result.cleared).toEqual(
      expect.arrayContaining(['product receipt', 'delivery deadline']),
    );
    // A rollback is silent even when notifications were asked for: there is no
    // "never mind" template, and the response says so rather than letting the
    // page claim mail went out.
    expect(result.notified).toBe(false);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('clears the shipment too when rolling all the way back to brief accepted', async () => {
    const { service, orderUpdate } = makeService(received);

    const result = await service.adminSetOrderStage({
      ...admin,
      status: 'BRIEF_ACCEPTED',
      notify: true,
    });

    const data = orderUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.courierName).toBeNull();
    expect(data.trackingId).toBeNull();
    expect(data.dispatchedAt).toBeNull();
    expect(data.productReceivedAt).toBeNull();
    expect(data.deliveryDueAt).toBeNull();
    expect(result.cleared).toEqual(
      expect.arrayContaining([
        'shipment details',
        'product receipt',
        'delivery deadline',
      ]),
    );
  });

  it('refuses to mark an order shipped without a courier name', async () => {
    const { service, orderUpdate } = makeService({
      ...shippingOrder,
      status: 'BRIEF_ACCEPTED',
    });

    await expect(
      service.adminSetOrderStage({
        ...admin,
        status: 'PRODUCT_SHIPPED',
        notify: true,
        dispatchDateYmd: '2026-12-15',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('refuses an order that already has delivered content', async () => {
    // Delivery rows point at the order. Moving it back into the shipping
    // stretch would leave files attached to an order whose own status says no
    // content exists yet.
    const { service, orderUpdate } = makeService({
      ...received,
      status: 'DELIVERED',
    });

    await expect(
      service.adminSetOrderStage({
        ...admin,
        status: 'PRODUCT_RECEIVED',
        notify: true,
      }),
    ).rejects.toThrow('already delivered content');
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('refuses an order that has no shipping stages', async () => {
    const { service, orderUpdate } = makeService({
      ...shippingOrder,
      status: 'BRIEF_ACCEPTED',
      requiresPhysicalProductShipment: false,
    });

    await expect(
      service.adminSetOrderStage({
        ...admin,
        status: 'PRODUCT_RECEIVED',
        notify: true,
      }),
    ).rejects.toThrow('no shipping stages');
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('refuses a stage the order is already on', async () => {
    const { service, orderUpdate } = makeService(received);

    await expect(
      service.adminSetOrderStage({
        ...admin,
        status: 'PRODUCT_RECEIVED',
        notify: true,
      }),
    ).rejects.toThrow('already at PRODUCT_RECEIVED');
    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('records who moved the stage, from where to where, in the same write', async () => {
    // The audit row and the move are one transaction: a stage set with nobody
    // attached to it is the situation this table exists to end, and leaving
    // the insert outside would hand back exactly that whenever it failed.
    const { service, auditCreate, prisma } = makeService({
      ...shippingOrder,
      status: 'PRODUCT_SHIPPED',
      courierName: 'BlueDart',
      dispatchedAt: new Date('2026-12-10T00:00:00Z'),
    });

    await service.adminSetOrderStage({
      ...admin,
      status: 'PRODUCT_RECEIVED',
      notify: true,
    });

    expect(prisma.$transaction).toHaveBeenCalled();
    expect(auditCreate).toHaveBeenCalledWith({
      data: {
        orderId: 'order-1',
        fromStatus: 'PRODUCT_SHIPPED',
        toStatus: 'PRODUCT_RECEIVED',
        changedByUserId: 'admin-1',
        notified: true,
        cleared: [],
      },
    });
  });

  it('records what a rollback cleared, and that nobody was told', async () => {
    // The two facts support actually needs months later: why an order has no
    // receipt on it, and whether the creator ever heard about that.
    const { service, auditCreate } = makeService(received);

    await service.adminSetOrderStage({
      ...admin,
      status: 'BRIEF_ACCEPTED',
      notify: true,
    });

    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        fromStatus: 'PRODUCT_RECEIVED',
        toStatus: 'BRIEF_ACCEPTED',
        notified: false,
        cleared: expect.arrayContaining([
          'shipment details',
          'product receipt',
          'delivery deadline',
        ]),
      }),
    });
  });

  it('writes no audit row when the move is refused', async () => {
    const { service, auditCreate } = makeService({
      ...received,
      status: 'DELIVERED',
    });

    await expect(
      service.adminSetOrderStage({
        ...admin,
        status: 'PRODUCT_RECEIVED',
        notify: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('refuses a disputed order, which has its own resolution path', async () => {
    const { service, orderUpdate } = makeService({
      ...received,
      status: 'DISPUTED',
    });

    await expect(
      service.adminSetOrderStage({
        ...admin,
        status: 'PRODUCT_SHIPPED',
        notify: true,
        courierName: 'BlueDart',
        dispatchDateYmd: '2026-12-10',
      }),
    ).rejects.toThrow('Resolve the dispute first');
    expect(orderUpdate).not.toHaveBeenCalled();
  });
});
