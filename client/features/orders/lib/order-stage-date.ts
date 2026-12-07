import type { OrderListSummary } from "../api/types";

export type OrderStageDate = {
  /** Short caption naming what the date is. */
  label: string;
  /** ISO timestamp, or null when the stage has no recorded date. */
  value: string | null;
};

/**
 * The one date that belongs to the stage an order is sitting on.
 *
 * The list used to print every milestone on every row — brief submitted,
 * brief accepted and delivered, three labels deep, most of them blank. That
 * made each row three lines tall to carry one fact an admin was actually
 * reading: when did this order reach where it is now? So each status names
 * the single timestamp that dates it, and the row prints that.
 *
 * A couple of stages fall back to an earlier timestamp rather than show
 * nothing: a brief-required order is dated by its payment (the event that put
 * it in that stage), and a paid-out order by its acceptance if the payout
 * timestamp is missing on an older row.
 */
export function getOrderStageDate(order: OrderListSummary): OrderStageDate {
  switch (order.status) {
    case "PENDING_PAYMENT":
      return { label: "Created", value: order.createdAt };
    case "BRIEF_SUBMISSION_PENDING":
      return { label: "Paid", value: order.paidAt ?? order.createdAt };
    case "BRIEF_SUBMITTED":
      return {
        label: "Brief submitted",
        value: order.briefSubmittedAt ?? null,
      };
    case "BRIEF_ACCEPTED":
      return { label: "Brief accepted", value: order.briefAcceptedAt ?? null };
    case "PRODUCT_SHIPPED":
      return { label: "Shipped", value: order.dispatchedAt ?? null };
    case "PRODUCT_RECEIVED":
      return {
        label: "Product received",
        value: order.productReceivedAt ?? null,
      };
    case "DELIVERED":
      return { label: "Delivered", value: order.deliveredAt ?? null };
    case "REVISION_REQUESTED":
      return {
        label: "Revision requested",
        value: order.currentRevision?.requestedAt ?? null,
      };
    case "REVISION_SUBMITTED":
      return { label: "Revision delivered", value: order.deliveredAt ?? null };
    case "ACCEPTED":
      return { label: "Completed", value: order.acceptedAt ?? null };
    case "CREATOR_PAYMENT_DONE":
      return {
        label: "Paid out",
        value: order.creatorPaidAt ?? order.acceptedAt ?? null,
      };
    case "DISPUTED":
      return { label: "Disputed", value: order.disputeOpenedAt ?? null };
    case "REJECTED":
      return { label: "Rejected", value: order.cancelledAt ?? null };
    case "CANCELLED_CREDITED":
      return { label: "Cancelled", value: order.cancelledAt ?? null };
    case "PAYMENT_EXPIRED":
      // No timestamp of its own: the sweep only flips the status, so the row
      // is dated by when that happened.
      return { label: "Expired", value: order.updatedAt };
    case "REFUNDED":
      return {
        label: "Refunded",
        value: order.refundedAt ?? order.cancelledAt ?? null,
      };
    default:
      return { label: "Updated", value: order.updatedAt };
  }
}
