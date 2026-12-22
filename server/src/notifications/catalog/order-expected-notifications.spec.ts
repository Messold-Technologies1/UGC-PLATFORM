import { OrderAcceptedBy, OrderStatus } from '@prisma/client';
import { NOTIFICATION_EVENTS_BY_KEY } from './event-catalog';
import { OrderNotificationStage, stageForEvent } from './order-event-stages';
import {
  STAGE_MOVE_STATUSES,
  expectedOrderNotifications,
  type OrderExpectationFacts,
} from './order-expected-notifications';

const BLANK: OrderExpectationFacts = {
  paidAt: null,
  placedByAgencyId: null,
  briefSubmittedAt: null,
  briefAcceptedAt: null,
  dispatchedAt: null,
  productReceivedAt: null,
  deliveredAt: null,
  acceptedAt: null,
  acceptedBy: null,
};

const AT = new Date('2026-12-01T10:00:00.000Z');

function keys(order: Partial<OrderExpectationFacts>): string[] {
  return expectedOrderNotifications({ ...BLANK, ...order }).map(
    (e) => e.eventKey,
  );
}

describe('expectedOrderNotifications', () => {
  it('expects nothing from an order that has only been paid for', () => {
    expect(keys({ paidAt: AT })).toEqual([]);
  });

  it("clocks the brand's order confirmation from the BRIEF, not the payment", () => {
    // order-placed-for-brand is emitted beside the brief-submitted event, not
    // at checkout. Taking the name at face value and clocking it from paidAt
    // would make every paid order without a brief yet look broken.
    expect(keys({ paidAt: AT })).not.toContain('order-placed-for-brand');

    const submitted = new Date('2026-12-02T10:00:00.000Z');
    const expected = expectedOrderNotifications({
      ...BLANK,
      paidAt: AT,
      briefSubmittedAt: submitted,
    });
    const placed = expected.find(
      (e) => e.eventKey === 'order-placed-for-brand',
    );
    expect(placed?.momentAt).toEqual(submitted);
  });

  it('expects the agency notice only on an agency-placed order', () => {
    expect(keys({ paidAt: AT })).not.toContain(
      'order-placed-by-agency-for-brand',
    );
    expect(keys({ paidAt: AT, placedByAgencyId: 'agency-1' })).toContain(
      'order-placed-by-agency-for-brand',
    );
  });

  it('expects both sides of the product receipt', () => {
    expect(keys({ productReceivedAt: AT })).toEqual([
      'order-product-received-for-brand',
      'order-product-received-for-creator',
    ]);
  });

  it('expects one buyer notice at acceptance, never both', () => {
    const auto = keys({ acceptedAt: AT, acceptedBy: OrderAcceptedBy.AUTO });
    expect(auto).toContain('order-auto-accepted-for-brand');
    expect(auto).not.toContain('order-completed-for-brand');

    const byBrand = keys({ acceptedAt: AT, acceptedBy: OrderAcceptedBy.BRAND });
    expect(byBrand).toContain('order-completed-for-brand');
    expect(byBrand).not.toContain('order-auto-accepted-for-brand');
  });

  it('expects no buyer notice while acceptedBy is still unset', () => {
    // ACCEPTED is written with acceptedBy in the same update, so a null here
    // is a half-written order, not a reason to guess which notice was owed.
    expect(keys({ acceptedAt: AT })).toEqual([
      'order-content-accepted-for-creator',
    ]);
  });

  it('stops expecting shipping once a rollback has cleared the dispatch', () => {
    // The admin rollback to BRIEF_ACCEPTED nulls these columns, so the
    // expectation disappears with them and no gap is reported for a stage the
    // order is no longer in.
    expect(keys({ dispatchedAt: AT })).toContain(
      'order-product-shipped-for-creator',
    );
    expect(keys({ dispatchedAt: null })).not.toContain(
      'order-product-shipped-for-creator',
    );
  });

  it('only names events that exist in the catalog', () => {
    // A typo would otherwise surface as "event switched off" — a wrong answer
    // that looks like a real one.
    const everything = expectedOrderNotifications({
      paidAt: AT,
      placedByAgencyId: 'agency-1',
      briefSubmittedAt: AT,
      briefAcceptedAt: AT,
      dispatchedAt: AT,
      productReceivedAt: AT,
      deliveredAt: AT,
      acceptedAt: AT,
      acceptedBy: OrderAcceptedBy.AUTO,
    });
    expect(everything.length).toBeGreaterThan(0);
    for (const { eventKey } of everything) {
      expect(NOTIFICATION_EVENTS_BY_KEY[eventKey]).toBeDefined();
      expect(stageForEvent(eventKey)).not.toBe(OrderNotificationStage.OTHER);
    }
  });

  it('only claims a hand-set stage for stages support can actually set', () => {
    const everything = expectedOrderNotifications({
      ...BLANK,
      dispatchedAt: AT,
      productReceivedAt: AT,
      deliveredAt: AT,
    });
    for (const { silencedByStageMoveTo } of everything) {
      if (silencedByStageMoveTo !== undefined) {
        expect(STAGE_MOVE_STATUSES).toContain(silencedByStageMoveTo);
      }
    }
    // The delivery is written by the watermark pipeline; no admin control
    // sets it, so nothing may blame a stage move for its silence.
    const delivered = everything.find(
      (e) => e.eventKey === 'order-content-delivered-for-brand',
    );
    expect(delivered?.silencedByStageMoveTo).toBeUndefined();
  });

  it('names only real order statuses as hand-set stages', () => {
    for (const status of STAGE_MOVE_STATUSES) {
      expect(Object.values(OrderStatus)).toContain(status);
    }
  });
});
