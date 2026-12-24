import { NOTIFICATION_EVENT_KEYS } from './event-catalog';
import {
  NOTIFICATION_EVENT_CATEGORIES,
  eventCategory,
  eventKeysInCategory,
  templateArea,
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

  describe('templateArea', () => {
    it('takes the area of the event the template is wired to', () => {
      // The strongest signal: this is the mail that event actually sends, so
      // it holds even when the template has been renamed away from the key.
      expect(
        templateArea({
          name: 'the-nice-one',
          category: 'CREATOR',
          events: [{ key: 'order-placed-for-brand' }],
        }),
      ).toBe('ORDER');
    });

    it('falls back to the category an admin picked', () => {
      // A standalone template: no event yet, but the pick was deliberate.
      expect(
        templateArea({ name: 'summer-promo', category: 'AGENCY', events: [] }),
      ).toBe('AGENCY');
    });

    it('falls back to the name, which the bundled templates match to a key', () => {
      // Without this most of the list reads as "other" until every template
      // has been linked, since the seeded ones carry no category.
      expect(
        templateArea({ name: 'agency-welcome', category: null, events: [] }),
      ).toBe('AGENCY');
      expect(templateArea({ name: 'broadcast-brands' })).toBe('BROADCAST');
    });

    it('reads as other when nothing says where it belongs', () => {
      expect(
        templateArea({ name: 'untitled', category: null, events: [] }),
      ).toBe('OTHER');
    });
  });
});
