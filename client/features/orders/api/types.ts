export interface OrderCreatorSnapshot {
  id: string;
  displayName: string;
  profileImageUrl?: string | null;
  city?: string | null;
  languages?: string[];
  primaryNiche?: string | null;
  avgRating?: string | null;
  reviewCount?: number;
  /**
   * Creator's shipping address for physical-product orders. Display name stays
   * anonymized; phone is included for courier contact.
   */
  shippingAddress?: string | null;
  /** Creator phone for physical-product shipping. */
  phone?: string | null;
  /** True when the phone is OTP-verified. */
  phoneVerified?: boolean;
}

export interface OrderBrandSnapshot {
  id: string;
  brandName: string | null;
  logoUrl?: string | null;
  contactFullName?: string | null;
  contactEmail?: string | null;
  /** Present when the order was placed by an agency. */
  agencyName?: string | null;
  agencyLogoUrl?: string | null;
  /** Client brand name from the brief (agency orders). */
  clientBrandName?: string | null;
  /**
   * The agency running this brand's account, when one placed the order.
   *
   * Separate from `agencyName`, which means the agency IS the buyer. Here the
   * buyer shown is still the brand — this only says who operates it.
   */
  placedByAgencyName?: string | null;
}

export interface OrderListSummary {
  id: string;
  status: string;
  packageNameSnapshot: string;
  priceAmountSnapshot: string;
  currency: string;
  deliveryDaysSnapshot: number;
  paidAt?: string | null;
  briefSubmittedAt?: string | null;
  briefAcceptedAt?: string | null;
  /**
   * Set when the buyer edited and resubmitted the brief before the creator
   * accepted it. Null means the brief is the one first submitted.
   */
  briefRevisedAt?: string | null;
  hasBrief: boolean;
  requiresPhysicalProductShipment: boolean;
  courierName?: string | null;
  trackingId?: string | null;
  dispatchedAt?: string | null;
  productReceivedAt?: string | null;
  briefId?: string;
  deliveryDueAt?: string | null;
  deliveryGraceDeadlineAt?: string | null;
  /** When the content was delivered — "Delivered on" for list cards. */
  deliveredAt?: string | null;
  /**
   * When the order was accepted, and when the creator was paid out. Selected
   * by the admin list (not the brand/creator ones) so a row can be dated by
   * the stage the order is sitting on.
   */
  acceptedAt?: string | null;
  creatorPaidAt?: string | null;
  /**
   * When this order accepts itself if the brand never reviews the content.
   * Null means no clock is running — nothing delivered, a revision outstanding,
   * a dispute open, or the order already closed.
   */
  autoAcceptAt?: string | null;
  /** Revisions requested so far. */
  revisionCount?: number;
  /**
   * The revision currently in flight. Present only while the order is
   * REVISION_REQUESTED / REVISION_SUBMITTED — the revision clock runs from its
   * requestedAt, so the deadline helpers need it to date a revision.
   */
  currentRevision?: OrderCurrentRevision;
  createdAt: string;
  updatedAt: string;
  expectedAmountPaise?: number;
  /**
   * Price (paise) of the creator's "Travel within City" add-on; null when the
   * creator does not offer travel at all. Brand list only.
   */
  travelAddOnUnitPaise?: number | null;
  /** Whether travel is already on this order. Brand list only. */
  travelAddOnPurchased?: boolean;
  /** Whether the brand can still buy travel for this order. Brand list only. */
  travelAddOnAvailable?: boolean;
  refundedAt?: string | null;
  /**
   * Why the order ended: the note the creator gave rejecting the brief, the
   * brand gave cancelling before acceptance, or the admin gave resolving a
   * dispute in the brand's favour. Also carries the system wording for a
   * superseded or failed checkout, which no human wrote.
   */
  cancellationReason?: string | null;
  /** When the order was rejected/cancelled. */
  cancelledAt?: string | null;
  /** Who ended the order early: "BRAND" (cancelled) or "CREATOR" (rejected). */
  cancelledBy?: string | null;
  /** When the latest dispute was opened — use for "Disputed on". */
  disputeOpenedAt?: string | null;
  /** When the latest dispute was resolved — use for "Rejected on". */
  disputeResolvedAt?: string | null;
  /** Which side raised the latest dispute, so lists can show it inline. */
  disputeOpenedBy?: OrderDisputeOpenedBy | null;
}

export interface OrderAddOnSnapshot {
  id: string;
  name: string;
  priceAmount: string;
  description?: string | null;
}

export interface OrderCurrentRevision {
  revisionNumber: number;
  note?: string | null;
  requestedAt: string;
}

export interface OrderCouponSummary {
  code: string;
  name: string;
  discountType?: string | null;
  discountAmountPaise: number;
  grossAmountPaise: number;
}

export type OrderDisputeOpenedBy = "BRAND" | "CREATOR";

export interface OrderActiveDispute {
  status: "OPEN" | "RESOLVED_CONTINUE" | "RESOLVED_REFUNDED" | "RESOLVED_CLOSED";
  openedBy: OrderDisputeOpenedBy;
  reason: string;
  openedAt: string;
  resolutionNotes?: string | null;
  resolvedAt?: string | null;
}

export interface OrderDetailsPublic extends OrderListSummary {
  deliverablesSnapshot: string[];
  maxRevisionsSnapshot: number;
  addOnsSnapshot: OrderAddOnSnapshot[];
  addOnsTotalSnapshot?: string | null;
  expectedAmountPaise: number;
  /**
   * How the order was accepted: "BRAND" if someone clicked Approve, "AUTO" if
   * the review deadline passed. Null until the order is accepted — and worth
   * checking before telling a brand they approved something.
   */
  /** ADMIN: support accepted it for the brand, from the admin stage control. */
  acceptedBy?: "BRAND" | "AUTO" | "ADMIN" | null;
  revisionCount: number;
  /** Revisions granted by one paid extra-revisions purchase. */
  revisionsPerPurchase: number;
  /** Price (paise) to buy one extra-revisions add-on; null when unavailable. */
  revisionAddOnUnitPaise?: number | null;
  /** Whether the brand can buy extra revisions for this order. */
  revisionAddOnAvailable: boolean;
  /** Usage-rights days granted by one paid extension block. */
  usageRightsPerPurchase: number;
  /** Base usage-rights days every order includes. */
  usageRightsBaseDays: number;
  /** Extra usage-rights days the brand has purchased on this order. */
  usageRightsExtraDays: number;
  /** Price (paise) for one usage-rights extension block; null when unavailable. */
  usageRightsAddOnUnitPaise?: number | null;
  /** Whether the brand can buy extra usage-rights time (only after completion). */
  usageRightsAddOnAvailable: boolean;
  /** Total paid for mid-order extra-revisions purchases (paise). Brand details only. */
  extraRevisionsPaidPaise: number;
  /** Total extra revisions granted by paid purchases (packs × per-pack). Brand details only. */
  extraRevisionsAdded: number;
  /** Total paid for post-order usage-rights extensions (paise). Brand details only. */
  extraUsageRightsPaidPaise: number;
  /**
   * Price (paise) of the creator's "Travel within City" add-on; null when the
   * creator does not offer travel at all. Brand details only.
   */
  travelAddOnUnitPaise?: number | null;
  /** Whether travel is already on this order (bought at checkout or later). */
  travelAddOnPurchased: boolean;
  /** Whether the brand can still buy travel for this order right now. */
  travelAddOnAvailable: boolean;
  /** Coupon applied at checkout, if any. */
  coupon?: OrderCouponSummary | null;
  /** True when this was placed under a first-order-free promo. */
  isFreeOrder?: boolean;
  /**
   * When a newer revision is pending, the previous request whose
   * notes belong with the video currently on screen.
   */
  previousRevision?: OrderCurrentRevision;
  dispute?: OrderActiveDispute;
}

export interface CreatorRatingReviewBrandSnapshot {
  id: string;
  brandName: string | null;
  logoUrl?: string | null;
}

export interface CreatorRatingReview {
  id: string;
  orderId: string;
  creatorId: string;
  rating: number;
  review?: string | null;
  packageNameSnapshot?: string | null;
  brand: CreatorRatingReviewBrandSnapshot;
  createdAt: string;
}
