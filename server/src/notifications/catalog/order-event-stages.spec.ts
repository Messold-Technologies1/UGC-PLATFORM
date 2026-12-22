import { OrderStatus } from '@prisma/client';
import { orderChatEvents } from './order-chat.events';
import { orderEvents } from './order.events';
import {
  ORDER_EVENT_STAGES,
  ORDER_NOTIFICATION_STAGE_LABELS,
  ORDER_NOTIFICATION_STAGE_SEQUENCE,
  OrderNotificationStage,
  stageForEvent,
  stageForOrderStatus,
} from './order-event-stages';

describe('order notification stages', () => {
  it('places every order-scoped event in a real stage', () => {
    // The map's type already forces an entry to exist; this is the half the
    // type cannot check — that the entry is not a shrug. An event parked in
    // OTHER reads on the admin's screen as "we do not know when this happens".
    const keys = [...Object.keys(orderEvents), ...Object.keys(orderChatEvents)];
    const unplaced = keys.filter(
      (key) =>
        ORDER_EVENT_STAGES[key as keyof typeof ORDER_EVENT_STAGES] ===
        OrderNotificationStage.OTHER,
    );
    expect(unplaced).toEqual([]);
  });

  it('sequences and labels every stage exactly once', () => {
    const stages = Object.values(OrderNotificationStage);
    expect([...ORDER_NOTIFICATION_STAGE_SEQUENCE].sort()).toEqual(
      [...stages].sort(),
    );
    expect(new Set(ORDER_NOTIFICATION_STAGE_SEQUENCE).size).toBe(stages.length);
    for (const stage of stages) {
      expect(ORDER_NOTIFICATION_STAGE_LABELS[stage]).toBeTruthy();
    }
  });

  it('reads the stage off the event, not the order', () => {
    expect(stageForEvent('order-brief-accepted-for-brand')).toBe(
      OrderNotificationStage.BRIEF,
    );
    expect(stageForEvent('order-content-delivered-for-brand')).toBe(
      OrderNotificationStage.DELIVERY,
    );
    expect(stageForEvent('order-chat-message-for-admin')).toBe(
      OrderNotificationStage.CHAT,
    );
  });

  it('files a key that has left the catalog under Other instead of throwing', () => {
    // The log outlives the catalog: rows for a removed event are still real
    // history, and reading them must not break the page.
    expect(stageForEvent('order-something-we-deleted')).toBe(
      OrderNotificationStage.OTHER,
    );
  });

  it('maps every order status to the stage it is living in', () => {
    for (const status of Object.values(OrderStatus)) {
      expect(ORDER_NOTIFICATION_STAGE_SEQUENCE).toContain(
        stageForOrderStatus(status),
      );
    }
    expect(stageForOrderStatus(OrderStatus.PRODUCT_SHIPPED)).toBe(
      OrderNotificationStage.SHIPPING,
    );
    expect(stageForOrderStatus(OrderStatus.DISPUTED)).toBe(
      OrderNotificationStage.DISPUTE,
    );
    expect(stageForOrderStatus(OrderStatus.CANCELLED_CREDITED)).toBe(
      OrderNotificationStage.CLOSED,
    );
  });
});
