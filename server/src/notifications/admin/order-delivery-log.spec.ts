import { NotFoundException } from '@nestjs/common';
import {
  NotificationChannel,
  NotificationLogStatus,
  OrderStatus,
} from '@prisma/client';
import { NotificationsAdminService } from './notifications-admin.service';
import { TemplateValidatorService } from '../rendering/template-validator.service';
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

function build(rows: LogRow[], status: OrderStatus = OrderStatus.DELIVERED) {
  const prisma = {
    order: {
      findUnique: jest.fn().mockResolvedValue({ id: ORDER_ID, status }),
    },
    notificationLog: {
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
      OrderStatus.DISPUTED,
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

  it('refuses an order that does not exist', async () => {
    const { service, prisma } = build([]);
    prisma.order.findUnique.mockResolvedValue(null);

    await expect(service.orderDeliveryLog(ORDER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
