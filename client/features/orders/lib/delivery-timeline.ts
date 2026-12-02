export const DELIVERY_GRACE_DAYS = 2;

/**
 * Days a revision adds to the delivery due date, mirroring the server's
 * REVISION_DELIVERY_DAYS. Only used as a fallback for rows stored before the
 * server began writing the revision deadlines; the stored dates win whenever
 * they exist.
 */
export const REVISION_DELIVERY_DAYS = 2;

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
  targetAt: string | null;
  label: string;
  daysRemaining: number | null;
  displayDate: string | null;
  displayDateLabel: string;
  isInGrace: boolean;
}

function addCalendarDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function daysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime();
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

function timelineFromDueAndGrace(
  dueAt: Date,
  graceEnd: Date,
  now: Date,
): DeliveryTimeline {
  const nowMs = now.getTime();

  if (nowMs < dueAt.getTime()) {
    return {
      phase: "promised",
      targetAt: dueAt.toISOString(),
      label: "Due date",
      daysRemaining: daysBetween(now, dueAt),
      displayDate: dueAt.toISOString(),
      displayDateLabel: "Due date",
      isInGrace: false,
    };
  }

  if (nowMs < graceEnd.getTime()) {
    return {
      phase: "grace",
      targetAt: graceEnd.toISOString(),
      label: "Grace period ends",
      daysRemaining: daysBetween(now, graceEnd),
      displayDate: graceEnd.toISOString(),
      displayDateLabel: "Grace period ends",
      isInGrace: true,
    };
  }

  return {
    phase: "overdue",
    targetAt: graceEnd.toISOString(),
    label: "Overdue",
    daysRemaining: 0,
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
      targetAt: null,
      label: "Delivered",
      daysRemaining: null,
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
      targetAt: null,
      label: "Not started",
      daysRemaining: null,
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
        targetAt: null,
        label: "Not started",
        daysRemaining: null,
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
