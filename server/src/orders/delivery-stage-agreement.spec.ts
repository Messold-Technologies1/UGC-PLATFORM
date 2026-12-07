import { type Prisma } from '@prisma/client';
import {
  CREATOR_OWES_DELIVERY_STATUSES,
  dueTodayWhere,
  inGracePeriodWhere,
  isOverdueWhere,
} from './delivery-deadline.util';
import {
  CREATOR_OWES_DELIVERY_STATUSES as CLIENT_CREATOR_OWES_DELIVERY_STATUSES,
  getOrderWorkTimeline,
  type DeliveryTimelineInput,
} from '../../../client/features/orders/lib/delivery-timeline';

/**
 * The server decides which stage an order is COUNTED under; the client decides
 * what the row SAYS about it. They are separate implementations, and they have
 * to give the same answer.
 *
 * They did not. The server picked the stage by IST date while the client
 * picked the label by clock time, so an order due today at 03:27 was listed
 * under "Due Today" and stamped "IN GRACE — 9 Dec" in the same row, against a
 * promised due date of 7 Dec. Whichever one an admin believed, the other was
 * contradicting it on screen.
 *
 * This spec is the contract between them: for the same order and the same
 * instant, the server window that matches and the client phase that renders
 * must name the same stage.
 */
describe('delivery stage: server windows agree with the client timeline', () => {
  type DateBound = { gte?: Date; lt?: Date };

  const boundOf = (clause: unknown): DateBound =>
    clause && typeof clause === 'object' ? (clause as DateBound) : {};

  const within = (bound: DateBound, value: Date): boolean => {
    if (bound.gte && value < bound.gte) return false;
    if (bound.lt && value >= bound.lt) return false;
    return true;
  };

  const matches = (
    where: Prisma.OrderWhereInput,
    dueAt: Date,
    graceAt: Date,
  ): boolean =>
    within(boundOf(where.deliveryDueAt), dueAt) &&
    within(boundOf(where.deliveryGraceDeadlineAt), graceAt);

  /** Which sidebar stage the SERVER would file this order under. */
  function serverStage(now: Date, dueAt: Date, graceAt: Date): string {
    if (matches(dueTodayWhere(now), dueAt, graceAt)) return 'dueToday';
    if (matches(inGracePeriodWhere(now), dueAt, graceAt)) return 'grace';
    if (matches(isOverdueWhere(now), dueAt, graceAt)) return 'overdue';
    return 'none';
  }

  /** Which stage the CLIENT row would claim, from the same two deadlines. */
  function clientStage(now: Date, dueAt: Date, graceAt: Date): string {
    const order: DeliveryTimelineInput = {
      deliveryDaysSnapshot: 5,
      briefAcceptedAt: '2026-12-02T03:27:00+05:30',
      deliveryDueAt: dueAt.toISOString(),
      deliveryGraceDeadlineAt: graceAt.toISOString(),
      status: 'BRIEF_ACCEPTED',
    };
    const { phase } = getOrderWorkTimeline(order, now);
    // The client's "promised" covers every date up to and including the due
    // date; only the due date itself is the server's dueToday window.
    if (phase === 'grace') return 'grace';
    if (phase === 'overdue') return 'overdue';
    return 'promised-or-dueToday';
  }

  // The order from the screenshot: promised 07 Dec 03:27 IST, grace 09 Dec.
  const dueAt = new Date('2026-12-07T03:27:00+05:30');
  const graceAt = new Date('2026-12-09T03:27:00+05:30');

  it('does not call an order due today "in grace" once its due time passes', () => {
    // 10am on the due date: past 03:27, which is exactly what used to flip the
    // client to grace while the server still filed it under Due Today.
    const now = new Date('2026-12-07T10:00:00+05:30');

    expect(serverStage(now, dueAt, graceAt)).toBe('dueToday');
    expect(clientStage(now, dueAt, graceAt)).toBe('promised-or-dueToday');
  });

  it('shows the promised due date, not the grace deadline, while due today', () => {
    // The row renders `displayDate`, so this is the "Dec 9" the column was
    // showing against an order whose promised date was Dec 7.
    const now = new Date('2026-12-07T10:00:00+05:30');
    const timeline = getOrderWorkTimeline(
      {
        deliveryDaysSnapshot: 5,
        deliveryDueAt: dueAt.toISOString(),
        deliveryGraceDeadlineAt: graceAt.toISOString(),
        status: 'BRIEF_ACCEPTED',
      },
      now,
    );

    expect(timeline.displayDate).toBe(dueAt.toISOString());
    expect(timeline.isInGrace).toBe(false);
    expect(timeline.remainingLabel).toBe('Due today');
  });

  it('agrees on every stage across the whole window, at every hour', () => {
    for (let day = 5; day <= 11; day += 1) {
      for (const hour of ['00:30', '03:26', '03:28', '12:00', '23:30']) {
        const now = new Date(
          `2026-12-${String(day).padStart(2, '0')}T${hour}:00+05:30`,
        );
        const server = serverStage(now, dueAt, graceAt);
        const client = clientStage(now, dueAt, graceAt);
        const expected =
          server === 'dueToday' || server === 'none'
            ? 'promised-or-dueToday'
            : server;
        expect({ at: now.toISOString(), stage: client }).toEqual({
          at: now.toISOString(),
          stage: expected,
        });
      }
    }
  });

  it('counts the same statuses as owing a delivery', () => {
    // The client cannot import the Prisma enum, so it keeps its own copy of
    // this list. If the server adds a status the creator owes delivery on, an
    // order in it would be counted under a stage while the admin row refused
    // to label it — the same split this spec exists to prevent.
    expect([...CLIENT_CREATOR_OWES_DELIVERY_STATUSES].sort()).toEqual(
      [...CREATOR_OWES_DELIVERY_STATUSES].map(String).sort(),
    );
  });

  it('counts down to the end of the phase, not the stored instant', () => {
    // The brand's banner ticks against `targetAt`. Phases turn over at
    // midnight IST, so on the due date after 03:27 a target of 03:27 is in the
    // past: the countdown would read all zeros for the rest of the day while
    // still captioned "Delivery due in".
    const now = new Date('2026-12-07T10:00:00+05:30');
    const { targetAt, phase } = getOrderWorkTimeline(
      {
        deliveryDaysSnapshot: 5,
        deliveryDueAt: dueAt.toISOString(),
        deliveryGraceDeadlineAt: graceAt.toISOString(),
        status: 'BRIEF_ACCEPTED',
      },
      now,
    );

    expect(phase).toBe('promised');
    expect(new Date(targetAt!).getTime()).toBeGreaterThan(now.getTime());
    // Exactly midnight IST ending the due date, which is when the phase flips.
    expect(targetAt).toBe(new Date('2026-12-08T00:00:00+05:30').toISOString());
  });

  it('keeps the countdown ahead of now at every hour of every live phase', () => {
    for (let day = 5; day <= 9; day += 1) {
      for (const hour of ['00:30', '03:26', '03:28', '12:00', '23:30']) {
        const now = new Date(
          `2026-12-${String(day).padStart(2, '0')}T${hour}:00+05:30`,
        );
        const { phase, targetAt } = getOrderWorkTimeline(
          {
            deliveryDaysSnapshot: 5,
            deliveryDueAt: dueAt.toISOString(),
            deliveryGraceDeadlineAt: graceAt.toISOString(),
            status: 'BRIEF_ACCEPTED',
          },
          now,
        );
        if (phase !== 'promised' && phase !== 'grace') continue;
        expect({
          at: now.toISOString(),
          ahead: new Date(targetAt!).getTime() > now.getTime(),
        }).toEqual({ at: now.toISOString(), ahead: true });
      }
    }
  });

  it('never reports "0 days left"', () => {
    // A day-based count makes 0 mean "today", which the old phrasing rendered
    // as "0 days left" — the one string the shared label exists to prevent.
    for (let day = 5; day <= 11; day += 1) {
      const now = new Date(
        `2026-12-${String(day).padStart(2, '0')}T12:00:00+05:30`,
      );
      const { remainingLabel } = getOrderWorkTimeline(
        {
          deliveryDaysSnapshot: 5,
          deliveryDueAt: dueAt.toISOString(),
          deliveryGraceDeadlineAt: graceAt.toISOString(),
          status: 'BRIEF_ACCEPTED',
        },
        now,
      );
      expect(remainingLabel ?? '').not.toContain('0 day');
    }
  });
});
