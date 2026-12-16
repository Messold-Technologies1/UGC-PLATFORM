import { OrderStatus } from '@prisma/client';
import {
  BAN_SAFE_ORDER_STATUSES,
  banBlockingOrdersWhere,
  bannedCreatorWhere,
  excludeBannedCreators,
  isCreatorBanned,
  notBannedCreatorWhere,
} from './creator-ban.util';

describe('creator-ban.util', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');
  const future = new Date('2026-06-15T00:00:00.000Z');
  const past = new Date('2026-05-15T00:00:00.000Z');

  describe('isCreatorBanned', () => {
    it('is banned while the window is still open', () => {
      expect(isCreatorBanned({ bannedUntil: future }, now)).toBe(true);
    });

    it('is not banned once the window has passed — no job required', () => {
      // The whole point of storing a timestamp rather than a flag: the ban
      // ends on its own, so a creator is back the moment it lapses even if
      // nothing has run since.
      expect(isCreatorBanned({ bannedUntil: past }, now)).toBe(false);
    });

    it('is not banned on the exact expiry instant', () => {
      expect(isCreatorBanned({ bannedUntil: now }, now)).toBe(false);
    });

    it('treats a never-banned creator as not banned', () => {
      expect(isCreatorBanned({ bannedUntil: null }, now)).toBe(false);
      expect(isCreatorBanned(null, now)).toBe(false);
      expect(isCreatorBanned(undefined, now)).toBe(false);
    });
  });

  describe('where predicates', () => {
    it('asks for bans still in force', () => {
      expect(bannedCreatorWhere(now)).toEqual({ bannedUntil: { gt: now } });
    });

    it('reaches NULL rows, which a NOT over a nullable column would drop', () => {
      // `NOT bannedUntil > now` is NULL for a never-banned creator, so it
      // would hide everyone who has never been banned — i.e. almost everyone.
      expect(notBannedCreatorWhere(now)).toEqual({
        OR: [{ bannedUntil: null }, { bannedUntil: { lte: now } }],
      });
    });

    it('ANDs the gate onto an existing where without disturbing it', () => {
      expect(excludeBannedCreators({ isListed: true }, now)).toEqual({
        AND: [{ isListed: true }, notBannedCreatorWhere(now)],
      });
    });
  });

  describe('banBlockingOrdersWhere', () => {
    it('blocks on everything that is not settled or dead', () => {
      expect(banBlockingOrdersWhere('creator-1')).toEqual({
        creatorId: 'creator-1',
        status: { notIn: [...BAN_SAFE_ORDER_STATUSES] },
      });
    });

    it('does not block on an order the creator is finished with', () => {
      // ACCEPTED is in the safe set: the brand has signed off and only the
      // payout is left, which admin runs and a ban does not touch.
      for (const status of [
        OrderStatus.ACCEPTED,
        OrderStatus.CREATOR_PAYMENT_DONE,
        OrderStatus.REJECTED,
        OrderStatus.REFUNDED,
        OrderStatus.CANCELLED_CREDITED,
        OrderStatus.PAYMENT_EXPIRED,
      ]) {
        expect(BAN_SAFE_ORDER_STATUSES).toContain(status);
      }
    });

    it('blocks on work in flight, including an open dispute', () => {
      for (const status of [
        OrderStatus.PENDING_PAYMENT,
        OrderStatus.BRIEF_SUBMISSION_PENDING,
        OrderStatus.BRIEF_SUBMITTED,
        OrderStatus.BRIEF_ACCEPTED,
        OrderStatus.PRODUCT_SHIPPED,
        OrderStatus.PRODUCT_RECEIVED,
        OrderStatus.DELIVERED,
        OrderStatus.REVISION_REQUESTED,
        OrderStatus.REVISION_SUBMITTED,
        OrderStatus.DISPUTED,
      ]) {
        expect(BAN_SAFE_ORDER_STATUSES).not.toContain(status);
      }
    });

    it('covers every order status exactly once, so a new one is a decision', () => {
      // If a status is added to the enum this fails, which is the point: a
      // new state has to be classified as blocking or safe on purpose.
      const all = Object.values(OrderStatus);
      const blocking = all.filter(
        (s) => !BAN_SAFE_ORDER_STATUSES.includes(s),
      );
      expect(blocking.length + BAN_SAFE_ORDER_STATUSES.length).toBe(all.length);
      expect(all).toHaveLength(16);
    });
  });
});
