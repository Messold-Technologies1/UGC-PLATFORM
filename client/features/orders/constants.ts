export const STATUS_COLORS: Record<string, string> = {
  PENDING_PAYMENT: "bg-gray-500/10 text-gray-500 border-gray-500/20",
  BRIEF_SUBMISSION_PENDING:
    "bg-amber-500/10 text-amber-500 border-amber-500/20",
  BRIEF_SUBMITTED: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  BRIEF_ACCEPTED: "bg-cyan-500/10 text-cyan-600 border-cyan-500/20",
  PRODUCT_SHIPPED: "bg-sky-500/10 text-sky-600 border-sky-500/20",
  PRODUCT_RECEIVED: "bg-teal-500/10 text-teal-600 border-teal-500/20",
  DELIVERED: "bg-purple-500/10 text-purple-500 border-purple-500/20",
  REVISION_REQUESTED: "bg-orange-500/10 text-orange-500 border-orange-500/20",
  REVISION_SUBMITTED: "bg-indigo-500/10 text-indigo-500 border-indigo-500/20",
  ACCEPTED: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
  CREATOR_PAYMENT_DONE:
    "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
  DISPUTED: "bg-red-500/10 text-red-500 border-red-500/20",
  REJECTED: "bg-red-500/10 text-red-500 border-red-500/20",
  REFUNDED: "bg-slate-500/10 text-slate-500 border-slate-500/20",
  CANCELLED_CREDITED: "bg-slate-500/10 text-slate-500 border-slate-500/20",
  PAYMENT_EXPIRED: "bg-slate-500/10 text-slate-500 border-slate-500/20",
};

export const STATUS_LABELS: Record<string, string> = {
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

export const STATUS_TAB_GROUPS: Record<string, string[]> = {
  all: [],
  brief: ["BRIEF_SUBMISSION_PENDING"],
  payment: ["PENDING_PAYMENT"],
  // Split out of "progress", where it was the one stage waiting on the
  // creator rather than on the work. A brand looking at In Progress could
  // not tell a brief nobody has accepted yet from a product already in
  // transit, which are two very different things to chase.
  submitted: ["BRIEF_SUBMITTED"],
  progress: ["BRIEF_ACCEPTED", "PRODUCT_SHIPPED", "PRODUCT_RECEIVED"],
  review: ["DELIVERED", "REVISION_REQUESTED", "REVISION_SUBMITTED"],
  dispute: ["DISPUTED"],
  completed: ["ACCEPTED", "CREATOR_PAYMENT_DONE"],
  cancelled: ["REJECTED", "REFUNDED", "CANCELLED_CREDITED", "PAYMENT_EXPIRED"],
};

export const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "brief", label: "Brief Required" },
  { key: "payment", label: "Awaiting Payment" },
  { key: "submitted", label: "Brief Submitted" },
  { key: "progress", label: "In Progress" },
  { key: "review", label: "In Review" },
  { key: "dispute", label: "Dispute" },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
] as const;

/**
 * Admin order list: one entry per lifecycle stage, grouped into the sections
 * the sidebar renders.
 *
 * This replaced a row of grouped tabs that collapsed four distinct stages into
 * a single "In Progress" bucket, so an admin could not tell a brief waiting on
 * a creator from a product still in transit without opening orders one by one.
 * Every status in the OrderStatus enum appears here exactly once.
 *
 * Two entries are not lifecycle statuses: "all" (no filter at all) and "grace"
 * (a date window the API answers through its own `inGracePeriod` flag, so it
 * carries no statuses and its badge is overridden from `gracePeriodCount`).
 */
export type OrderStageItemDef = {
  key: string;
  label: string;
  /** Statuses this entry filters by. Empty for "all" and "grace". */
  statuses: string[];
};

export type OrderStageSectionDef = {
  title: string;
  items: OrderStageItemDef[];
};

/** Labels stay sourced from STATUS_LABELS so a rename reaches every surface. */
function stageItem(status: string): OrderStageItemDef {
  return {
    key: status,
    label: STATUS_LABELS[status] ?? status.replaceAll("_", " "),
    statuses: [status],
  };
}

export const ADMIN_ORDER_STAGE_SECTIONS: readonly OrderStageSectionDef[] = [
  {
    title: "Overview",
    items: [
      { key: "all", label: "All Orders", statuses: [] },
      // The last day a creator can deliver on time. A date window like Grace
      // and Overdue, not a status group, so it carries no statuses and its
      // badge comes from its own API field.
      //
      // The three are disjoint by construction, split at IST day boundaries:
      // due today, then past the due date but not past grace, then past
      // grace. An order moves Due Today -> Grace Period -> Overdue at
      // midnight, never part-way through the date the page is showing it.
      { key: "dueToday", label: "Due Today", statuses: [] },
      { key: "grace", label: "Grace Period", statuses: [] },
      // Past the grace deadline with the delivery still owed. A date
      // window like Grace, not a status group, so it carries no statuses
      // and its badge comes from its own API field.
      { key: "overdue", label: "Overdue", statuses: [] },
    ],
  },
  {
    title: "Payment & Brief",
    items: [
      stageItem("PENDING_PAYMENT"),
      stageItem("BRIEF_SUBMISSION_PENDING"),
      stageItem("BRIEF_SUBMITTED"),
      stageItem("BRIEF_ACCEPTED"),
    ],
  },
  {
    // Not "Production": neither stage is the creator producing anything. Both
    // track the brand's physical product travelling to the creator, which only
    // happens on orders that require a shipment.
    title: "Product Shipping",
    items: [
      // Brief accepted on an order that needs a product, before the brand
      // marks it sent. Derived from BRIEF_ACCEPTED plus the shipment flag
      // rather than a status of its own, so it carries no statuses here.
      { key: "awaitingShipping", label: "Awaiting Shipping", statuses: [] },
      stageItem("PRODUCT_SHIPPED"),
      stageItem("PRODUCT_RECEIVED"),
    ],
  },
  {
    title: "Review",
    items: [
      stageItem("DELIVERED"),
      stageItem("REVISION_REQUESTED"),
      stageItem("REVISION_SUBMITTED"),
    ],
  },
  {
    title: "Closed",
    items: [stageItem("ACCEPTED"), stageItem("CREATOR_PAYMENT_DONE")],
  },
  {
    title: "Exceptions",
    items: [
      stageItem("DISPUTED"),
      stageItem("REJECTED"),
      stageItem("REFUNDED"),
      stageItem("CANCELLED_CREDITED"),
      stageItem("PAYMENT_EXPIRED"),
    ],
  },
];

/** Flat key -> statuses map, for resolving the active sidebar entry. */
export const ADMIN_ORDER_STAGE_GROUPS: Record<string, string[]> =
  Object.fromEntries(
    ADMIN_ORDER_STAGE_SECTIONS.flatMap((section) =>
      section.items.map((item) => [item.key, item.statuses] as const),
    ),
  );

/** Every entry, flattened — the shape tabCountsFromStatusCounts takes. */
export const ADMIN_ORDER_STAGE_TABS: readonly OrderStatusTabDef[] =
  ADMIN_ORDER_STAGE_SECTIONS.flatMap((section) => section.items);

export type OrderStatusTabDef = {
  key: string;
  label: string;
};

/** Badge counts from a full-dataset per-status aggregate, never the page. */
export function tabCountsFromStatusCounts(
  statusCounts: Record<string, number> | undefined,
  tabs: readonly OrderStatusTabDef[],
  groups: Record<string, string[]>,
): Record<string, number> {
  const sc = statusCounts ?? {};
  const asNumber = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;

  const counts: Record<string, number> = {
    all: Object.values(sc).reduce((sum, n) => sum + asNumber(n), 0),
  };
  for (const tab of tabs) {
    if (tab.key === "all") continue;
    const statuses = groups[tab.key] ?? [];
    counts[tab.key] = statuses.reduce((sum, s) => sum + asNumber(sc[s]), 0);
  }
  return counts;
}

export const STATUS_PILL_STYLE: Record<
  string,
  { dot: string; bg: string; text: string }
> = {
  PENDING_PAYMENT: {
    dot: "bg-[#ef3e51]",
    bg: "bg-[#ef3e51]/10",
    text: "text-[#ef3e51]",
  },
  BRIEF_SUBMISSION_PENDING: {
    dot: "bg-[#c4811a]",
    bg: "bg-[#c4811a]/10",
    text: "text-[#c4811a]",
  },
  BRIEF_SUBMITTED: {
    dot: "bg-[#0aa2d4]",
    bg: "bg-[#0aa2d4]/10",
    text: "text-[#0479a8]",
  },
  BRIEF_ACCEPTED: {
    dot: "bg-[#0aa2d4]",
    bg: "bg-[#0aa2d4]/10",
    text: "text-[#0479a8]",
  },
  PRODUCT_SHIPPED: {
    dot: "bg-[#0aa2d4]",
    bg: "bg-[#0aa2d4]/10",
    text: "text-[#0479a8]",
  },
  PRODUCT_RECEIVED: {
    dot: "bg-[#0aa2d4]",
    bg: "bg-[#0aa2d4]/10",
    text: "text-[#0479a8]",
  },
  DELIVERED: {
    dot: "bg-[#8b5cf6]",
    bg: "bg-[#8b5cf6]/10",
    text: "text-[#6d3bd6]",
  },
  REVISION_REQUESTED: {
    dot: "bg-[#8b5cf6]",
    bg: "bg-[#8b5cf6]/10",
    text: "text-[#6d3bd6]",
  },
  REVISION_SUBMITTED: {
    dot: "bg-[#8b5cf6]",
    bg: "bg-[#8b5cf6]/10",
    text: "text-[#6d3bd6]",
  },
  ACCEPTED: {
    dot: "bg-[#1a9a5b]",
    bg: "bg-[#1a9a5b]/10",
    text: "text-[#1a9a5b]",
  },
  CREATOR_PAYMENT_DONE: {
    dot: "bg-[#1a9a5b]",
    bg: "bg-[#1a9a5b]/10",
    text: "text-[#1a9a5b]",
  },
  DISPUTED: {
    dot: "bg-[#ef3e51]",
    bg: "bg-[#ef3e51]/10",
    text: "text-[#ef3e51]",
  },
  REJECTED: {
    dot: "bg-[#ef3e51]",
    bg: "bg-[#ef3e51]/10",
    text: "text-[#ef3e51]",
  },
  REFUNDED: {
    dot: "bg-slate-400",
    bg: "bg-slate-400/10",
    text: "text-slate-500",
  },
  CANCELLED_CREDITED: {
    dot: "bg-slate-400",
    bg: "bg-slate-400/10",
    text: "text-slate-500",
  },
  PAYMENT_EXPIRED: {
    dot: "bg-slate-400",
    bg: "bg-slate-400/10",
    text: "text-slate-500",
  },
};

export const SPINE_COLOR: Record<string, string> = {
  brief: "#c4811a",
  payment: "#ef3e51",
  // Its own blue rather than the progress cyan, so the card is readable as a
  // distinct stage at a glance; matches the BRIEF_SUBMITTED status pill.
  submitted: "#3b82f6",
  progress: "#0aa2d4",
  review: "#8b5cf6",
  dispute: "#ef3e51",
  completed: "#1a9a5b",
  cancelled: "#ef3e51",
};

export function getStatusGroup(status: string): string {
  for (const [group, statuses] of Object.entries(STATUS_TAB_GROUPS)) {
    if (group === "all") continue;
    if (statuses.includes(status)) return group;
  }
  return "completed";
}

export const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #ff5da2, #ef3e51)",
  "linear-gradient(135deg, #8b5cf6, #62d6ff)",
  "linear-gradient(135deg, #0aa2d4, #1a9a5b)",
  "linear-gradient(135deg, #ef3e51, #c4811a)",
  "linear-gradient(135deg, #6d3bd6, #ff5da2)",
  "linear-gradient(135deg, #1a9a5b, #62d6ff)",
] as const;

/**
 * Order stages an admin can still force-cancel from — every stage where the
 * order is open and the money is still on the platform. Mirrors
 * ADMIN_FORCE_CANCELLABLE_STATUSES on the server, which is the real gate; this
 * copy exists only so the button can be disabled instead of offering an action
 * that would come back a 400.
 *
 * The five left out: REJECTED / REFUNDED / CANCELLED_CREDITED /
 * PAYMENT_EXPIRED are already closed, and CREATOR_PAYMENT_DONE has paid the
 * creator, so there is nothing left to credit back.
 */
export const ADMIN_FORCE_CANCELLABLE_STATUSES: ReadonlySet<string> = new Set([
  "PENDING_PAYMENT",
  "BRIEF_SUBMISSION_PENDING",
  "BRIEF_SUBMITTED",
  "BRIEF_ACCEPTED",
  "PRODUCT_SHIPPED",
  "PRODUCT_RECEIVED",
  "DELIVERED",
  "REVISION_REQUESTED",
  "REVISION_SUBMITTED",
  "DISPUTED",
  "ACCEPTED",
]);
