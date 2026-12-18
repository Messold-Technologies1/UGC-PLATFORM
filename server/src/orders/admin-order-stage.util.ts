import { OrderStatus } from '@prisma/client';

/**
 * The stages an admin can set directly from the order page.
 *
 * Deliberately the shipping stretch of an accepted order and nothing else.
 * Every other status is either somebody's action with consequences the status
 * alone does not carry, or a state that cannot be true without rows that do
 * not exist:
 *
 * - DELIVERED / REVISION_SUBMITTED are what delivered FILES mean. Forcing the
 *   status would show the brand a delivery page with nothing on it and arm the
 *   auto-accept sweep against content nobody uploaded.
 * - ACCEPTED credits the brand and arms the payout; REVISION_REQUESTED spends
 *   one of the brand's revisions. Both are the brand's own call and both run
 *   through `resolveBrandActor`, which an admin user id does not resolve to.
 * - REJECTED, REFUNDED, CANCELLED_CREDITED and CREATOR_PAYMENT_DONE move money
 *   (store credit, a Razorpay refund, a payout) and already have their own
 *   admin actions, each with its own guards and reason prompt. One way in, not
 *   two.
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
] as const;

export type AdminSettableOrderStage =
  (typeof ADMIN_SETTABLE_ORDER_STAGES)[number];

/**
 * The stages an order can be moved FROM — the same three.
 *
 * An order that has reached DELIVERED has delivery rows pointing at it, so
 * moving it back into the shipping stretch would leave files attached to an
 * order whose own status says no content exists yet. Support unpicks that
 * case with the brand, not with a dropdown.
 */
export const ADMIN_STAGE_CHANGE_ALLOWED_FROM: readonly OrderStatus[] =
  ADMIN_SETTABLE_ORDER_STAGES;

export function isAdminSettableOrderStage(
  value: string,
): value is AdminSettableOrderStage {
  return (ADMIN_SETTABLE_ORDER_STAGES as readonly string[]).includes(value);
}

/**
 * Why an order at `status` cannot have its stage set here, or null when it can.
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
    case OrderStatus.DELIVERED:
    case OrderStatus.REVISION_REQUESTED:
    case OrderStatus.REVISION_SUBMITTED:
      return 'The creator has already delivered content on this order';
    case OrderStatus.ACCEPTED:
    case OrderStatus.CREATOR_PAYMENT_DONE:
      return 'This order is already complete';
    case OrderStatus.DISPUTED:
      return 'Resolve the dispute first';
    default:
      return 'This order is closed';
  }
}
