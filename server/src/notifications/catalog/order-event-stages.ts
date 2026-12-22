import { OrderStatus } from '@prisma/client';
import { orderChatEvents } from './order-chat.events';
import { orderEvents } from './order.events';

/**
 * Which part of an order's life a notification belongs to.
 *
 * The delivery log records what was sent; it does not record what the order
 * WAS when it went out. There is no full status history to join against —
 * `OrderStageChange` covers only hand-made admin moves — so the stage is
 * derived from the event instead. That is sound because an order event names
 * its own moment: `order-brief-accepted-for-brand` happens at brief time by
 * definition, whatever the order's status reads now.
 *
 * It also means this works on every row ever logged, with no backfill and no
 * new column. The cost is that a stage is the event's nominal moment rather
 * than the order's literal status at send time — the two can differ while an
 * order is in dispute. If that distinction ever has to be answerable, the
 * honest fix is a column stamped at send time (`orderStatus` is already
 * resolved as a template variable), not a cleverer map here.
 */
export enum OrderNotificationStage {
  PLACED = 'PLACED',
  BRIEF = 'BRIEF',
  SHIPPING = 'SHIPPING',
  DELIVERY = 'DELIVERY',
  REVISIONS = 'REVISIONS',
  ACCEPTANCE = 'ACCEPTANCE',
  DISPUTE = 'DISPUTE',
  CLOSED = 'CLOSED',
  CHAT = 'CHAT',
  /** An order event with no stage of its own — see `stageForEvent`. */
  OTHER = 'OTHER',
}

/** Reading order of the stages on screen: the order's life, front to back. */
export const ORDER_NOTIFICATION_STAGE_SEQUENCE: readonly OrderNotificationStage[] =
  [
    OrderNotificationStage.PLACED,
    OrderNotificationStage.BRIEF,
    OrderNotificationStage.SHIPPING,
    OrderNotificationStage.DELIVERY,
    OrderNotificationStage.REVISIONS,
    OrderNotificationStage.ACCEPTANCE,
    OrderNotificationStage.DISPUTE,
    OrderNotificationStage.CLOSED,
    OrderNotificationStage.CHAT,
    OrderNotificationStage.OTHER,
  ] as const;

export const ORDER_NOTIFICATION_STAGE_LABELS: Record<
  OrderNotificationStage,
  string
> = {
  [OrderNotificationStage.PLACED]: 'Order placed',
  [OrderNotificationStage.BRIEF]: 'Brief',
  [OrderNotificationStage.SHIPPING]: 'Product shipping',
  [OrderNotificationStage.DELIVERY]: 'Content delivery',
  [OrderNotificationStage.REVISIONS]: 'Revisions & add-ons',
  [OrderNotificationStage.ACCEPTANCE]: 'Acceptance & completion',
  [OrderNotificationStage.DISPUTE]: 'Dispute',
  [OrderNotificationStage.CLOSED]: 'Rejected, cancelled & refunded',
  [OrderNotificationStage.CHAT]: 'Order chat',
  [OrderNotificationStage.OTHER]: 'Other',
};

/**
 * Every order-scoped event, placed in a stage.
 *
 * Typed against the catalog rather than as a loose record, so adding an order
 * event without placing it fails the build here instead of quietly landing
 * every one of its sends in "Other" on the admin's screen.
 */
type OrderScopedEventKey =
  | keyof typeof orderEvents
  | keyof typeof orderChatEvents;

const S = OrderNotificationStage;

export const ORDER_EVENT_STAGES: Record<
  OrderScopedEventKey,
  OrderNotificationStage
> = {
  'order-placed-for-brand': S.PLACED,
  'order-placed-by-agency-for-brand': S.PLACED,

  'order-brief-submitted-for-creator': S.BRIEF,
  'order-brief-accepted-for-brand': S.BRIEF,
  'order-brief-rejected-for-brand': S.BRIEF,
  'order-brief-rejected-for-creator': S.BRIEF,
  'order-brief-no-response-for-creator': S.BRIEF,

  'order-product-shipped-for-creator': S.SHIPPING,
  'order-product-received-for-brand': S.SHIPPING,
  'order-product-received-for-creator': S.SHIPPING,

  'order-delivery-reminder-2d-for-creator': S.DELIVERY,
  'order-delivery-reminder-1d-for-creator': S.DELIVERY,
  'order-delivery-due-today-for-creator': S.DELIVERY,
  'order-delivery-overdue-grace-for-creator': S.DELIVERY,
  'order-overdue-after-grace-for-creator': S.DELIVERY,
  'order-content-delivered-for-brand': S.DELIVERY,

  'order-revision-requested-for-creator': S.REVISIONS,
  'order-extra-revisions-purchased-for-creator': S.REVISIONS,
  'order-extra-revisions-purchased-for-brand': S.REVISIONS,
  'order-extra-usage-rights-purchased-for-brand': S.REVISIONS,
  'order-extra-usage-rights-purchased-for-creator': S.REVISIONS,

  'order-auto-accept-reminder-for-brand': S.ACCEPTANCE,
  'order-content-accepted-for-creator': S.ACCEPTANCE,
  'order-auto-accepted-for-brand': S.ACCEPTANCE,
  'order-completed-for-brand': S.ACCEPTANCE,

  'order-dispute-opened-for-brand': S.DISPUTE,
  'order-dispute-opened-for-creator': S.DISPUTE,
  'order-dispute-resolved-for-brand': S.DISPUTE,
  'order-dispute-resolved-for-creator': S.DISPUTE,

  'order-rejected-for-brand': S.CLOSED,
  'order-rejected-for-creator': S.CLOSED,
  'order-cancelled-for-brand': S.CLOSED,
  'order-cancelled-for-creator': S.CLOSED,
  'order-cancelled-by-support-for-brand': S.CLOSED,
  'order-cancelled-by-support-for-creator': S.CLOSED,
  'order-refunded-for-brand': S.CLOSED,

  'order-chat-message-for-creator': S.CHAT,
  'order-chat-message-for-brand': S.CHAT,
  'order-chat-message-for-admin': S.CHAT,
};

/**
 * The stage an event's sends belong to.
 *
 * `OTHER` rather than a throw for an unmapped key: the delivery log holds rows
 * for events that have since left the catalog, and a deprecated key must not
 * be able to take down the order page that reads its history.
 */
export function stageForEvent(eventKey: string): OrderNotificationStage {
  return (
    (ORDER_EVENT_STAGES as Record<string, OrderNotificationStage | undefined>)[
      eventKey
    ] ?? OrderNotificationStage.OTHER
  );
}

/**
 * The stage an order is living in now, so the page can open that section and
 * leave the rest folded.
 *
 * A best-effort hint for the UI, not a claim about what was sent — an order
 * sitting in ACCEPTED has a DELIVERY stage full of rows behind it.
 */
export function stageForOrderStatus(
  status: OrderStatus,
): OrderNotificationStage {
  switch (status) {
    case OrderStatus.PENDING_PAYMENT:
      return S.PLACED;
    case OrderStatus.BRIEF_SUBMISSION_PENDING:
    case OrderStatus.BRIEF_SUBMITTED:
    case OrderStatus.BRIEF_ACCEPTED:
      return S.BRIEF;
    case OrderStatus.PRODUCT_SHIPPED:
    case OrderStatus.PRODUCT_RECEIVED:
      return S.SHIPPING;
    case OrderStatus.DELIVERED:
      return S.DELIVERY;
    case OrderStatus.REVISION_REQUESTED:
    case OrderStatus.REVISION_SUBMITTED:
      return S.REVISIONS;
    case OrderStatus.ACCEPTED:
    case OrderStatus.CREATOR_PAYMENT_DONE:
      return S.ACCEPTANCE;
    case OrderStatus.DISPUTED:
      return S.DISPUTE;
    case OrderStatus.REJECTED:
    case OrderStatus.REFUNDED:
    case OrderStatus.PAYMENT_EXPIRED:
    case OrderStatus.CANCELLED_CREDITED:
      return S.CLOSED;
  }
}
