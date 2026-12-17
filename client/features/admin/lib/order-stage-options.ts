/**
 * Labels for this control, spelled out here rather than imported from
 * `features/orders/constants`.
 *
 * The server's `admin-order-stage-agreement.spec.ts` imports this file to
 * check the two sides offer the same stages, and it can only do that while
 * the file stands alone — the server's compiler does not know the client's
 * `@/` alias. The same reason `features/orders/lib/delivery-timeline.ts`,
 * the other file that spec reads, imports nothing either.
 *
 * Duplication is bounded: the agreement spec asserts this list covers every
 * value of the OrderStatus enum, so a new status cannot appear without a
 * label being added here.
 */
const STAGE_LABELS: Record<string, string> = {
  PENDING_PAYMENT: "Awaiting Payment",
  BRIEF_SUBMISSION_PENDING: "Brief Required",
  BRIEF_SUBMITTED: "Brief Submitted",
  BRIEF_ACCEPTED: "Brief Accepted",
  PRODUCT_SHIPPED: "Product Shipped",
  PRODUCT_RECEIVED: "Product Received",
  DELIVERED: "Delivered",
  REVISION_REQUESTED: "Revision Requested",
  REVISION_SUBMITTED: "Revision Delivered",
  ACCEPTED: "Completed",
  CREATOR_PAYMENT_DONE: "Paid Out",
  DISPUTED: "Disputed",
  REJECTED: "Rejected",
  REFUNDED: "Refunded",
  CANCELLED_CREDITED: "Cancelled (Credited)",
  PAYMENT_EXPIRED: "Payment Expired",
};

/** The label this control shows for a status, or the raw status if unknown. */
export function stageLabel(status: string): string {
  return STAGE_LABELS[status] ?? status;
}

/**
 * The stages an admin can set from the order page, and why the rest are not
 * on offer.
 *
 * Every status is listed so none of them look missing — support hunting for
 * "Delivered" should find it and be told why it is greyed out, not wonder
 * whether the dropdown is broken. The settable three mirror
 * ADMIN_SETTABLE_ORDER_STAGES on the server, which is the list that actually
 * decides; `admin-order-stage-agreement.spec.ts` holds the two together.
 */
export const ADMIN_SETTABLE_STAGES = [
  "BRIEF_ACCEPTED",
  "PRODUCT_SHIPPED",
  "PRODUCT_RECEIVED",
  "ACCEPTED",
] as const;

/** The shipping stretch: movable among themselves, in either direction. */
export const ADMIN_SHIPPING_STAGES = [
  "BRIEF_ACCEPTED",
  "PRODUCT_SHIPPED",
  "PRODUCT_RECEIVED",
] as const;

/** Where an order has to be for support to accept it, as for the brand. */
export const ADMIN_ACCEPTABLE_FROM = [
  "DELIVERED",
  "REVISION_SUBMITTED",
] as const;

export type AdminSettableStage = (typeof ADMIN_SETTABLE_STAGES)[number];

export interface AdminStageOption {
  status: string;
  label: string;
  settable: boolean;
  /** Why it cannot be set here. Shown under the greyed-out row. */
  blockedReason?: string;
}

/**
 * Stages in journey order, each with the reason it is out of reach.
 *
 * The reasons name the tool that does the job wherever one exists: the admin
 * reading this is trying to get something done, and "not allowed" would send
 * them to the database for a case that has a button three inches away.
 */
export const ADMIN_STAGE_OPTIONS: AdminStageOption[] = [
  {
    status: "PENDING_PAYMENT",
    label: STAGE_LABELS.PENDING_PAYMENT,
    settable: false,
    blockedReason: "Decided by payment, not by support",
  },
  {
    status: "BRIEF_SUBMISSION_PENDING",
    label: STAGE_LABELS.BRIEF_SUBMISSION_PENDING,
    settable: false,
    blockedReason: "The brand writes the brief",
  },
  {
    status: "BRIEF_SUBMITTED",
    label: STAGE_LABELS.BRIEF_SUBMITTED,
    settable: false,
    blockedReason: "The brand submits the brief",
  },
  { status: "BRIEF_ACCEPTED", label: STAGE_LABELS.BRIEF_ACCEPTED, settable: true },
  { status: "PRODUCT_SHIPPED", label: STAGE_LABELS.PRODUCT_SHIPPED, settable: true },
  { status: "PRODUCT_RECEIVED", label: STAGE_LABELS.PRODUCT_RECEIVED, settable: true },
  {
    status: "DELIVERED",
    label: STAGE_LABELS.DELIVERED,
    settable: false,
    blockedReason: "Needs the creator's uploaded content",
  },
  {
    status: "REVISION_REQUESTED",
    label: STAGE_LABELS.REVISION_REQUESTED,
    settable: false,
    blockedReason: "Spends one of the brand's revisions — the brand asks",
  },
  {
    status: "REVISION_SUBMITTED",
    label: STAGE_LABELS.REVISION_SUBMITTED,
    settable: false,
    blockedReason: "Needs the creator's re-uploaded content",
  },
  { status: "ACCEPTED", label: STAGE_LABELS.ACCEPTED, settable: true },
  {
    status: "CREATOR_PAYMENT_DONE",
    label: STAGE_LABELS.CREATOR_PAYMENT_DONE,
    settable: false,
    blockedReason: "Use Mark creator paid",
  },
  {
    status: "DISPUTED",
    label: STAGE_LABELS.DISPUTED,
    settable: false,
    blockedReason: "Opened by the brand or creator, closed from the dispute actions",
  },
  {
    status: "REJECTED",
    label: STAGE_LABELS.REJECTED,
    settable: false,
    blockedReason: "Use Reject",
  },
  {
    status: "REFUNDED",
    label: STAGE_LABELS.REFUNDED,
    settable: false,
    blockedReason: "Use Refund to brand",
  },
  {
    status: "CANCELLED_CREDITED",
    label: STAGE_LABELS.CANCELLED_CREDITED,
    settable: false,
    blockedReason: "Use Cancel order — it credits the brand's wallet",
  },
  {
    status: "PAYMENT_EXPIRED",
    label: STAGE_LABELS.PAYMENT_EXPIRED,
    settable: false,
    blockedReason: "Set by the checkout sweep",
  },
];

/**
 * Whether this order can have its stage changed at all, and why not.
 *
 * Mirrors the server's own refusals so the control can explain itself before
 * a request rather than after one — the server still decides.
 */
export function stageChangeBlockedReason(order: {
  status: string;
  requiresPhysicalProductShipment?: boolean | null;
}): string | null {
  const movableFrom: readonly string[] = [
    ...ADMIN_SHIPPING_STAGES,
    ...ADMIN_ACCEPTABLE_FROM,
  ];
  if (movableFrom.includes(order.status)) {
    // An order with no shipment still has somewhere to go — Accepted — so the
    // control is only useless here when the shipping stages are the only ones
    // on offer and the order has none.
    if (
      !order.requiresPhysicalProductShipment &&
      !(ADMIN_ACCEPTABLE_FROM as readonly string[]).includes(order.status)
    ) {
      return "This order has no shipping stages — nothing is sent to the creator.";
    }
    return null;
  }
  switch (order.status) {
    case "PENDING_PAYMENT":
    case "PAYMENT_EXPIRED":
      return "This order has not been paid for yet.";
    case "BRIEF_SUBMISSION_PENDING":
    case "BRIEF_SUBMITTED":
      return "The brief has not been accepted yet — use the brief actions above.";
    case "REVISION_REQUESTED":
      return "The creator is working on a revision — wait for them to deliver it.";
    case "ACCEPTED":
    case "CREATOR_PAYMENT_DONE":
      return "This order is already complete.";
    case "DISPUTED":
      return "Resolve the dispute first.";
    default:
      return "This order is closed.";
  }
}

/**
 * Whether this particular move is on offer, and why not.
 *
 * The two groups of stages do not reach each other: an order with content
 * delivered can be accepted but never pushed back into the shipping stretch,
 * where delivery rows would be left pointing at an order whose own status says
 * no content exists yet. Mirrors `stageTransitionBlockedReason` on the server.
 */
export function stageTransitionBlockedReason(params: {
  from: string;
  to: string;
  requiresPhysicalProductShipment?: boolean | null;
}): string | null {
  if (params.to === "ACCEPTED") {
    return (ADMIN_ACCEPTABLE_FROM as readonly string[]).includes(params.from)
      ? null
      : "Only an order with content delivered can be accepted";
  }
  if (!params.requiresPhysicalProductShipment) {
    return "This order has no shipping stages";
  }
  return (ADMIN_SHIPPING_STAGES as readonly string[]).includes(params.from)
    ? null
    : "The creator has already delivered content on this order";
}

/**
 * What a move from `from` to `to` undoes, in the admin's words.
 *
 * The confirm dialog says this out loud before the click, because the stamps
 * a stage change clears are facts the rest of the product reads as live: a
 * delivery deadline the creator is held to, courier details the brand's page
 * prints.
 */
export function stageChangeConsequences(from: string, to: string): string[] {
  const out: string[] = [];
  if (to === "BRIEF_ACCEPTED") {
    out.push("Clears the courier, tracking ID and dispatch date");
    if (from === "PRODUCT_RECEIVED") {
      out.push("Clears the product receipt and the creator's delivery deadline");
    }
  }
  if (to === "PRODUCT_SHIPPED" && from === "PRODUCT_RECEIVED") {
    out.push("Clears the product receipt and the creator's delivery deadline");
  }
  if (to === "PRODUCT_SHIPPED" && from !== "PRODUCT_RECEIVED") {
    out.push("Records the courier details on the order");
  }
  if (to === "PRODUCT_RECEIVED") {
    out.push("Starts the creator's delivery clock from today");
  }
  if (to === "ACCEPTED") {
    // Said out loud because an acceptance is the one move here that spends
    // money and cannot be walked back by moving the stage again.
    out.push("Closes the order — the brand's review window ends here");
    out.push("Credits the brand's completion reward, if the reward is on");
    out.push("Makes the creator payable, ready for Mark creator paid");
    out.push("Publishes the approved content to the creator's portfolio");
  }
  return out;
}

/** A move backwards along the journey never notifies — see the server. */
export function isStageRollback(from: string, to: string): boolean {
  const order = ADMIN_STAGE_OPTIONS.map((o) => o.status);
  return order.indexOf(to) < order.indexOf(from);
}
