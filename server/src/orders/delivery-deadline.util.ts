import { type Prisma, OrderStatus } from '@prisma/client';

export const DELIVERY_GRACE_DAYS = 2;

/**
 * Days added to the delivery due date each time a brand requests a revision.
 *
 * A revision is a re-edit, not a reshoot, so this is deliberately shorter than
 * any package's `deliveryDaysSnapshot`. It is a platform constant rather than
 * something a creator sets: every order gets it from day one, with no package
 * migration and nothing for a creator to configure.
 */
export const REVISION_DELIVERY_DAYS = 2;

/**
 * How long a brand has to review delivered content before the order accepts
 * itself, when `ORDER_AUTO_ACCEPT_DAYS` says nothing.
 *
 * Calendar days, like DELIVERY_GRACE_DAYS and the package's own
 * `deliveryDaysSnapshot` — every other clock in the order is counted this way,
 * and a working-day calendar (with holidays) is not something the platform has.
 */
export const DEFAULT_AUTO_ACCEPT_DAYS = 5;

/**
 * The review window, from `ORDER_AUTO_ACCEPT_DAYS`.
 *
 * Env-driven and pure, like {@link resolveOrderCompletionCreditPaise}: the
 * length of the window is a business decision, and changing it on test to watch
 * the sweep actually fire should not be a deploy. Anything unreadable — unset,
 * blank, a word, zero, negative — falls back to the default rather than
 * disabling the deadline, because a typo must not quietly strand every order in
 * DELIVERED again.
 *
 * Fractional values are allowed ON PURPOSE: 5 days is a long time to sit and
 * watch a cron, and `ORDER_AUTO_ACCEPT_DAYS=0.01` (about 15 minutes) makes the
 * whole flow testable in one sitting. Production uses whole days.
 */
export function resolveAutoAcceptDays(
  raw: string | number | undefined,
): number {
  const days = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
  if (!Number.isFinite(days) || days <= 0) return DEFAULT_AUTO_ACCEPT_DAYS;
  return days;
}

export function addCalendarDays(date: Date, days: number): Date {
  // Whole days move the calendar date, which keeps the wall-clock time across
  // a DST change — the behaviour every deadline in this file relies on.
  // `setDate` truncates, so a fractional window (test only, see
  // `resolveAutoAcceptDays`) has to be added as elapsed time instead.
  if (!Number.isInteger(days)) {
    return new Date(date.getTime() + days * 86_400_000);
  }
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * The statuses in which the CREATOR owes the next delivery.
 *
 * Keyed on status rather than `deliveredAt: null`, which is what these filters
 * used to test. `requestRevision` leaves `deliveredAt` set from the first
 * delivery, so an order waiting on a revision still looks "delivered" by that
 * measure — and every revision cycle was therefore invisible to the grace
 * filter, however far past its deadline it ran.
 *
 * Statuses where the clock is on the BRAND (review, brief submission) are
 * deliberately absent: a creator is never late for time the brand is spending.
 */
export const CREATOR_OWES_DELIVERY_STATUSES: OrderStatus[] = [
  OrderStatus.BRIEF_ACCEPTED,
  OrderStatus.PRODUCT_SHIPPED,
  OrderStatus.PRODUCT_RECEIVED,
  OrderStatus.REVISION_REQUESTED,
];

/**
 * The creator-facing delivery reminder for a given number of whole calendar
 * days left before the deadline, or null when no reminder is due that day.
 *
 * Calendar days, not hours, so the three reminders are disjoint and read the
 * way a creator thinks about a deadline ("2 days left", "tomorrow", "today")
 * rather than firing twice in the final 24 hours. Past the deadline the answer
 * is null — that window belongs to the grace notice, not a reminder.
 */
export type DeliveryReminderEventKey =
  | 'order-delivery-reminder-2d-for-creator'
  | 'order-delivery-reminder-1d-for-creator'
  | 'order-delivery-due-today-for-creator';

export function deliveryReminderKeyForDaysUntil(
  daysUntil: number,
): DeliveryReminderEventKey | null {
  if (daysUntil === 2) return 'order-delivery-reminder-2d-for-creator';
  if (daysUntil === 1) return 'order-delivery-reminder-1d-for-creator';
  if (daysUntil === 0) return 'order-delivery-due-today-for-creator';
  return null;
}

/**
 * Whole calendar days from `now` to `deadline`, counted in IST — the timezone
 * every rendered deadline already uses. 0 means the deadline falls today, 1
 * tomorrow, and a negative number means it is already past.
 *
 * Both instants are floored to their IST calendar date before subtracting, so
 * the result is a day count, not an hours-remaining division: a deadline at
 * 9am and one at 9pm on the same date are both "today".
 */
export function kolkataCalendarDaysUntil(deadline: Date, now: Date): number {
  const today = Date.parse(`${kolkataIsoDate(now)}T00:00:00Z`);
  const due = Date.parse(`${kolkataIsoDate(deadline)}T00:00:00Z`);
  return Math.round((due - today) / 86_400_000);
}

/** The IST calendar date an instant falls on, as YYYY-MM-DD. */
function kolkataIsoDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * Midnight IST at the start of the calendar day an instant falls on.
 *
 * The anchor every delivery-stage window below is built from, so the stages
 * answer the question an admin is actually asking — "is this order due TODAY?"
 * — in the same timezone the page renders every deadline in. Comparing against
 * `now` instead would split the due date in half: an order due at 1:19pm would
 * read as due in the morning and overdue in the afternoon, on the one date the
 * UI is showing as its due date.
 *
 * IST is a fixed +05:30 with no daylight saving, so the offset literal is
 * exact for every date and the next boundary is always 24h later.
 */
export function kolkataDayStart(at: Date): Date {
  return new Date(`${kolkataIsoDate(at)}T00:00:00+05:30`);
}

const ONE_DAY_MS = 86_400_000;

/**
 * Orders whose promised due date falls on today's IST date, delivery still
 * owed — the last day a creator can deliver without eating into grace.
 *
 * Disjoint from {@link inGracePeriodWhere} and {@link isOverdueWhere} by
 * construction: the three windows partition the due-date timeline at IST day
 * boundaries, so no order is ever counted in two stages at once.
 */
export function dueTodayWhere(now: Date = new Date()): Prisma.OrderWhereInput {
  const dayStart = kolkataDayStart(now);
  return {
    status: { in: CREATOR_OWES_DELIVERY_STATUSES },
    deliveryDueAt: {
      gte: dayStart,
      lt: new Date(dayStart.getTime() + ONE_DAY_MS),
    },
  };
}

/**
 * Orders past the promised due DATE but still inside the grace window, with
 * the delivery still owed: today is after the due date and on or before the
 * grace deadline's date.
 *
 * Bounded by IST day, not by the deadline instants. Against `now`, an order
 * due today at 1:19pm entered grace at 1:19pm — on the date the admin list and
 * the creator's own countdown both still label as its due date — and an order
 * whose grace ran out at 1:19pm today jumped to Overdue halfway through the
 * day it was told it had. Both read as the page contradicting itself.
 *
 * The reminder clock already counts in IST days
 * ({@link kolkataCalendarDaysUntil} drives the 2-day / 1-day / due-today
 * nudges), so this brings the stage windows into step with the notices
 * creators are already getting.
 */
export function inGracePeriodWhere(
  now: Date = new Date(),
): Prisma.OrderWhereInput {
  const dayStart = kolkataDayStart(now);
  return {
    status: { in: CREATOR_OWES_DELIVERY_STATUSES },
    deliveryDueAt: { lt: dayStart },
    deliveryGraceDeadlineAt: { gte: dayStart },
  };
}

/**
 * Orders that have run out the grace period with the delivery still owed.
 *
 * The deadline alone is not enough to call an order late: an order that was
 * delivered, accepted or cancelled keeps the deadline it had, so a bare
 * `deliveryGraceDeadlineAt < now` would sweep up most of the finished table.
 * The status set is what narrows it to work somebody is still waiting on.
 *
 * Orders predating the delivery-deadline fields have a null deadline and are
 * excluded by the comparison, which is the right answer — nothing recorded
 * what they were due.
 */
export function isOverdueWhere(now: Date = new Date()): Prisma.OrderWhereInput {
  return {
    status: { in: CREATOR_OWES_DELIVERY_STATUSES },
    // Day-bounded like the two windows above: a creator keeps the whole of the
    // grace deadline's date, rather than losing the afternoon of it.
    deliveryGraceDeadlineAt: { lt: kolkataDayStart(now) },
  };
}

/** Promised delivery due date from when the delivery clock starts. */
export function computeDeliveryDueAt(
  startAt: Date,
  deliveryDaysSnapshot: number,
): Date {
  return addCalendarDays(startAt, deliveryDaysSnapshot);
}

/** Final cutoff after the grace period following the promised due date. */
export function computeDeliveryGraceDeadlineAt(deliveryDueAt: Date): Date {
  return addCalendarDays(deliveryDueAt, DELIVERY_GRACE_DAYS);
}

/**
 * Deadline after which delivered content accepts itself, or null when no clock
 * should be running.
 *
 * Anchored to the LATER of the promised due date and the actual delivery, which
 * is the only reading that is fair in both directions. Anchoring to the due
 * date alone would auto-accept a late delivery almost immediately — deliver six
 * days late and the brand's five days are already spent. Anchoring to the
 * delivery alone would punish a creator for being early: a video sent on day 2
 * of a ten-day package would close on day 7, before the brand expected to look
 * at it.
 *
 * `deliveryDueAt` is null on orders predating the delivery-deadline fields, so
 * those fall back to the delivery itself rather than never auto-accepting.
 */
export function computeAutoAcceptAt(params: {
  deliveryDueAt: Date | null;
  deliveredAt: Date | null;
  /** Window length, from {@link resolveAutoAcceptDays}. */
  days: number;
}): Date | null {
  if (!params.deliveredAt) return null;
  const anchor =
    params.deliveryDueAt && params.deliveryDueAt > params.deliveredAt
      ? params.deliveryDueAt
      : params.deliveredAt;
  return addCalendarDays(anchor, params.days);
}

export function computeDeliveryDeadlines(
  startAt: Date,
  deliveryDaysSnapshot: number,
): { deliveryDueAt: Date; deliveryGraceDeadlineAt: Date } {
  const deliveryDueAt = computeDeliveryDueAt(startAt, deliveryDaysSnapshot);
  return {
    deliveryDueAt,
    deliveryGraceDeadlineAt: computeDeliveryGraceDeadlineAt(deliveryDueAt),
  };
}

/**
 * Deadlines for a revision, counted from the moment the brand asked for it.
 *
 * NOT an extension of the previous due date: by the time a brand has reviewed
 * a delivery and asked for changes, that date is almost always in the past, so
 * adding to it would hand the creator a deadline that has already expired. The
 * clock a creator is actually held to starts when the work lands back with
 * them.
 *
 * Every revision gets its own window, because the gap before each one is the
 * brand's reading time, which a creator does not control.
 */
export function computeRevisionDeadlines(
  revisionRequestedAt: Date,
  days: number = REVISION_DELIVERY_DAYS,
): { deliveryDueAt: Date; deliveryGraceDeadlineAt: Date } {
  const deliveryDueAt = addCalendarDays(revisionRequestedAt, days);
  return {
    deliveryDueAt,
    deliveryGraceDeadlineAt: computeDeliveryGraceDeadlineAt(deliveryDueAt),
  };
}

/**
 * Briefs accepted on an order that needs a physical product, where the brand
 * has not marked it shipped yet.
 *
 * Derived rather than a status of its own: `BRIEF_ACCEPTED` plus
 * `requiresPhysicalProductShipment` already says it exactly, and the moment
 * the brand marks the parcel sent the status moves to `PRODUCT_SHIPPED`. A new
 * OrderStatus would mean a migration, a state-machine change and a backfill of
 * every existing order to describe something the columns already record.
 *
 * This is the one delivery stage where the clock is on the BRAND, which is why
 * brief acceptance deliberately leaves the delivery deadlines null here (see
 * `acceptBrief`) and why the status is absent from
 * {@link CREATOR_OWES_DELIVERY_STATUSES}.
 */
export function awaitingProductShipmentWhere(): Prisma.OrderWhereInput {
  return {
    status: OrderStatus.BRIEF_ACCEPTED,
    requiresPhysicalProductShipment: true,
  };
}
