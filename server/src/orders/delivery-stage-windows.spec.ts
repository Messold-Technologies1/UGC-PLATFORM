import { type Prisma } from '@prisma/client';
import {
  dueTodayWhere,
  inGracePeriodWhere,
  isOverdueWhere,
  dayStart,
} from './delivery-deadline.util';

/**
 * Due Today / Grace Period / Overdue, as an admin reads them off the sidebar.
 *
 * Cut at the deadline instants, because a deadline is a moment: an order due
 * at 1:19pm is in its grace period from 1:19pm, and the row on screen says so.
 * "Today" is still a calendar question, so Due Today is bounded above by the
 * end of the IST day — but below by `now`, so an order leaves the tab the
 * moment its deadline passes instead of lingering there contradicting its own
 * row.
 *
 * The three windows must partition the timeline: the sidebar badges are
 * independent counts, so an overlap would double-count an order and show it
 * under two stages at once.
 */
describe('delivery stage windows', () => {
  /** The bound a window puts on one date column. */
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

  /** Does `where` admit an order with these two deadlines? */
  function matches(
    where: Prisma.OrderWhereInput,
    dueAt: Date,
    graceAt: Date,
  ): boolean {
    return (
      within(boundOf(where.deliveryDueAt), dueAt) &&
      within(boundOf(where.deliveryGraceDeadlineAt), graceAt)
    );
  }

  /** IST noon on a date, i.e. a deadline squarely inside that calendar day. */
  const istNoon = (isoDate: string) => new Date(`${isoDate}T12:00:00+05:30`);

  const stageOf = (now: Date, dueAt: Date, graceAt: Date): string => {
    const hits = [
      matches(dueTodayWhere(now), dueAt, graceAt) && 'dueToday',
      matches(inGracePeriodWhere(now), dueAt, graceAt) && 'grace',
      matches(isOverdueWhere(now), dueAt, graceAt) && 'overdue',
    ].filter(Boolean);
    // Two stages claiming one order is the bug this partition exists to make
    // impossible, so surface it rather than letting a lucky first match hide it.
    if (hits.length > 1) return `AMBIGUOUS(${hits.join('+')})`;
    return (hits[0] as string) ?? 'none';
  };

  // The order that prompted this: due 05 Dec 12:00, grace 07 Dec 12:00.
  const dueAt = istNoon('2026-12-05');
  const graceAt = istNoon('2026-12-07');

  it('reads as due today from midnight until the deadline passes', () => {
    for (const at of ['00:00:01', '09:00:00', '11:59:59']) {
      expect(stageOf(new Date(`2026-12-05T${at}+05:30`), dueAt, graceAt)).toBe(
        'dueToday',
      );
    }
  });

  it('moves to grace when the due time passes, not at midnight', () => {
    expect(stageOf(new Date('2026-12-05T12:00:01+05:30'), dueAt, graceAt)).toBe(
      'grace',
    );
    expect(stageOf(new Date('2026-12-05T23:59:59+05:30'), dueAt, graceAt)).toBe(
      'grace',
    );
  });

  it('gives the deadline instant itself to grace, and only to grace', () => {
    // Both windows touch this instant. Exactly one may claim it, and it is the
    // one the creator-facing timeline picks: at the deadline, grace has begun.
    expect(stageOf(dueAt, dueAt, graceAt)).toBe('grace');
    expect(stageOf(graceAt, dueAt, graceAt)).toBe('overdue');
  });

  it('stays in grace until the grace deadline passes', () => {
    for (const at of ['2026-12-06T09:00:00', '2026-12-07T11:59:59']) {
      expect(stageOf(new Date(`${at}+05:30`), dueAt, graceAt)).toBe('grace');
    }
  });

  it('turns overdue the moment grace runs out', () => {
    expect(stageOf(new Date('2026-12-07T12:00:01+05:30'), dueAt, graceAt)).toBe(
      'overdue',
    );
    expect(stageOf(new Date('2027-01-20T09:00:00+05:30'), dueAt, graceAt)).toBe(
      'overdue',
    );
  });

  it('claims nothing before the due date', () => {
    expect(stageOf(new Date('2026-12-04T23:59:59+05:30'), dueAt, graceAt)).toBe(
      'none',
    );
  });

  it('never puts one order in two stages, at any moment around the deadlines', () => {
    for (let day = 1; day <= 12; day += 1) {
      const date = `2026-12-${String(day).padStart(2, '0')}`;
      for (const at of ['00:00:00', '11:59:59', '12:00:00', '23:59:59']) {
        const stage = stageOf(new Date(`${date}T${at}+05:30`), dueAt, graceAt);
        expect({ at: `${date}T${at}`, stage }).not.toEqual({
          at: `${date}T${at}`,
          stage: expect.stringMatching(/^AMBIGUOUS/),
        });
      }
    }
  });

  it('anchors "today" to IST, not to the server clock', () => {
    // 20:00 UTC on 6 Dec is already 01:30 IST on 7 Dec. Only the upper bound
    // of Due Today is a calendar edge, and it has to be India's midnight: a
    // UTC-based one would hold an order in the tab past the date it shows.
    expect(dayStart(new Date('2026-12-06T20:00:00Z')).toISOString()).toBe(
      new Date('2026-12-07T00:00:00+05:30').toISOString(),
    );

    const dueLate = istNoon('2026-12-07');
    const graceLate = istNoon('2026-12-09');
    // 01:30 IST on the 7th: the deadline is later that same IST day.
    expect(stageOf(new Date('2026-12-06T20:00:00Z'), dueLate, graceLate)).toBe(
      'dueToday',
    );
    // 18:40 UTC is 00:10 IST on the 8th — a new IST day, so no longer today.
    expect(stageOf(new Date('2026-12-07T18:40:00Z'), dueLate, graceLate)).toBe(
      'grace',
    );
  });
});
