import { OrderStatus } from '@prisma/client';
import {
  ADMIN_SETTABLE_ORDER_STAGES,
  stageChangeBlockedReason,
} from './admin-order-stage.util';
import {
  ADMIN_SETTABLE_STAGES as CLIENT_ADMIN_SETTABLE_STAGES,
  ADMIN_STAGE_OPTIONS,
} from '../../../client/features/admin/lib/order-stage-options';

/**
 * The admin stage dropdown offers a list; the server decides what it will
 * actually do. They have to be the same list.
 *
 * A stage the client offers and the server refuses is a dead option that
 * fails on click; a stage the server allows and the client hides is a fix
 * support cannot reach. Both are the kind of drift nobody notices until an
 * order is stuck, so it is asserted here rather than reviewed by eye.
 */
describe('admin stage control: client options agree with the server', () => {
  it('offers exactly the stages the server will set', () => {
    expect([...CLIENT_ADMIN_SETTABLE_STAGES].sort()).toEqual(
      [...ADMIN_SETTABLE_ORDER_STAGES].sort(),
    );
  });

  it('marks exactly those stages settable in the dropdown', () => {
    const settable = ADMIN_STAGE_OPTIONS.filter((o) => o.settable).map(
      (o) => o.status,
    );
    expect(settable.sort()).toEqual([...ADMIN_SETTABLE_ORDER_STAGES].sort());
  });

  it('lists every order status, so none of them look missing', () => {
    // The point of listing the unreachable ones is that support can find them
    // and read why. A status absent altogether reads as a broken dropdown.
    expect(ADMIN_STAGE_OPTIONS.map((o) => o.status).sort()).toEqual(
      Object.values(OrderStatus).sort(),
    );
  });

  it('gives every stage it will not set a reason', () => {
    for (const option of ADMIN_STAGE_OPTIONS) {
      if (option.settable) continue;
      expect(option.blockedReason?.length).toBeGreaterThan(0);
    }
  });

  it('agrees on which statuses an order can be moved FROM', () => {
    for (const status of Object.values(OrderStatus)) {
      const serverAllows = stageChangeBlockedReason(status) === null;
      const clientAllows = (
        CLIENT_ADMIN_SETTABLE_STAGES as readonly string[]
      ).includes(status);
      expect(clientAllows).toBe(serverAllows);
    }
  });
});
