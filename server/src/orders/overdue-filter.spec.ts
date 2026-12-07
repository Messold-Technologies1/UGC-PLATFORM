import { OrderStatus } from '@prisma/client';
import {
  CREATOR_OWES_DELIVERY_STATUSES,
  awaitingProductShipmentWhere,
  dueTodayWhere,
  inGracePeriodWhere,
  isOverdueWhere,
  kolkataDayStart,
} from './delivery-deadline.util';

/**
 * Late work is identified by who owes the next delivery, not by `deliveredAt`.
 *
 * `requestRevision` leaves `deliveredAt` set from the first delivery, so the
 * earlier `deliveredAt: null` test made every revision cycle invisible to the
 * grace filter no matter how far past its deadline it ran.
 */
describe('late-delivery filters', () => {
  const now = new Date('2026-12-02T10:00:00.000Z');
  const dayStart = kolkataDayStart(now);

  it('counts an order awaiting a revision as owed by the creator', () => {
    expect(CREATOR_OWES_DELIVERY_STATUSES).toContain(
      OrderStatus.REVISION_REQUESTED,
    );
  });

  it('leaves statuses where the brand holds the clock out of the set', () => {
    for (const status of [
      OrderStatus.PENDING_PAYMENT,
      OrderStatus.BRIEF_SUBMISSION_PENDING,
      OrderStatus.BRIEF_SUBMITTED,
      OrderStatus.DELIVERED,
      OrderStatus.REVISION_SUBMITTED,
      OrderStatus.ACCEPTED,
      OrderStatus.CREATOR_PAYMENT_DONE,
      OrderStatus.DISPUTED,
      OrderStatus.REJECTED,
      OrderStatus.REFUNDED,
      OrderStatus.CANCELLED_CREDITED,
    ]) {
      expect(CREATOR_OWES_DELIVERY_STATUSES).not.toContain(status);
    }
  });

  it('neither filter keys on deliveredAt any more', () => {
    expect(inGracePeriodWhere(now)).not.toHaveProperty('deliveredAt');
    expect(isOverdueWhere(now)).not.toHaveProperty('deliveredAt');
  });

  it('starts the grace window at the IST day AFTER the due date', () => {
    const where = inGracePeriodWhere(now);
    expect(where.deliveryDueAt).toEqual({ lt: dayStart });
    expect(where.deliveryGraceDeadlineAt).toEqual({ gte: dayStart });
  });

  it('puts overdue after the whole of the grace deadline date', () => {
    const where = isOverdueWhere(now);
    expect(where.deliveryGraceDeadlineAt).toEqual({ lt: dayStart });
    // No due-date clause: past the grace deadline implies past the due date,
    // and a second bound would only be a chance to disagree with the first.
    expect(where).not.toHaveProperty('deliveryDueAt');
  });

  it('cannot report the same order as both in-grace and overdue', () => {
    expect(inGracePeriodWhere(now).deliveryGraceDeadlineAt).toEqual({
      gte: dayStart,
    });
    expect(isOverdueWhere(now).deliveryGraceDeadlineAt).toEqual({
      lt: dayStart,
    });
  });

  it('restricts every filter to the same status set', () => {
    expect(dueTodayWhere(now).status).toEqual({
      in: CREATOR_OWES_DELIVERY_STATUSES,
    });
    expect(inGracePeriodWhere(now).status).toEqual({
      in: CREATOR_OWES_DELIVERY_STATUSES,
    });
    expect(isOverdueWhere(now).status).toEqual({
      in: CREATOR_OWES_DELIVERY_STATUSES,
    });
  });

  it('identifies awaiting-shipment by the brief state plus the shipment flag', () => {
    expect(awaitingProductShipmentWhere()).toEqual({
      status: OrderStatus.BRIEF_ACCEPTED,
      requiresPhysicalProductShipment: true,
    });
  });

  it('leaves BRIEF_ACCEPTED out of the creator-owes set, since the brand ships', () => {
    // An order can sit in BRIEF_ACCEPTED waiting on the brand's parcel, and
    // acceptBrief leaves the deadlines null in that case, so it can never be
    // reported as late against the creator.
    expect(awaitingProductShipmentWhere().status).toBe(
      OrderStatus.BRIEF_ACCEPTED,
    );
    expect(isOverdueWhere(now).status).toEqual({
      in: CREATOR_OWES_DELIVERY_STATUSES,
    });
  });
});
