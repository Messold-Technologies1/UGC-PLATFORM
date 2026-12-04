import {
  deliveryReminderKeyForDaysUntil,
  kolkataCalendarDaysUntil,
} from './delivery-deadline.util';

/**
 * The reminder cadence a creator sees before a delivery deadline. The banding
 * is by whole IST calendar days on purpose, so the three reminders never
 * overlap and a deadline late in the day is still "today", not "tomorrow".
 */
describe('delivery reminder banding', () => {
  describe('deliveryReminderKeyForDaysUntil', () => {
    it('maps 2 / 1 / 0 days to the three reminders', () => {
      expect(deliveryReminderKeyForDaysUntil(2)).toBe(
        'order-delivery-reminder-2d-for-creator',
      );
      expect(deliveryReminderKeyForDaysUntil(1)).toBe(
        'order-delivery-reminder-1d-for-creator',
      );
      expect(deliveryReminderKeyForDaysUntil(0)).toBe(
        'order-delivery-due-today-for-creator',
      );
    });

    it('sends no reminder more than 2 days out or once past due', () => {
      expect(deliveryReminderKeyForDaysUntil(3)).toBeNull();
      expect(deliveryReminderKeyForDaysUntil(-1)).toBeNull();
    });
  });

  describe('kolkataCalendarDaysUntil', () => {
    // 2026-10-05 12:00 IST == 2026-10-05 06:30 UTC.
    const now = new Date('2026-10-05T06:30:00Z');

    it('counts whole calendar days, not hours', () => {
      // Later the same IST day → today, even 9+ hours ahead.
      expect(
        kolkataCalendarDaysUntil(new Date('2026-10-05T16:30:00Z'), now),
      ).toBe(0);
      // Next IST day → 1, though only ~20 hours away.
      expect(
        kolkataCalendarDaysUntil(new Date('2026-10-06T02:30:00Z'), now),
      ).toBe(1);
      expect(
        kolkataCalendarDaysUntil(new Date('2026-10-07T12:00:00Z'), now),
      ).toBe(2);
    });

    it('is negative once the deadline date has passed', () => {
      // 2026-10-04 06:00 UTC is 2026-10-04 11:30 IST — the previous IST day.
      expect(
        kolkataCalendarDaysUntil(new Date('2026-10-04T06:00:00Z'), now),
      ).toBe(-1);
    });

    it('rolls the day at IST midnight, not UTC midnight', () => {
      // 2026-10-05 20:00 UTC is 2026-10-06 01:30 IST — already tomorrow in IST.
      const lateUtc = new Date('2026-10-05T20:00:00Z');
      expect(
        kolkataCalendarDaysUntil(new Date('2026-10-06T10:00:00Z'), lateUtc),
      ).toBe(0);
    });
  });
});
