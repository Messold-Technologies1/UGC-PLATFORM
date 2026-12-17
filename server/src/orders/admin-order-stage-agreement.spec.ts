import { OrderStatus } from '@prisma/client';
import {
  ADMIN_SETTABLE_ORDER_STAGES,
  ADMIN_STAGE_CHANGE_ALLOWED_FROM,
  stageChangeBlockedReason,
  stageTransitionBlockedReason,
  type AdminSettableOrderStage,
} from './admin-order-stage.util';
import {
  ADMIN_SETTABLE_STAGES as CLIENT_ADMIN_SETTABLE_STAGES,
  ADMIN_STAGE_OPTIONS,
  stageChangeBlockedReason as clientStageChangeBlockedReason,
  stageTransitionBlockedReason as clientStageTransitionBlockedReason,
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
    // Not the same question as which stages can be SET: an order with content
    // delivered can be accepted but is not itself a stage support can set.
    for (const status of Object.values(OrderStatus)) {
      const serverAllows = stageChangeBlockedReason(status) === null;
      const clientAllows =
        clientStageChangeBlockedReason({
          status,
          // Asked with a shipping order, so this is the status question alone;
          // the shipment question is the transition matrix below.
          requiresPhysicalProductShipment: true,
        }) === null;
      expect([status, clientAllows]).toEqual([status, serverAllows]);
    }
  });

  it('agrees on every from → to pair, for shipping and non-shipping orders', () => {
    // The matrix is the real contract. Offering a move the server refuses is a
    // dead option that fails on click; hiding one it allows is a fix support
    // cannot reach — and with two groups of stages that do not reach each
    // other, there are now plenty of both to get wrong.
    for (const from of ADMIN_STAGE_CHANGE_ALLOWED_FROM) {
      for (const to of ADMIN_SETTABLE_ORDER_STAGES) {
        for (const ships of [true, false]) {
          const server = stageTransitionBlockedReason({
            from,
            to: to as AdminSettableOrderStage,
            requiresPhysicalProductShipment: ships,
          });
          const client = clientStageTransitionBlockedReason({
            from,
            to,
            requiresPhysicalProductShipment: ships,
          });
          expect([from, to, ships, client === null]).toEqual([
            from,
            to,
            ships,
            server === null,
          ]);
        }
      }
    }
  });

  it('lets support accept only an order whose content is in', () => {
    // The precondition the brand's own Accept has. Anywhere else, accepting
    // would close an order against content that does not exist.
    const acceptableFrom = ADMIN_STAGE_CHANGE_ALLOWED_FROM.filter(
      (from) =>
        stageTransitionBlockedReason({
          from,
          to: OrderStatus.ACCEPTED,
          requiresPhysicalProductShipment: true,
        }) === null,
    );
    expect(acceptableFrom.sort()).toEqual(
      [OrderStatus.DELIVERED, OrderStatus.REVISION_SUBMITTED].sort(),
    );
  });
});
