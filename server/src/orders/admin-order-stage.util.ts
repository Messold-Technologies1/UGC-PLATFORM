import { OrderStatus } from '@prisma/client';

/**
 * The stages an admin can set directly from the order page.
 *
 * Two groups, with different preconditions and nothing in common but the
 * dropdown they share:
 *
 * - The shipping stretch (BRIEF_ACCEPTED, PRODUCT_SHIPPED, PRODUCT_RECEIVED),
 *   movable in both directions on an order that carries a physical product.
 *   These are the stages a real parcel gets wrong.
 * - ACCEPTED, forwards only, on an order whose content is in: the brand's own
 *   accept button, for a brand that asked support off-platform or stopped
 *   answering while the auto-accept clock still had days left on it.
 *
 * Every other status stays out, because the status is not the thing that makes
 * it true:
 *
 * - DELIVERED / REVISION_SUBMITTED are what delivered FILES mean. Forcing the
 *   status would show the brand a delivery page with nothing on it.
 * - REVISION_REQUESTED spends one of the brand's revisions and is the brand's
 *   own call, through `resolveBrandActor`, which an admin user id does not
 *   resolve to.
 * - REJECTED, REFUNDED, CANCELLED_CREDITED and CREATOR_PAYMENT_DONE move money
 *   and already have their own admin actions, each with its own guards and
 *   reason prompt. One way in, not two.
 * - DISPUTED needs a dispute record, and PENDING_PAYMENT / BRIEF_* /
 *   PAYMENT_EXPIRED are decided by payment, not by support.
 *
 * The client lists every stage so none of them look missing, and greys out the
 * ones that are not here with the reason. `admin-order-stage-agreement.spec.ts`
 * holds the two lists together.
 */
export const ADMIN_SETTABLE_ORDER_STAGES = [
  OrderStatus.BRIEF_ACCEPTED,
  OrderStatus.PRODUCT_SHIPPED,
  OrderStatus.PRODUCT_RECEIVED,
  OrderStatus.ACCEPTED,
] as const;

export type AdminSettableOrderStage =
  (typeof ADMIN_SETTABLE_ORDER_STAGES)[number];

/** The shipping stretch: movable among themselves, in either direction. */
export const ADMIN_SHIPPING_STAGES: readonly OrderStatus[] = [
  OrderStatus.BRIEF_ACCEPTED,
  OrderStatus.PRODUCT_SHIPPED,
  OrderStatus.PRODUCT_RECEIVED,
];

/**
 * Where an order has to be for support to accept it: exactly where the brand's
 * own Accept button has to find it.
 *
 * An acceptance closes the order, awards the brand's completion credit and
 * makes the creator payable, all against content that must exist — so support
 * accepting is the same transition the brand performs, under the same
 * preconditions, and not a status written by hand.
 */
export const ADMIN_ACCEPTABLE_FROM: readonly OrderStatus[] = [
  OrderStatus.DELIVERED,
  OrderStatus.REVISION_SUBMITTED,
];

/** Every status an order can be moved out of, for any target. */
export const ADMIN_STAGE_CHANGE_ALLOWED_FROM: readonly OrderStatus[] = [
  ...ADMIN_SHIPPING_STAGES,
  ...ADMIN_ACCEPTABLE_FROM,
];

export function isAdminSettableOrderStage(
  value: string,
): value is AdminSettableOrderStage {
  return (ADMIN_SETTABLE_ORDER_STAGES as readonly string[]).includes(value);
}

/**
 * Why an order at `status` cannot have its stage changed at all, or null when
 * it can.
 *
 * Phrased for the admin reading it, and specific: a message that only said
 * "not allowed" would send support to the database for cases that have a
 * perfectly good button three inches away.
 */
export function stageChangeBlockedReason(status: OrderStatus): string | null {
  if ((ADMIN_STAGE_CHANGE_ALLOWED_FROM as string[]).includes(status)) {
    return null;
  }
  switch (status) {
    case OrderStatus.PENDING_PAYMENT:
    case OrderStatus.PAYMENT_EXPIRED:
      return 'This order has not been paid for yet';
    case OrderStatus.BRIEF_SUBMISSION_PENDING:
    case OrderStatus.BRIEF_SUBMITTED:
      return 'The brief has not been accepted yet — use the brief actions above';
    case OrderStatus.REVISION_REQUESTED:
      return 'The creator is working on a revision — wait for them to deliver it';
    case OrderStatus.ACCEPTED:
    case OrderStatus.CREATOR_PAYMENT_DONE:
      return 'This order is already complete';
    case OrderStatus.DISPUTED:
      return 'Resolve the dispute first';
    default:
      return 'This order is closed';
  }
}

/**
 * Why this particular move is not allowed, or null when it is.
 *
 * Separate from {@link stageChangeBlockedReason} because the two groups of
 * stages do not reach each other: an order with content delivered can be
 * accepted but never pushed back into the shipping stretch, where delivery
 * rows would be left pointing at an order whose own status says no content
 * exists yet.
 */
export function stageTransitionBlockedReason(params: {
  from: OrderStatus;
  to: AdminSettableOrderStage;
  requiresPhysicalProductShipment: boolean;
}): string | null {
  const { from, to } = params;

  if (to === OrderStatus.ACCEPTED) {
    if (!(ADMIN_ACCEPTABLE_FROM as string[]).includes(from)) {
      return 'Only an order with content delivered can be accepted';
    }
    return null;
  }

  // A shipping stage from here on.
  if (!params.requiresPhysicalProductShipment) {
    return 'This order has no shipping stages — nothing is sent to the creator';
  }
  if (!(ADMIN_SHIPPING_STAGES as string[]).includes(from)) {
    return 'The creator has already delivered content on this order';
  }
  return null;
}
