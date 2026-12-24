import { NOTIFICATION_EVENT_KEYS } from './event-catalog';
import {
  NOTIFICATION_EVENT_CATEGORIES,
  eventCategory,
  eventKeysInCategory,
} from './event-categories';

describe('notification event categories', () => {
  it('places every catalog event in a real area', () => {
    // The admin filter is driven by this, so an event that falls through lands
    // under "other" and is effectively hidden from anyone filtering by area.
    // Naming the offenders rather than counting them so the fix is obvious:
    // either the key follows the convention or it gets an explicit entry.
    const uncategorised = NOTIFICATION_EVENT_KEYS.filter(
      (key) => eventCategory(key) === 'OTHER',
    );

    expect(uncategorised).toEqual([]);
  });

  it('reads the area from the product, not from who it reaches', () => {
    // The two cases where the recipient in the key would give the wrong answer.
    expect(eventCategory('order-chat-message-for-creator')).toBe('ORDER');
    expect(eventCategory('broadcast-creators-listed')).toBe('BROADCAST');
    // And the one key that predates the prefix convention.
    expect(eventCategory('social-connection-expired')).toBe('CREATOR');
  });

  it('keeps agency links with the rest of the agency events', () => {
    expect(eventCategory('agency-link-requested')).toBe('AGENCY');
    expect(eventCategory('agency-welcome')).toBe('AGENCY');
  });

  it('falls back to other for a key that is no longer in code', () => {
    // Deprecated rows stay in the admin table; the filter must not throw on them.
    expect(eventCategory('password-reset')).toBe('OTHER');
    expect(eventCategory('')).toBe('OTHER');
  });

  it('leaves no area empty', () => {
    // An area with nothing in it would show an empty filter chip.
    const populated = NOTIFICATION_EVENT_CATEGORIES.filter(
      (category) => eventKeysInCategory(category).length > 0,
    );

    expect([...populated].sort()).toEqual(
      ['AGENCY', 'BRAND', 'BROADCAST', 'CREATOR', 'ORDER'].sort(),
    );
  });
});
