import { NotFoundException } from '@nestjs/common';
import {
  NotificationChannel,
  NotificationLogStatus,
  OrderAcceptedBy,
  OrderStatus,
} from '@prisma/client';
import { NotificationsAdminService } from './notifications-admin.service';
import { TemplateValidatorService } from '../rendering/template-validator.service';
import type { OrderExpectationFacts } from '../catalog/order-expected-notifications';
import { OrderNotificationStage } from '../catalog/order-event-stages';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

type LogRow = {
  id: string;
  eventKey: string;
  channel: NotificationChannel;
  status: NotificationLogStatus;
  offsetMinutes?: number;
  recipientProfileType?: string | null;
  toAddress?: string;
  errorMessage?: string | null;
  skippedReason?: string | null;
  failedAt?: Date | null;
  queuedAt?: Date;
};

/** Enough of an order that no expectation fires unless a test asks for one. */
const BLANK_ORDER: OrderExpectationFacts & { id: string } = {
  id: ORDER_ID,
  paidAt: null,
  placedByAgencyId: null,
  briefSubmittedAt: null,
  briefAcceptedAt: null,
  dispatchedAt: null,
  productReceivedAt: null,
  deliveredAt: null,
  acceptedAt: null,
  acceptedBy: null,
};

type BuildOpts = {
  status?: OrderStatus;
  /** Columns that say a moment happened, so a gap can be expected. */
  order?: Partial<typeof BLANK_ORDER>;
  /** Configured events. Defaults to one immediate email row, active. */
  events?: Array<{
    key: string;
    isActive?: boolean;
    deprecated?: boolean;
    schedule?: Array<{
      offsetMinutes: number;
      channels: NotificationChannel[];
    }>;
  }>;
  stageMoves?: Array<{ toStatus: OrderStatus; notified: boolean }>;
  /**
   * The oldest row in the whole delivery log. Defaults to long before any
   * fixture, so a test that is not about the cutover is not affected by it.
   */
  logStartedAt?: Date | null;
};

const LONG_AGO = new Date('2020-01-01T00:00:00.000Z');

function build(rows: LogRow[], opts: BuildOpts | OrderStatus = {}) {
  const o: BuildOpts = typeof opts === 'string' ? { status: opts } : opts;
  const status = o.status ?? OrderStatus.DELIVERED;

  const prisma = {
    order: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ ...BLANK_ORDER, ...o.order, status }),
    },
    notificationEvent: {
      findMany: jest.fn().mockResolvedValue(
        (o.events ?? []).map((e) => ({
          key: e.key,
          isActive: e.isActive ?? true,
          deprecated: e.deprecated ?? false,
          schedule: e.schedule ?? [
            { offsetMinutes: 0, channels: [NotificationChannel.EMAIL] },
          ],
        })),
      ),
    },
    orderStageChange: {
      findMany: jest.fn().mockResolvedValue(o.stageMoves ?? []),
    },
    notificationLog: {
      // The cutover probe: when the delivery log's own history begins.
      findFirst: jest
        .fn()
        .mockResolvedValue(
          o.logStartedAt === null
            ? null
            : { queuedAt: o.logStartedAt ?? LONG_AGO },
        ),
      // Presence for gap detection: one entry per (event, channel, offset)
      // that has a row, derived from the same fixtures the list returns.
      groupBy: jest.fn().mockResolvedValue(
        rows.map((r) => ({
          eventKey: r.eventKey,
          channel: r.channel,
          offsetMinutes: r.offsetMinutes ?? 0,
          _count: { _all: 1 },
        })),
      ),
      findMany: jest.fn().mockResolvedValue(
        rows.map((r, i) => ({
          offsetMinutes: 0,
          recipientProfileType: null,
          toAddress: 'someone@example.com',
          renderedSubject: null,
          providerMessageId: null,
          errorMessage: null,
          skippedReason: null,
          queuedAt: new Date(1700000000000 + i * 1000),
          sentAt: null,
          deliveredAt: null,
          failedAt: null,
          clickCount: 0,
          firstClickedAt: null,
          ...r,
        })),
      ),
    },
  };

  const service = new NotificationsAdminService(
    prisma as never,
    new TemplateValidatorService(),
    {} as never,
    {} as never,
    {} as never,
    { snapshot: () => ({}) } as never,
  );
  return { service, prisma };
}

describe('orderDeliveryLog', () => {
  it('reads the log by entityId, oldest first', async () => {
    const { service, prisma } = build([]);

    await service.orderDeliveryLog(ORDER_ID);

    expect(prisma.notificationLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { entityId: ORDER_ID },
        orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('groups rows into stages in the order the order ran', async () => {
    const { service } = build([
      {
        id: 'c',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.DELIVERED,
      },
      {
        id: 'a',
        eventKey: 'order-placed-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.DELIVERED,
      },
      {
        id: 'b',
        eventKey: 'order-brief-submitted-for-creator',
        channel: NotificationChannel.WHATSAPP,
        status: NotificationLogStatus.SENT,
      },
    ]);

    const result = await service.orderDeliveryLog(ORDER_ID);

    // Stage order follows the order's life, not the order rows came back in.
    expect(result.stages.map((s) => s.stage)).toEqual([
      OrderNotificationStage.PLACED,
      OrderNotificationStage.BRIEF,
      OrderNotificationStage.DELIVERY,
    ]);
    expect(result.stages.map((s) => s.label)).toEqual([
      'Order placed',
      'Brief',
      'Content delivery',
    ]);
  });

  it('omits stages the order never reached', async () => {
    const { service } = build([
      {
        id: 'a',
        eventKey: 'order-placed-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.DELIVERED,
      },
    ]);

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.stages).toHaveLength(1);
    expect(result.stages.map((s) => s.stage)).not.toContain(
      OrderNotificationStage.DISPUTE,
    );
  });

  it('carries the failure reason through on anything that did not arrive', async () => {
    const failedAt = new Date('2026-12-01T10:00:00.000Z');
    const { service } = build([
      {
        id: 'bounced',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.BOUNCED,
        errorMessage: 'Permanent: mailbox does not exist',
        failedAt,
      },
      {
        id: 'skipped',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.WHATSAPP,
        status: NotificationLogStatus.SKIPPED,
        skippedReason: 'opted_out',
      },
    ]);

    const result = await service.orderDeliveryLog(ORDER_ID);
    const [delivery] = result.stages;

    expect(delivery.rows[0]).toMatchObject({
      status: NotificationLogStatus.BOUNCED,
      errorMessage: 'Permanent: mailbox does not exist',
      failedAt,
    });
    expect(delivery.rows[1]).toMatchObject({
      status: NotificationLogStatus.SKIPPED,
      skippedReason: 'opted_out',
    });
  });

  it('counts a bounce, a send error and a complaint as one failure number', async () => {
    // To "did the brand hear about it", all three are the same answer: no.
    const { service } = build([
      {
        id: '1',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.FAILED,
      },
      {
        id: '2',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.BOUNCED,
      },
      {
        id: '3',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.COMPLAINED,
      },
      {
        id: '4',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.PUSH,
        status: NotificationLogStatus.READ,
      },
      {
        id: '5',
        eventKey: 'order-content-delivered-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.QUEUED,
      },
    ]);

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.totals).toEqual({
      total: 5,
      delivered: 1,
      sent: 0,
      queued: 1,
      failed: 3,
      skipped: 0,
    });
  });

  it('marks the stage the order is sitting in now', async () => {
    const { service } = build(
      [
        {
          id: 'a',
          eventKey: 'order-placed-for-brand',
          channel: NotificationChannel.EMAIL,
          status: NotificationLogStatus.DELIVERED,
        },
        {
          id: 'b',
          eventKey: 'order-dispute-opened-for-creator',
          channel: NotificationChannel.EMAIL,
          status: NotificationLogStatus.DELIVERED,
        },
      ],
      { status: OrderStatus.DISPUTED },
    );

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.currentStage).toBe(OrderNotificationStage.DISPUTE);
    expect(result.stages.find((s) => s.isCurrent)?.stage).toBe(
      OrderNotificationStage.DISPUTE,
    );
  });

  it('labels rows from the catalog and tolerates a key that has left it', async () => {
    const { service } = build([
      {
        id: 'a',
        eventKey: 'order-placed-for-brand',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.DELIVERED,
      },
      {
        id: 'b',
        eventKey: 'order-something-we-deleted',
        channel: NotificationChannel.EMAIL,
        status: NotificationLogStatus.DELIVERED,
      },
    ]);

    const result = await service.orderDeliveryLog(ORDER_ID);

    const placed = result.stages.find(
      (s) => s.stage === OrderNotificationStage.PLACED,
    );
    expect(placed?.rows[0].eventLabel).toBeTruthy();
    expect(placed?.rows[0].recipientRole).toBe('BRAND');

    const other = result.stages.find(
      (s) => s.stage === OrderNotificationStage.OTHER,
    );
    expect(other?.rows[0]).toMatchObject({
      eventLabel: null,
      recipientRole: null,
    });
  });

  it('adds nothing when the order has reached no moment yet', async () => {
    const { service, prisma } = build([]);

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.neverQueued).toBe(0);
    // Nothing was due, so the configuration is not even read.
    expect(prisma.notificationEvent.findMany).not.toHaveBeenCalled();
  });

  it('reports a notification the order called for and never got', async () => {
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
    });

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.neverQueued).toBe(1);
    const shipping = result.stages.find(
      (s) => s.stage === OrderNotificationStage.SHIPPING,
    );
    expect(shipping?.gaps[0]).toMatchObject({
      eventKey: 'order-product-shipped-for-creator',
      channel: NotificationChannel.EMAIL,
      reason: 'never_queued',
    });
    // A stage with nothing logged still has to appear, or the gap has
    // nowhere to show.
    expect(shipping?.rows).toEqual([]);
  });

  it('says nothing about a moment that did produce its send', async () => {
    const { service } = build(
      [
        {
          id: 'a',
          eventKey: 'order-product-shipped-for-creator',
          channel: NotificationChannel.EMAIL,
          status: NotificationLogStatus.DELIVERED,
        },
      ],
      {
        order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
        events: [{ key: 'order-product-shipped-for-creator' }],
      },
    );

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.neverQueued).toBe(0);
  });

  it('counts a skipped row as sent, not as a gap', async () => {
    // A skip is a decision the engine recorded and can explain. The gap list
    // is for sends nothing ever considered at all.
    const { service } = build(
      [
        {
          id: 'a',
          eventKey: 'order-product-shipped-for-creator',
          channel: NotificationChannel.EMAIL,
          status: NotificationLogStatus.SKIPPED,
          skippedReason: 'opted_out',
        },
      ],
      {
        order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
        events: [{ key: 'order-product-shipped-for-creator' }],
      },
    );

    expect((await service.orderDeliveryLog(ORDER_ID)).neverQueued).toBe(0);
  });

  it('flags only the channel that is missing', async () => {
    const { service } = build(
      [
        {
          id: 'a',
          eventKey: 'order-product-shipped-for-creator',
          channel: NotificationChannel.EMAIL,
          status: NotificationLogStatus.DELIVERED,
        },
      ],
      {
        order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
        events: [
          {
            key: 'order-product-shipped-for-creator',
            schedule: [
              {
                offsetMinutes: 0,
                channels: [
                  NotificationChannel.EMAIL,
                  NotificationChannel.WHATSAPP,
                ],
              },
            ],
          },
        ],
      },
    );

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.neverQueued).toBe(1);
    const shipping = result.stages.find(
      (s) => s.stage === OrderNotificationStage.SHIPPING,
    );
    expect(shipping?.gaps).toHaveLength(1);
    expect(shipping?.gaps[0].channel).toBe(NotificationChannel.WHATSAPP);
  });

  it('does not call a delayed send late before it is due', async () => {
    const { service } = build([], {
      // The moment is now, and the row sends a day later.
      order: { dispatchedAt: new Date() },
      events: [
        {
          key: 'order-product-shipped-for-creator',
          schedule: [
            { offsetMinutes: 1440, channels: [NotificationChannel.EMAIL] },
          ],
        },
      ],
    });

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.neverQueued).toBe(0);
    const shipping = result.stages.find(
      (s) => s.stage === OrderNotificationStage.SHIPPING,
    );
    expect(shipping?.gaps[0].reason).toBe('not_due_yet');
  });

  it('explains a stage support set with notifications switched off', async () => {
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
      stageMoves: [{ toStatus: OrderStatus.PRODUCT_SHIPPED, notified: false }],
    });

    const result = await service.orderDeliveryLog(ORDER_ID);

    // Asked for, so not a fault — but still shown, because the creator was
    // genuinely never told.
    expect(result.neverQueued).toBe(0);
    const shipping = result.stages.find(
      (s) => s.stage === OrderNotificationStage.SHIPPING,
    );
    expect(shipping?.gaps[0].reason).toBe('stage_set_without_notifying');
  });

  it('reads the latest hand-set move, not the first', async () => {
    // Support moved it silently, then moved it again asking for mail. The
    // second move is the one that explains the current dispatch date.
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
      stageMoves: [
        { toStatus: OrderStatus.PRODUCT_SHIPPED, notified: true },
        { toStatus: OrderStatus.PRODUCT_SHIPPED, notified: false },
      ],
    });

    expect((await service.orderDeliveryLog(ORDER_ID)).neverQueued).toBe(1);
  });

  it('says when an event could never have fired', async () => {
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator', isActive: false }],
    });

    const result = await service.orderDeliveryLog(ORDER_ID);
    const shipping = result.stages.find(
      (s) => s.stage === OrderNotificationStage.SHIPPING,
    );

    expect(shipping?.gaps[0]).toMatchObject({
      reason: 'event_inactive',
      channel: null,
      offsetMinutes: null,
    });
    expect(result.neverQueued).toBe(0);
  });

  it('says when an active event has no timing row to send from', async () => {
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator', schedule: [] }],
    });

    const result = await service.orderDeliveryLog(ORDER_ID);
    const shipping = result.stages.find(
      (s) => s.stage === OrderNotificationStage.SHIPPING,
    );

    expect(shipping?.gaps[0].reason).toBe('no_schedule');
  });

  it('expects the buyer notice that matches how the order closed', async () => {
    const acceptedAt = new Date('2026-12-01T10:00:00.000Z');
    const { service } = build([], {
      order: { acceptedAt, acceptedBy: OrderAcceptedBy.AUTO },
      events: [
        { key: 'order-content-accepted-for-creator' },
        { key: 'order-auto-accepted-for-brand' },
        { key: 'order-completed-for-brand' },
      ],
    });

    const result = await service.orderDeliveryLog(ORDER_ID);
    const keys = result.stages.flatMap((s) => s.gaps).map((g) => g.eventKey);

    expect(keys).toContain('order-auto-accepted-for-brand');
    // The brand-accepted notice was never owed on an auto-accepted order.
    expect(keys).not.toContain('order-completed-for-brand');
  });

  it('reads presence over every row, not just the page it returned', async () => {
    const { service, prisma } = build([], {
      order: { dispatchedAt: new Date('2026-12-01T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
    });
    // A log long enough to be truncated still answers "was this sent"
    // correctly, because presence comes from a count over the whole order.
    prisma.notificationLog.groupBy.mockResolvedValue([
      {
        eventKey: 'order-product-shipped-for-creator',
        channel: NotificationChannel.EMAIL,
        offsetMinutes: 0,
        _count: { _all: 1 },
      },
    ]);

    expect((await service.orderDeliveryLog(ORDER_ID)).neverQueued).toBe(0);
  });

  it('never calls a moment missing from before the log existed', async () => {
    // The engine replaced notifiers that wrote nothing here. An order older
    // than the cutover has every timestamp set and no rows at all, and its
    // brand and creator were emailed all the same — by the system that came
    // before. Reporting those as never sent would be a wall of false alarms
    // on every order the platform ran before the engine shipped.
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-10-01T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
      logStartedAt: new Date('2026-12-07T00:00:00.000Z'),
    });

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.neverQueued).toBe(0);
    expect(result.stages.flatMap((s) => s.gaps)).toEqual([]);
    // ...and says so, rather than letting the page imply nobody was told.
    expect(result.predatesLog).toBe(true);
    expect(result.logStartedAt).toEqual(new Date('2026-12-07T00:00:00.000Z'));
  });

  it('judges an order that straddles the cutover on the part it covers', async () => {
    const { service } = build([], {
      order: {
        // Shipped before the log began, delivered after it.
        dispatchedAt: new Date('2026-12-01T10:00:00.000Z'),
        deliveredAt: new Date('2026-12-10T10:00:00.000Z'),
      },
      events: [
        { key: 'order-product-shipped-for-creator' },
        { key: 'order-content-delivered-for-brand' },
      ],
      logStartedAt: new Date('2026-12-07T00:00:00.000Z'),
    });

    const result = await service.orderDeliveryLog(ORDER_ID);
    const gaps = result.stages.flatMap((s) => s.gaps);

    expect(gaps.map((g) => g.eventKey)).toEqual([
      'order-content-delivered-for-brand',
    ]);
    expect(result.neverQueued).toBe(1);
    expect(result.predatesLog).toBe(true);
  });

  it('reports nothing at all when the engine has never logged anything', async () => {
    // A fresh database cannot tell a missing send from a send that was never
    // owed, so it says nothing rather than accusing every order on it.
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-12-10T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
      logStartedAt: null,
    });

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.neverQueued).toBe(0);
    expect(result.logStartedAt).toBeNull();
  });

  it('leaves predatesLog false when the whole order is inside the log', async () => {
    const { service } = build([], {
      order: { dispatchedAt: new Date('2026-12-10T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
      logStartedAt: new Date('2026-12-07T00:00:00.000Z'),
    });

    const result = await service.orderDeliveryLog(ORDER_ID);

    expect(result.predatesLog).toBe(false);
    expect(result.neverQueued).toBe(1);
  });

  it('reads the log start once and reuses it', async () => {
    // Immutable — nothing deletes log rows — so re-reading it on every order
    // page would be a scan for an answer that cannot have changed.
    const { service, prisma } = build([], {
      order: { dispatchedAt: new Date('2026-12-10T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
    });

    await service.orderDeliveryLog(ORDER_ID);
    await service.orderDeliveryLog(ORDER_ID);

    expect(prisma.notificationLog.findFirst).toHaveBeenCalledTimes(1);
  });

  it('asks again while the log is still empty', async () => {
    // Caching "empty" would mean the first real send is not checked for until
    // the next deploy.
    const { service, prisma } = build([], {
      order: { dispatchedAt: new Date('2026-12-10T10:00:00.000Z') },
      events: [{ key: 'order-product-shipped-for-creator' }],
      logStartedAt: null,
    });

    await service.orderDeliveryLog(ORDER_ID);
    await service.orderDeliveryLog(ORDER_ID);

    expect(prisma.notificationLog.findFirst).toHaveBeenCalledTimes(2);
  });

  it('refuses an order that does not exist', async () => {
    const { service, prisma } = build([]);
    prisma.order.findUnique.mockResolvedValue(null);

    await expect(service.orderDeliveryLog(ORDER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
