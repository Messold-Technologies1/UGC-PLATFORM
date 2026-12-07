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
  /**
   * The instant this phase ends, which is what a live countdown counts to.
   *
   * Not the stored deadline. Phases turn over at midnight IST, so an order due
   * at 03:27 is still in its promised window for the rest of that date —
   * counting to 03:27 would sit at zero for the remaining twenty hours while
   * the banner still said "Delivery due in".
   */
  targetAt: string | null;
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

/** The IST calendar date an instant falls on, as YYYY-MM-DD. */
function kolkataIsoDate(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/**
 * Midnight IST at the start of the calendar day an instant falls on.
 *
 * Mirrors `kolkataDayStart` in the server's delivery-deadline.util, because
 * these two have to agree: the server decides which stage an order is counted
 * under, this decides what the row says about it. IST has no daylight saving,
 * so the fixed offset is exact for every date.
 */
export function kolkataDayStart(at: Date): Date {
  return new Date(`${kolkataIsoDate(at)}T00:00:00+05:30`);
}

/** Midnight IST at the END of the calendar day an instant falls on. */
function kolkataDayEnd(at: Date): Date {
  return new Date(kolkataDayStart(at).getTime() + 86_400_000);
}

/** Whole IST calendar days from `from` to `to`, never negative. */
function calendarDaysBetween(from: Date, to: Date): number {
  const ms = kolkataDayStart(to).getTime() - kolkataDayStart(from).getTime();
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.round(ms / 86_400_000));
}

function remainingLabelFor(days: number, inGrace: boolean): string {
  if (inGrace) {
    return days === 0
      ? "Grace ends today"
      : `Grace: ${days} day${days === 1 ? "" : "s"} left`;
  }
  return days === 0 ? "Due today" : `${days} day${days === 1 ? "" : "s"} left`;
}

/**
 * Which phase an order's delivery clock is in, cut at IST calendar days.
 *
 * Days, not instants, and that distinction is the whole function. Compared
 * against `now`, an order due at 03:27 was "promised" until 03:27 and "in
 * grace" for the rest of the SAME date — the date every surface around it
 * (this row's own Due Date column, the order timeline, the creator's
 * countdown) was still calling its due date. An admin filtering the list by
 * "Due Today" got rows back stamped "IN GRACE", because the server picked the
 * stage by date while this picked the label by clock time.
 *
 * A creator keeps the whole of the due date, and the whole of the grace
 * deadline's date after it. The phase changes overnight, never mid-afternoon.
 */
function timelineFromDueAndGrace(
  dueAt: Date,
  graceEnd: Date,
  now: Date,
): DeliveryTimeline {
  const today = kolkataDayStart(now).getTime();

  if (today <= kolkataDayStart(dueAt).getTime()) {
    const days = calendarDaysBetween(now, dueAt);
    return {
      phase: "promised",
      targetAt: kolkataDayEnd(dueAt).toISOString(),
      label: "Due date",
      daysRemaining: days,
      remainingLabel: remainingLabelFor(days, false),
      displayDate: dueAt.toISOString(),
      displayDateLabel: "Due date",
      isInGrace: false,
    };
  }

  if (today <= kolkataDayStart(graceEnd).getTime()) {
    const days = calendarDaysBetween(now, graceEnd);
    return {
      phase: "grace",
      targetAt: kolkataDayEnd(graceEnd).toISOString(),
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
    targetAt: graceEnd.toISOString(),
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
      targetAt: null,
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
      targetAt: null,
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
        targetAt: null,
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
