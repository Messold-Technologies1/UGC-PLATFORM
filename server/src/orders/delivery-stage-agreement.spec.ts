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
 * They did not. An order due at 03:27 flipped to "in grace" on the row at
 * 03:27, while the stage filter kept it under Due Today for the rest of the
 * date — so the Due Today tab returned rows stamped IN GRACE, each showing the
 * grace deadline rather than the date the tab had filtered on.
 *
 * Both sides now cut at the deadline instants. This spec is the contract
 * between them: for the same order and the same moment, the server window that
 * matches and the client phase that renders must name the same stage.
 */
describe('delivery stage: server windows agree with the client timeline', () => {
  type DateBound = { gte?: Date; gt?: Date; lte?: Date; lt?: Date };

  const boundOf = (clause: unknown): DateBound =>
    clause && typeof clause === 'object' ? (clause as DateBound) : {};

  const within = (bound: DateBound, value: Date): boolean => {
    if (bound.gte && value < bound.gte) return false;
    if (bound.gt && value <= bound.gt) return false;
    if (bound.lte && value > bound.lte) return false;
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
    const stages = [
      matches(dueTodayWhere(now), dueAt, graceAt) ? 'dueToday' : null,
      matches(inGracePeriodWhere(now), dueAt, graceAt) ? 'grace' : null,
      matches(isOverdueWhere(now), dueAt, graceAt) ? 'overdue' : null,
    ].filter(Boolean);
    // A stage an order is counted in twice is a bug on its own, so fail loudly
    // rather than letting a precedence order hide it.
    expect(stages.length).toBeLessThanOrEqual(1);
    return stages[0] ?? 'none';
  }

  const timelineFor = (dueAt: Date, graceAt: Date, now: Date) => {
    const order: DeliveryTimelineInput = {
      deliveryDaysSnapshot: 5,
      deliveryDueAt: dueAt.toISOString(),
      deliveryGraceDeadlineAt: graceAt.toISOString(),
      status: 'BRIEF_ACCEPTED',
    };
    return getOrderWorkTimeline(order, now);
  };

  // The order from the screenshot: promised 07 Dec 03:27 IST, grace 09 Dec.
  const dueAt = new Date('2026-12-07T03:27:00+05:30');
  const graceAt = new Date('2026-12-09T03:27:00+05:30');

  it('leaves Due Today the moment the deadline passes, on both sides', () => {
    const before = new Date('2026-12-07T03:26:00+05:30');
    expect(serverStage(before, dueAt, graceAt)).toBe('dueToday');
    expect(timelineFor(dueAt, graceAt, before).isInGrace).toBe(false);

    const after = new Date('2026-12-07T03:28:00+05:30');
    expect(serverStage(after, dueAt, graceAt)).toBe('grace');
    expect(timelineFor(dueAt, graceAt, after).isInGrace).toBe(true);
  });

  it('agrees on the stage at every hour across the window', () => {
    for (let day = 5; day <= 11; day += 1) {
      for (const hour of ['00:30', '03:26', '03:28', '12:00', '23:30']) {
        const now = new Date(
          `2026-12-${String(day).padStart(2, '0')}T${hour}:00+05:30`,
        );
        const { phase } = timelineFor(dueAt, graceAt, now);
        const server = serverStage(now, dueAt, graceAt);
        // "promised" covers both a future date and later today; only the
        // latter is the server's dueToday window.
        const client = phase === 'promised' ? 'promised-or-dueToday' : phase;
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

  it('shows the deadline the stage is about, so the row explains itself', () => {
    // The row renders `displayDate` with its time. Due Today must show the
    // promised deadline; once in grace it must show the grace deadline, which
    // is the pairing the old row got wrong.
    const dueToday = timelineFor(
      dueAt,
      graceAt,
      new Date('2026-12-07T03:26:00+05:30'),
    );
    expect(dueToday.displayDate).toBe(dueAt.toISOString());

    const inGrace = timelineFor(
      dueAt,
      graceAt,
      new Date('2026-12-07T03:28:00+05:30'),
    );
    expect(inGrace.displayDate).toBe(graceAt.toISOString());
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

  it('never reports "0 days left" while time is still on the clock', () => {
    // Rounded up, so the last hours of a window read as a day rather than
    // zero — the one phrasing that would make a live deadline look expired.
    for (const at of [
      '2026-12-07T03:26:00+05:30',
      '2026-12-09T03:26:00+05:30',
      '2026-12-06T12:00:00+05:30',
    ]) {
      const { remainingLabel } = timelineFor(dueAt, graceAt, new Date(at));
      expect({ at, label: remainingLabel }).not.toEqual({
        at,
        label: expect.stringContaining('0 day'),
      });
    }
  });
});
