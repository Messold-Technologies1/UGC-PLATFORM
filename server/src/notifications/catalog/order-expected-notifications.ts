import { OrderAcceptedBy, OrderStatus } from '@prisma/client';

/**
 * Which notifications an order *should* have produced by now.
 *
 * A delivery log only shows what happened. The question it cannot answer is
 * the one an admin actually arrives with — "the creator says they were never
 * told the product shipped" — because a notification that was never even
 * attempted leaves no row, and no row looks exactly like no problem.
 *
 * So each entry below pairs an event with the evidence, on the order itself,
 * that its moment occurred. The evidence is a column the same transaction
 * writes: `dispatchedAt` is set in the write that emits the shipping event, so
 * a non-null `dispatchedAt` and no shipping send is a real gap, not a guess.
 *
 * WHAT IS DELIBERATELY ABSENT, and why — this list is short on purpose:
 *
 * - Reminders and overdue notices. Whether one was warranted is decided at
 *   send time by `stillRelevant`, against state that has since moved on. There
 *   is no column that says "a 2-day reminder was owed on this order".
 * - Revisions, extra revisions and usage-rights purchases. These repeat, and
 *   `revisionCount` says how many happened but not when, so there is no clock
 *   to measure a schedule's offsets from.
 * - Disputes, rejections and cancellations. Several of these events are
 *   alternatives — one of them fires, and which one depends on how the order
 *   closed — so a missing row is usually the right answer.
 * - Order chat. One notification stands for a whole two-minute window of
 *   messages, so a message with no send is normal behaviour, not a gap.
 *
 * Every one of those could be given a confident-looking rule. None of them
 * could be given a correct one, and a card that cries wolf on healthy orders
 * is worse than no card: it teaches the people reading it to ignore the line
 * that matters.
 */

/** The order columns the expectations are read from. */
export type OrderExpectationFacts = {
  paidAt: Date | null;
  placedByAgencyId: string | null;
  briefSubmittedAt: Date | null;
  briefAcceptedAt: Date | null;
  dispatchedAt: Date | null;
  productReceivedAt: Date | null;
  deliveredAt: Date | null;
  acceptedAt: Date | null;
  acceptedBy: OrderAcceptedBy | null;
};

export type ExpectedNotification = {
  eventKey: string;
  /**
   * When the moment happened. Doubles as the clock a schedule's offsets run
   * from, so a +24h row on a moment 20 minutes old is not yet overdue.
   */
  momentAt: Date;
  /**
   * The stage an admin could have set by hand, with notifications switched
   * off, to reach this moment. When one was, the silence is explained rather
   * than reported — see `OrderStageChange.notified`.
   */
  silencedByStageMoveTo?: OrderStatus;
};

/**
 * The notifications this order's own history says were due.
 *
 * Each rule is taken from the call site that emits the event, not from the
 * event's name: `order-placed-for-brand` is emitted when the BRIEF is
 * submitted, not when the order is paid for, so it is clocked from
 * `briefSubmittedAt`. Reading that off the name would have made every
 * paid-but-briefless order look broken.
 */
export function expectedOrderNotifications(
  order: OrderExpectationFacts,
): ExpectedNotification[] {
  const expected: ExpectedNotification[] = [];
  const add = (
    eventKey: string,
    momentAt: Date | null,
    silencedByStageMoveTo?: OrderStatus,
  ) => {
    if (momentAt) expected.push({ eventKey, momentAt, silencedByStageMoveTo });
  };

  // Both are emitted together, straight after the brief is written.
  add('order-brief-submitted-for-creator', order.briefSubmittedAt);
  add('order-placed-for-brand', order.briefSubmittedAt);

  // Emitted from every path where an order becomes paid, and resolved to
  // nobody unless an agency placed it on the brand's behalf.
  if (order.placedByAgencyId) {
    add('order-placed-by-agency-for-brand', order.paidAt);
  }

  add('order-brief-accepted-for-brand', order.briefAcceptedAt);

  // The two stages support can also set by hand. A rollback nulls these
  // columns, so an order moved back to BRIEF_ACCEPTED stops expecting them.
  add(
    'order-product-shipped-for-creator',
    order.dispatchedAt,
    OrderStatus.PRODUCT_SHIPPED,
  );
  add(
    'order-product-received-for-brand',
    order.productReceivedAt,
    OrderStatus.PRODUCT_RECEIVED,
  );
  add(
    'order-product-received-for-creator',
    order.productReceivedAt,
    OrderStatus.PRODUCT_RECEIVED,
  );

  // Written by the watermark pipeline in the same update that emits.
  add('order-content-delivered-for-brand', order.deliveredAt);

  add('order-content-accepted-for-creator', order.acceptedAt);
  // The buyer hears one of two things, never both, decided by how it closed.
  if (order.acceptedBy === OrderAcceptedBy.AUTO) {
    add('order-auto-accepted-for-brand', order.acceptedAt);
  } else if (order.acceptedBy === OrderAcceptedBy.BRAND) {
    add('order-completed-for-brand', order.acceptedAt);
  }

  return expected;
}

/** The statuses a silent admin stage move can account for. */
export const STAGE_MOVE_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PRODUCT_SHIPPED,
  OrderStatus.PRODUCT_RECEIVED,
] as const;
