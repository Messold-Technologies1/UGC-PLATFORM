export const DELIVERY_GRACE_DAYS = 2;

/**
 * Days a revision adds to the delivery due date, mirroring the server's
 * REVISION_DELIVERY_DAYS. Only used as a fallback for rows stored before the
 * server began writing the revision deadlines; the stored dates win whenever
 * they exist.
 */
export const REVISION_DELIVERY_DAYS = 2;

/**
 * The statuses where the creator still owes a delivery.
 *
 * Mirrors CREATOR_OWES_DELIVERY_STATUSES in the server's delivery-deadline.util
 * — the set its stage filters count. Outside it the delivery clock has stopped:
 * a cancelled or disputed order is not "overdue", nobody is waiting on it, and
 * the server counts it under no stage at all.
 *
 * delivery-stage-agreement.spec.ts asserts this list equals the server's.
 */
export const CREATOR_OWES_DELIVERY_STATUSES = [
  "BRIEF_ACCEPTED",
  "PRODUCT_SHIPPED",
  "PRODUCT_RECEIVED",
  "REVISION_REQUESTED",
] as const;

export function creatorOwesDelivery(status?: string | null): boolean {
  return (
    !!status &&
    (CREATOR_OWES_DELIVERY_STATUSES as readonly string[]).includes(status)
  );
}

export type DeliveryTimelinePhase =
  | "not_started"
  | "promised"
  | "grace"
  | "overdue"
  | "delivered";

export interface DeliveryTimelineInput {
  deliveryDaysSnapshot: number;
  briefAcceptedAt?: string | null;
  productReceivedAt?: string | null;
  deliveryDueAt?: string | null;
  deliveryGraceDeadlineAt?: string | null;
  deliveredAt?: string | null;
  requiresPhysicalProductShipment?: boolean;
  status?: string;
  currentRevision?: { requestedAt?: string | null } | null;
}

export interface DeliveryTimeline {
  phase: DeliveryTimelinePhase;
  label: string;
  daysRemaining: number | null;
  /**
   * Ready-made phrasing for `daysRemaining`, so the three places that render
   * it cannot drift apart — and so "0 days left" can never reach a screen.
   * Null when there is nothing to count down to.
   */
  remainingLabel: string | null;
  displayDate: string | null;
  displayDateLabel: string;
  isInGrace: boolean;
}

function addCalendarDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * Whole days from `from` to `to`, rounded up, never negative.
 *
 * Rounded up so any time still on the clock reads as a day rather than zero:
 * two hours before the deadline is "1 day left", not "0 days left".
 */
function daysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime();
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

function remainingLabelFor(days: number, inGrace: boolean): string {
  if (days === 0) return inGrace ? "Grace ends today" : "Due today";
  const plural = `${days} day${days === 1 ? "" : "s"} left`;
  return inGrace ? `Grace: ${plural}` : plural;
}

/**
 * Which phase an order's delivery clock is in, cut at the deadline instants.
 *
 * A deadline is a moment, not a date: an order due at 03:27 is in its grace
 * period from 03:27, and the row says so. The server's stage windows cut at
 * the same instants, so the tab an order is counted under and the label its
 * row carries always agree — see delivery-stage-agreement.spec.ts.
 *
 * Because the hour matters, every screen that shows a deadline shows the time
 * alongside the date; a bare date cannot explain why an order due "today" is
 * already in grace.
 */
function timelineFromDueAndGrace(
  dueAt: Date,
  graceEnd: Date,
  now: Date,
): DeliveryTimeline {
  const nowMs = now.getTime();

  if (nowMs < dueAt.getTime()) {
    const days = daysBetween(now, dueAt);
    return {
      phase: "promised",
      label: "Due date",
      daysRemaining: days,
      remainingLabel: remainingLabelFor(days, false),
      displayDate: dueAt.toISOString(),
      displayDateLabel: "Due date",
      isInGrace: false,
    };
  }

  if (nowMs < graceEnd.getTime()) {
    const days = daysBetween(now, graceEnd);
    return {
      phase: "grace",
      label: "Grace period ends",
      daysRemaining: days,
      remainingLabel: remainingLabelFor(days, true),
      displayDate: graceEnd.toISOString(),
      displayDateLabel: "Grace period ends",
      isInGrace: true,
    };
  }

  return {
    phase: "overdue",
    label: "Overdue",
    daysRemaining: 0,
    remainingLabel: null,
    displayDate: graceEnd.toISOString(),
    displayDateLabel: "Overdue",
    isInGrace: false,
  };
}

/** Promised due date from `deliveryDueAt` or clock start + delivery days. */
export function getPromisedDeliveryDueAt(
  order: DeliveryTimelineInput,
): Date | null {
  if (order.deliveryDueAt) {
    return new Date(order.deliveryDueAt);
  }

  const clockStarted = order.requiresPhysicalProductShipment
    ? order.productReceivedAt
    : order.briefAcceptedAt;

  if (!clockStarted) return null;

  return addCalendarDays(new Date(clockStarted), order.deliveryDaysSnapshot);
}

export function getDeliveryTimeline(
  order: DeliveryTimelineInput,
  now: Date = new Date(),
): DeliveryTimeline {
  if (order.deliveredAt) {
    return {
      phase: "delivered",
      label: "Delivered",
      daysRemaining: null,
      remainingLabel: null,
      displayDate: order.deliveredAt,
      displayDateLabel: "Delivered",
      isInGrace: false,
    };
  }

  const clockStarted = order.requiresPhysicalProductShipment
    ? order.productReceivedAt
    : order.briefAcceptedAt;

  if (!clockStarted && !order.deliveryDueAt) {
    const days = order.deliveryDaysSnapshot;
    return {
      phase: "not_started",
      label: "Not started",
      daysRemaining: null,
      remainingLabel: null,
      displayDate: null,
      displayDateLabel: `Delivery in ${days} day${days === 1 ? "" : "s"}`,
      isInGrace: false,
    };
  }

  const dueAt = order.deliveryDueAt
    ? new Date(order.deliveryDueAt)
    : addCalendarDays(new Date(clockStarted!), order.deliveryDaysSnapshot);

  const graceEnd = order.deliveryGraceDeadlineAt
    ? new Date(order.deliveryGraceDeadlineAt)
    : addCalendarDays(dueAt, DELIVERY_GRACE_DAYS);

  return timelineFromDueAndGrace(dueAt, graceEnd, now);
}

/**
 * The delivery clock, including the one a revision restarts.
 *
 * `REVISION_REQUESTED` needs its own branch because `deliveredAt` stays set
 * from the first delivery — `getDeliveryTimeline` would report "Delivered"
 * while the creator is in fact working to a fresh deadline.
 *
 * What it must NOT do is recompute that deadline. The server writes
 * `deliveryDueAt` and `deliveryGraceDeadlineAt` on every revision request, so
 * the stored pair is authoritative here exactly as it is for a first delivery.
 * This used to derive the revision clock from `deliveryDaysSnapshot`, which
 * was correct while a revision got the package's full delivery days and wrong
 * from the moment the server moved to REVISION_DELIVERY_DAYS: on a five-day
 * package it showed a due date three days later than the one the creator was
 * actually held to, and an order already past its grace deadline still read as
 * merely "Due".
 *
 * The recompute survives only for rows stored before the server wrote those
 * fields, and uses the revision window rather than the package's.
 */
export function getOrderWorkTimeline(
  order: DeliveryTimelineInput,
  now: Date = new Date(),
): DeliveryTimeline {
  if (order.status === "REVISION_REQUESTED") {
    const requestedAt = order.currentRevision?.requestedAt;
    const dueAt = order.deliveryDueAt
      ? new Date(order.deliveryDueAt)
      : requestedAt
        ? addCalendarDays(new Date(requestedAt), REVISION_DELIVERY_DAYS)
        : null;

    if (!dueAt) {
      return {
        phase: "not_started",
        label: "Not started",
        daysRemaining: null,
        remainingLabel: null,
        displayDate: null,
        displayDateLabel: `Revision in ${REVISION_DELIVERY_DAYS} days`,
        isInGrace: false,
      };
    }

    const graceEnd = order.deliveryGraceDeadlineAt
      ? new Date(order.deliveryGraceDeadlineAt)
      : addCalendarDays(dueAt, DELIVERY_GRACE_DAYS);

    return timelineFromDueAndGrace(dueAt, graceEnd, now);
  }

  return getDeliveryTimeline(order, now);
}

/**
 * How loudly a running delivery clock should read.
 *
 * Separate from `phase` because it is a presentation rule, not a stage: the
 * server knows nothing about it and no filter cuts on it. It exists so the
 * header countdown and the list-row countdown cannot drift apart — one rule,
 * read by both.
 */
export type DeliveryUrgency = "steady" | "urgent" | "grace" | "overdue";

/** The last day before the deadline, where the clock turns amber. */
export const URGENT_WITHIN_MS = 86_400_000;

export function getDeliveryUrgency(
  timeline: DeliveryTimeline,
  now: Date = new Date(),
): DeliveryUrgency {
  if (timeline.phase === "overdue") return "overdue";
  // Past the promised deadline the order is late, whatever grace is left for
  // it — so grace is red, not a softer amber.
  if (timeline.phase === "grace") return "grace";
  if (timeline.phase === "promised" && timeline.displayDate) {
    const msLeft = new Date(timeline.displayDate).getTime() - now.getTime();
    return msLeft <= URGENT_WITHIN_MS ? "urgent" : "steady";
  }
  return "steady";
}
