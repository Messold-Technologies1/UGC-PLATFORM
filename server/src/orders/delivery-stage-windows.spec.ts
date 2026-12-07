import { type Prisma } from '@prisma/client';
import {
  dueTodayWhere,
  inGracePeriodWhere,
  isOverdueWhere,
  kolkataDayStart,
} from './delivery-deadline.util';

/**
 * Due Today / Grace Period / Overdue, as an admin reads them off the sidebar.
 *
 * These used to be cut against `now`, which split a date down the middle: an
 * order due at 1:19pm IST was "due today" in the morning and "in grace" in the
 * afternoon, on the one date every surface — the list's Due Date column, the
 * order timeline, the creator's own countdown — was labelling as its due date.
 * The same applied at the far end, where an order lost the afternoon of the
 * grace date it had been promised.
 *
 * They are cut at IST midnight now, so an order changes stage overnight and
 * the stage always agrees with the date on screen.
 */
describe('delivery stage windows', () => {
  /** The half-open {gte, lt} bound a window puts on one date column. */
  type DateBound = { gte?: Date; lt?: Date };

  const boundOf = (clause: unknown): DateBound =>
    clause && typeof clause === 'object' ? (clause as DateBound) : {};

  const within = (bound: DateBound, value: Date): boolean => {
    if (bound.gte && value < bound.gte) return false;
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

  // The order that prompted this: due 05 Dec 1:19pm, grace 07 Dec 1:19pm.
  const dueAt = istNoon('2026-12-05');
  const graceAt = istNoon('2026-12-07');

  it('reads as due today for the whole of the due date', () => {
    for (const at of ['00:00:01', '09:00:00', '13:19:00', '23:59:59']) {
      expect(stageOf(new Date(`2026-12-05T${at}+05:30`), dueAt, graceAt)).toBe(
        'dueToday',
      );
    }
  });

  it('moves to grace at IST midnight, not when the due time passes', () => {
    // 1:19pm on the due date was the old cut-over. It must not be one now.
    expect(stageOf(new Date('2026-12-05T13:20:00+05:30'), dueAt, graceAt)).toBe(
      'dueToday',
    );
    expect(stageOf(new Date('2026-12-06T00:00:01+05:30'), dueAt, graceAt)).toBe(
      'grace',
    );
  });

  it('keeps the whole of the grace deadline date in grace', () => {
    // "today <= grace date" — an order whose grace runs out at 1:19pm today is
    // still in grace at 11pm, not already overdue.
    for (const at of ['00:00:01', '13:20:00', '23:59:59']) {
      expect(stageOf(new Date(`2026-12-07T${at}+05:30`), dueAt, graceAt)).toBe(
        'grace',
      );
    }
  });

  it('turns overdue the day after the grace date', () => {
    expect(stageOf(new Date('2026-12-08T00:00:01+05:30'), dueAt, graceAt)).toBe(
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

  it('never puts one order in two stages, on any day around the deadlines', () => {
    // The partition is the whole point: the sidebar badges are independent
    // counts, so an overlap would both double-count an order and show it under
    // two stages at once.
    for (let day = 1; day <= 12; day += 1) {
      const date = `2026-12-${String(day).padStart(2, '0')}`;
      for (const at of ['00:00:00', '13:19:00', '23:59:59']) {
        const stage = stageOf(new Date(`${date}T${at}+05:30`), dueAt, graceAt);
        expect(stage).not.toMatch(/^AMBIGUOUS/);
      }
    }
  });

  it('anchors the day boundary to IST, not to the server clock', () => {
    // 20:00 UTC on 6 Dec is already 01:30 IST on 7 Dec. A UTC-based boundary
    // would still call it the 6th and report the order one stage behind what
    // the page is rendering.
    expect(
      kolkataDayStart(new Date('2026-12-06T20:00:00Z')).toISOString(),
    ).toBe(new Date('2026-12-07T00:00:00+05:30').toISOString());
    expect(stageOf(new Date('2026-12-06T20:00:00Z'), dueAt, graceAt)).toBe(
      'grace',
    );
  });
});
