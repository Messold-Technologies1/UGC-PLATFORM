import type {
  OrderBrandSnapshot,
  OrderCreatorSnapshot,
  OrderDetailsPublic,
  OrderListSummary,
} from "@/features/orders/api/types";
import type { BrandCategoryApi } from "@/features/brands/api/brand-category-types";
import type { CreatorPublicListItemApi } from "@/features/creators/api/types";

export type ApprovalStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "SELF_COMPLETED"
  | "WITHDRAWN";

export type CreatorFacetDimension =
  | "CONTENT_CATEGORY"
  | "CREATOR_TYPE"
  | "OCCUPATION"
  | "APPEARANCE"
  | "LANGUAGE";

export interface CreatorProfileLanguageResponseDto {
  id: string;
  slug: string;
  label: string;
}

export interface CreatorFacetSelectionResponseDto {
  id: string;
  dimension: CreatorFacetDimension;
  slug: string;
  label: string;
}

export interface CreatorPersonaTagResponseDto {
  id: string;
  tag: string;
}

export interface CreatorRestrictionResponseDto {
  id: string;
  restriction: string;
}

export interface CreatorPackageResponseDto {
  id: string;
  name: string;
  deliverables: string[];
  videoLengthSeconds: number;
  priceAmount: string;
  deliveryDays: number;
  maxRevisions: number;
}

export interface CreatorAddOnResponseDto {
  id: string;
  name: string;
  priceAmount: string;
  description?: string | null;
}

export interface CreatorPortfolioVideoPreviewResponseDto {
  id: string;
  creatorId: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  createdAt: string;
}

/** Admin pending queue: signup fields only (GET /admin/creators/pending-approvals). */
export interface PendingCreatorContentCategoryDto {
  slug: string;
  label: string;
}

export interface PendingCreatorApprovalListItemDto {
  id: string;
  userId: string;
  displayName: string;
  phone?: string | null;
  phoneVerified: boolean;
  contactEmail?: string | null;
  city?: string | null;
  stateName?: string | null;
  countryName?: string | null;
  bio?: string | null;
  gender?: string | null;
  age?: number | null;
  instagramUrl?: string | null;
  driveLink?: string | null;
  contentCategories: PendingCreatorContentCategoryDto[];
  portfolioVideos: CreatorPortfolioVideoPreviewResponseDto[];
  approvalStatus: ApprovalStatus;
  submittedAt: string;
}

export interface PendingCreatorsListResponseDto {
  items: PendingCreatorApprovalListItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface CreatorProfileResponseDto {
  id: string;
  userId: string;
  displayName: string;
  phone?: string | null;
  phoneVerified?: boolean;
  profileImageUrl?: string | null;
  countryName?: string | null;
  stateName?: string | null;
  city?: string | null;
  bio?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  age?: number | null;
  ageGroup?: string | null;
  shippingAddress?: string | null;
  instagramUrl?: string | null;
  contentVolume?: string | null;
  collaborationCount: number;
  travelRadius?: number | null;
  onLocationAvailable: boolean;
  approvalStatus?: ApprovalStatus;
  rejectionReason?: string | null;
  profileLanguages: CreatorProfileLanguageResponseDto[];
  facetSelections: CreatorFacetSelectionResponseDto[];
  personaTags: CreatorPersonaTagResponseDto[];
  restrictions: CreatorRestrictionResponseDto[];
  packages: CreatorPackageResponseDto[];
  addOns: CreatorAddOnResponseDto[];
}

export interface CreatorsListResponseDto {
  items: CreatorProfileResponseDto[];
  total: number;
  page: number;
  limit: number;
}

/** Admin pending-approval queue (signup fields only). */
export interface PendingCreatorContentCategoryDto {
  slug: string;
  label: string;
}

export interface PendingCreatorApprovalListItemDto {
  id: string;
  userId: string;
  displayName: string;
  phone?: string | null;
  phoneVerified: boolean;
  contactEmail?: string | null;
  city?: string | null;
  stateName?: string | null;
  countryName?: string | null;
  bio?: string | null;
  gender?: string | null;
  age?: number | null;
  instagramUrl?: string | null;
  contentCategories: PendingCreatorContentCategoryDto[];
  portfolioVideos: CreatorPortfolioVideoPreviewResponseDto[];
  approvalStatus: ApprovalStatus;
  submittedAt: string;
}

export interface PendingCreatorsListResponseDto {
  items: PendingCreatorApprovalListItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface PendingApprovalsQueryDto {
  page?: number;
  limit?: number;
  search?: string;
}

export type AdminCreatorListSegment =
  | "pending"
  | "approved"
  | "non_approved"
  | "incomplete"
  | "self_completed"
  | "withdrawn"
  | "listed"
  | "listed_complete"
  | "listed_incomplete"
  | "featured"
  | "banned";

/**
 * Search and filters that apply to the creator list regardless of stage.
 *
 * The filter half is the browse page's set, field for field — the server
 * shares `CreatorFilterQueryDto` between the two and builds both with
 * `buildListCreatorsWhere`, so "niche" means the same thing to an admin as it
 * does to a brand.
 *
 * `search` is the exception: the admin one matches name, email and phone,
 * where the browse one matches location, bio and niche labels and never the
 * name. The server applies the admin one and drops this object's search
 * before handing the rest to the shared builder.
 *
 * The tab counts take the identical shape, which is the point: a tab's number
 * is computed from the same predicate as the rows, so it tells you where the
 * creator you searched for actually is instead of how many exist in total.
 */
export interface AdminCreatorListFilters {
  search?: string;
  city?: string;
  gender?: string;
  ageGroup?: string;
  /** Facet slugs. */
  contentCategory?: string[];
  creatorType?: string[];
  appearance?: string[];
  occupation?: string[];
  language?: string[];
  restrictions?: string[];
  minPrice?: number;
  maxPrice?: number;
  maxDeliveryDays?: number;
  minFollowers?: number;
  maxFollowers?: number;
  onLocationAvailable?: boolean;
}

export interface AdminCreatorsListQueryDto
  extends PendingApprovalsQueryDto, AdminCreatorListFilters {
  segment: AdminCreatorListSegment;
}

/**
 * Cities in use across creators. Facet options (niche, creator type,
 * appearance, occupation, language) come from the shared catalog the browse
 * page reads, so both offer the same lists; there is no equivalent catalog
 * for cities, which are free text on the profile.
 */
export interface AdminCreatorFilterOptionsDto {
  cities: string[];
}

export interface AdminCreatorSegmentCountsDto {
  pending: number;
  approved: number;
  nonApproved: number;
  incomplete: number;
  selfCompleted: number;
  withdrawn: number;
  listed: number;
  listedComplete: number;
  listedIncomplete: number;
  featured: number;
  banned: number;
}

export interface BuildingProfileFieldStatDto {
  key: string;
  label: string;
  incompleteCount: number;
  percentage: number;
}

export interface AdminBuildingProfileAnalyticsDto {
  totalProfiles: number;
  fields: BuildingProfileFieldStatDto[];
}

export interface AdminCreatorListItemDto extends PendingCreatorApprovalListItemDto {
  profileImageUrl?: string | null;
  completeProfile: boolean;
  isListed: boolean;
  /**
   * Serving an admin ban right now. Independent of isListed, which a ban
   * deliberately leaves alone so the creator drops back into their own stage
   * when it lapses.
   */
  banned?: boolean;
  bannedUntil?: string | null;
  bannedReason?: string | null;
  bannedDays?: number | null;
  /** Last-touch attribution captured when the profile was completed (go-live). */
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  isFeatured: boolean;
  firstOrderFreeEnabled: boolean;
  featureRank?: number | null;
  featuredUntil?: string | null;
  rejectionReason?: string | null;
  rejectedAt?: string | null;
  approvedAt?: string | null;
  withdrawnAt?: string | null;
  avgRating?: string | null;
  reviewCount?: number;
  startingPrice?: string | null;
  onLocationAvailable: boolean;
  approvedByName?: string | null;
  reviewSentByName?: string | null;
  /**
   * Requirements this listed creator is still missing, re-evaluated live by the
   * server (Go-Live checklist + the intro video). Only sent for the
   * listed_complete / listed_incomplete segments.
   */
  missingRequirements?: string[];
  /**
   * Follower count from the creator's live Instagram connection. Null when none
   * is connected, when the connection has expired or been revoked, or when the
   * last sync reported no count — the column shows a dash for all three.
   */
  instagramFollowers?: number | null;
  instagramUsername?: string | null;
  /** Opaque public profile slug — always resolves, even once a name is set. */
  publicSlug: string;
  /**
   * True when an admin has chosen to show this creator's name on their public
   * page. The name shown there is `displayName`. Orders, chat and brand browse
   * stay anonymous either way.
   */
  publicNameRevealed?: boolean;
  /** Canonical public URL segment while the name is shown. */
  publicNameSlug?: string | null;
  /**
   * True when another creator has the same name, so this one's URL carries a
   * numeric suffix (/riya-sharma-2) to keep the pages apart.
   */
  publicNameShared?: boolean;
}

export interface AdminCreatorPublicNameResultDto {
  id: string;
  publicNameRevealed: boolean;
  publicDisplayName: string | null;
  publicNameSlug: string | null;
  publicSlug: string;
  /** Slug the public page is served from now (name slug, else opaque slug). */
  canonicalSlug: string;
  publicNameShared: boolean;
}

export interface AdminCreatorsListResponseDto {
  items: AdminCreatorListItemDto[];
  total: number;
  page: number;
  limit: number;
}

/** Slim row for the "first order free" picker grid (only what the card shows). */
export interface FirstOrderFreeCreatorListItemDto {
  id: string;
  displayName: string;
  city?: string | null;
  profileImageUrl?: string | null;
  primaryCategory?: string | null;
  firstOrderFreeEnabled: boolean;
}

export interface FirstOrderFreeCreatorsListResponseDto {
  items: FirstOrderFreeCreatorListItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface FirstOrderFreeCreatorsQuery {
  page?: number;
  limit?: number;
  search?: string;
}

/**
 * A browse card for the admin board: the brand card plus the creator's real
 * name. The public card's `name` is the opaque public slug brands see.
 */
export interface AdminBrowseOrderCreatorApi extends CreatorPublicListItemApi {
  displayName: string;
}

export interface AdminBrowseOrderListResponseDto {
  items: AdminBrowseOrderCreatorApi[];
  total: number;
  page: number;
  limit: number;
  /** When the fortnightly reshuffle last rewrote this order; null before the first run. */
  lastReshuffledAt: string | null;
  /** When the next scheduled reshuffle will rewrite it. */
  nextReshuffleAt: string;
}

export interface AdminReshuffleResultDto {
  ranked: number;
  pinned: number;
  newCreators: number;
  ranAt: string;
}

export interface RejectedCreatorApprovalListItemDto extends PendingCreatorApprovalListItemDto {
  rejectionReason?: string | null;
  rejectedAt?: string | null;
}

export interface RejectedCreatorsListResponseDto {
  items: RejectedCreatorApprovalListItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminBrandsQueryDto {
  page?: number;
  limit?: number;
  search?: string;
}

export interface AdminBrandListItemDto {
  userId: string;
  brandProfileId: string | null;
  email: string;
  name: string | null;
  brandName: string | null;
  contactFullName: string | null;
  contactPhone: string | null;
  categories: BrandCategoryApi[];
  logoUrl: string | null;
  status: string;
  utmSource: string | null;
  utmMedium: string | null;
  orderCount: number;
  ongoingOrderCount: number;
  wishlistCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminBrandsListResponseDto {
  items: AdminBrandListItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminAgenciesQueryDto {
  page?: number;
  limit?: number;
  search?: string;
}

export interface AdminAgencyListItemDto {
  agencyId: string;
  ownerUserId: string;
  email: string;
  ownerName: string | null;
  agencyName: string;
  contactFullName: string;
  contactPhone: string | null;
  logoUrl: string | null;
  status: string;
  utmSource: string | null;
  utmMedium: string | null;
  brandNames: string[];
  brandCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAgencyDetailDto {
  agencyId: string;
  ownerUserId: string;
  email: string;
  ownerName: string | null;
  agencyName: string;
  contactFullName: string;
  contactEmail: string;
  contactPhone: string | null;
  website: string | null;
  logoUrl: string | null;
  status: string;
  statusChangedAt: string | null;
  statusChangedByName: string | null;
  statusChangedByEmail: string | null;
  brandNames: string[];
  brandCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAgenciesListResponseDto {
  items: AdminAgencyListItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminOrdersQueryDto {
  page?: number;
  limit?: number;
  /** Filter to a single brand's orders (BrandProfile id). */
  brandId?: string;
  /** Filter to a single agency's orders (Agency id). */
  agencyId?: string;
  /**
   * Restrict the list to these lifecycle statuses (the active status tab maps
   * to several). Comma-separated, e.g. "ACCEPTED,CREATOR_PAYMENT_DONE".
   */
  statuses?: string;
  /**
   * When true, list only orders whose promised due date falls on today (IST)
   * with the delivery still owed. A date, not a countdown: an order due at
   * 1:19pm is due today for the whole of today.
   */
  dueToday?: boolean;
  /**
   * When true, list only orders currently in the delivery grace period: today
   * (IST) is after the promised due date and on or before the grace deadline,
   * with the delivery still owed.
   */
  inGracePeriod?: boolean;
  /**
   * When true, list only orders whose grace deadline has passed with the
   * delivery still owed by the creator.
   */
  overdue?: boolean;
  /**
   * When true, list only orders whose brief is accepted and which need a
   * physical product the brand has not marked shipped yet.
   */
  awaitingProductShipment?: boolean;
  /**
   * Narrows a cancellation stage to how the order ended: "BRAND" (the brand
   * cancelled), "CREATOR" (the creator rejected the brief) or "DISPUTE" (an
   * admin resolved a dispute in the brand's favour, which records no side).
   * Only ever narrows a list already scoped to a cancellation status.
   */
  cancelledBy?: "BRAND" | "CREATOR" | "DISPUTE";
  /**
   * Free-text over the parties on the order and its id: creator display name,
   * brand name, agency name, the client brand on the brief, the agency
   * credited with placing it, or an order id (whole uuid or the leading
   * characters shown as "Order #AB12CD34").
   *
   * Applied across every lifecycle status, so the status tab badges count the
   * matches within each stage rather than the unfiltered totals.
   */
  search?: string;
}

export interface AdminBrandDetailDto {
  brandProfileId: string;
  userId: string | null;
  email: string | null;
  name: string | null;
  brandName: string | null;
  contactFullName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  instagramUrl: string | null;
  logoUrl: string | null;
  categories: BrandCategoryApi[];
  status: string | null;
  /** When the status was last changed, and by which admin. Latest change only. */
  statusChangedAt: string | null;
  statusChangedByName: string | null;
  statusChangedByEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminBrandWishlistCreatorDto {
  id: string;
  displayName: string | null;
  profileImageUrl: string | null;
  city: string | null;
}

export interface AdminBrandWishlistDto {
  id: string;
  name: string;
  creatorCount: number;
  shareEnabled: boolean;
  creators: AdminBrandWishlistCreatorDto[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminBrandWishlistsResponseDto {
  items: AdminBrandWishlistDto[];
}

/**
 * Who performed a brief-stage action on an order (admin views only). `role`
 * distinguishes a support action (ADMIN) from the party acting themselves; the
 * attributed side of a termination is carried by order.cancelledBy.
 */
export interface OrderActionActor {
  name: string;
  role: string;
}

/** One hand-made stage move, as the admin order page shows it. */
export interface OrderStageChangeDto {
  id: string;
  fromStatus: string;
  toStatus: string;
  notified: boolean;
  cleared: string[];
  createdAt: string;
  /** Null if the admin who moved it has since been deleted. */
  actor?: OrderActionActor | null;
}

export interface AdminOrderListItemDto {
  order: OrderListSummary;
  creator: OrderCreatorSnapshot;
  brand: OrderBrandSnapshot;
  cancelledByActor?: OrderActionActor | null;
  briefAcceptedByActor?: OrderActionActor | null;
}

export interface AdminOrdersListResponseDto {
  items: AdminOrderListItemDto[];
  total: number;
  page: number;
  limit: number;
  /**
   * Count of orders per lifecycle status across the whole dataset (ignoring the
   * status filter and pagination), so tab badges are always accurate.
   */
  statusCounts: Record<string, number>;
  /** Orders due today (IST) with the delivery still owed. */
  dueTodayCount: number;
  /**
   * Orders currently in the delivery grace window. Independent of the active
   * status tab so the Grace Period badge stays accurate.
   */
  gracePeriodCount: number;
  /** Orders whose grace deadline date is already past, delivery still owed. */
  overdueCount: number;
  /** Orders waiting on the brand to ship the physical product. */
  awaitingProductShipmentCount: number;
  /**
   * CANCELLED_CREDITED orders by how they ended — the badges for that stage's
   * sub-tabs. Scoped to that one status. The three are disjoint but need not
   * sum to the stage total: an order ended with no side and no resolved
   * dispute counts in none of them.
   */
  cancelledByBrandCount: number;
  cancelledByCreatorCount: number;
  cancelledViaDisputeCount: number;
}

export interface AdminCreatorPayoutDetailsDto {
  accountHolderName?: string | null;
  accountNumber?: string | null;
  ifsc?: string | null;
  upiId?: string | null;
}

export interface OrderRevisionPurchaseDto {
  revisionsAdded: number;
  unitAmountPaise: number;
  expectedAmountPaise: number;
  paidAt?: string | null;
}

/** Settlement figures (paise). brandPaid = payToCreator + platformFee + refundToBrand. */
export interface OrderPricingLedgerDto {
  /**
   * Total the brand settled (cash + store credit). 0 until the order is paid —
   * an unpaid order has a quote, not a payment.
   */
  brandPaidPaise: number;
  /** The part charged through Razorpay: the only amount refundable to a card. */
  cashPaidPaise: number;
  /** The part funded from the brand's credit wallet; returned to the wallet. */
  creditPaidPaise: number;
  basePlusAddOnsPaise: number;
  extraPaidPaise: number;
  extraRevisionsPurchased: number;
  extraRevisionsUsed: number;
  extraRevisionsUnused: number;
  refundToBrandPaise: number;
  /** The part of refundToBrandPaise to return through Razorpay (real money). */
  refundToBrandCashPaise: number;
  /** The part of refundToBrandPaise to return to the brand's credit wallet. */
  refundToBrandCreditPaise: number;
  earnedPaise: number;
  /** Amount the platform fee is charged on (pre-coupon gross base + used extras). */
  platformFeeBasePaise: number;
  platformFeePaise: number;
  payToCreatorPaise: number;
}

export interface OrderUsageRightsPurchaseDto {
  daysAdded: number;
  unitAmountPaise: number;
  expectedAmountPaise: number;
  paidAt?: string | null;
}

/** Usage-rights settlement (paise, non-refundable). brandPaid = platformFee + payToCreator. */
export interface OrderUsageRightsSettlementDto {
  brandPaidPaise: number;
  platformFeePaise: number;
  payToCreatorPaise: number;
  daysPurchased: number;
}

/** Coupon applied at checkout (for the admin pricing breakdown). */
export interface OrderCouponDto {
  code: string;
  name: string;
  discountType?: string | null;
  /** Discount applied to the charge, in paise. */
  discountAmountPaise: number;
  /** Pre-discount order total (package + add-ons), in paise. */
  grossAmountPaise: number;
}

/** Reward credit the brand earned when this order completed (non-refundable). */
export interface OrderCompletionCreditDto {
  amountPaise: number;
  creditedAt: string;
}

export interface AdminOrderDetailsDto extends OrderDetailsPublic {
  coupon?: OrderCouponDto | null;
  /** Placed under "first order free": brand paid ₹0 and the creator is paid ₹0. */
  isFreeOrder?: boolean;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  razorpayRefundId?: string | null;
  pricingLedger?: OrderPricingLedgerDto;
  revisionPurchases?: OrderRevisionPurchaseDto[];
  usageRightsPurchases?: OrderUsageRightsPurchaseDto[];
  usageRightsSettlement?: OrderUsageRightsSettlementDto;
  cancelledByActor?: OrderActionActor | null;
  briefAcceptedByActor?: OrderActionActor | null;
  /**
   * Hand-made stage moves on this order, newest first. Empty on every order
   * support has never touched by hand, which is almost all of them.
   */
  stageHistory?: OrderStageChangeDto[];
  /** Null when no reward was granted (feature off at the time, or a free order). */
  completionCredit?: OrderCompletionCreditDto | null;
}

export interface AdminOrderDetailsResponseDto {
  order: AdminOrderDetailsDto;
  creator: OrderCreatorSnapshot;
  brand: OrderBrandSnapshot;
}

export interface OrderChatMessageDto {
  id: string;
  orderId: string;
  senderUserId: string;
  type: "TEXT" | "VOICE";
  text?: string | null;
  audioUrl?: string | null;
  audioDurationMs?: number | null;
  audioMimeType?: string | null;
  clientMessageId?: string | null;
  createdAt: string;
}

export interface OrderChatMessagesResponseDto {
  items: OrderChatMessageDto[];
  nextCursor?: string;
}

export interface OrderChatStateDto {
  orderId: string;
  brandUserId: string;
  creatorUserId: string;
  isChatWritable?: boolean;
  brandLastReadMessageId?: string;
  brandLastReadAt?: string;
  creatorLastReadMessageId?: string;
  creatorLastReadAt?: string;
}

export interface AdminOrderChatMessagesQueryDto {
  limit?: number;
  cursor?: string;
}

export interface AdminOrderActionPayload {
  orderId: string;
}

export interface AdminRejectOrderPayload extends AdminOrderActionPayload {
  resolutionNotes?: string;
}

/** Admin acting on a party's behalf for the brief flow (reject / cancel). */
export interface AdminBriefActionPayload extends AdminOrderActionPayload {
  note: string;
}

/** Admin force-cancelling an order at any open stage. The reason is required. */
export interface AdminForceCancelOrderPayload extends AdminOrderActionPayload {
  reason: string;
}

/**
 * Admin moving an order's stage by hand within the shipping stretch.
 *
 * `notify` sends the brand and creator the same mail / WhatsApp the real
 * transition sends; the courier fields are required by the server when the
 * target is PRODUCT_SHIPPED, because the creator's shipping mail prints them.
 */
export interface AdminSetOrderStagePayload extends AdminOrderActionPayload {
  status: "BRIEF_ACCEPTED" | "PRODUCT_SHIPPED" | "PRODUCT_RECEIVED" | "ACCEPTED";
  notify: boolean;
  courierName?: string;
  trackingId?: string;
  dispatchDate?: string;
}

export interface AdminOrderStageResponseDto {
  orderId: string;
  previousStatus: string;
  status: string;
  notified: boolean;
  cleared?: string[];
  deliveryDueAt?: string | null;
  deliveryGraceDeadlineAt?: string | null;
}

/** An order standing between a creator and a ban. */
export interface CreatorBanBlockingOrderDto {
  id: string;
  status: string;
  packageNameSnapshot: string;
  buyerName?: string | null;
  createdAt: string;
}

/**
 * Whether a creator can be banned, and what is in the way. The blocking orders
 * come back with the answer so the dialog can list them instead of sending the
 * admin to the orders tab to find out.
 */
export interface CreatorBanStatusDto {
  banned: boolean;
  bannedUntil?: string | null;
  bannedAt?: string | null;
  bannedReason?: string | null;
  bannedDays?: number | null;
  canBan: boolean;
  blockingOrders: CreatorBanBlockingOrderDto[];
}

export interface BanCreatorPayload {
  creatorId: string;
  days: number;
  reason: string;
}

export interface AdminResolveDisputePayload extends AdminOrderActionPayload {
  resolutionNotes?: string;
}

export interface SendAdminOrderChatMessagePayload {
  orderId: string;
  text: string;
  clientMessageId?: string;
}

export interface AdminOrderRefundResponseDto {
  orderId: string;
  refundedAt: string;
}

// ─── Legal Pages ─────────────────────────────────────────────────
export type {
  LegalPageResponse,
  LegalSectionResponse,
  LegalDraftStatus,
  LegalPageDraftResponse,
  DraftSectionData,
  AdminLegalPageListItem,
  AdminLegalPageListResponse,
  AdminLegalPageDetailResponse,
  SaveDraftInput,
  CreateLegalPageInput,
  LegalImportFormat,
  ImportDraftInput,
  RejectDraftInput,
  LegalPageVersionListItem,
  LegalPageVersionListResponse,
  LegalPageVersionDetail,
} from "./types/legal-pages";

// ─── UTM Attribution ─────────────────────────────────────────────
/** One UTM cohort of orders on the admin attribution page. */
export interface AttributionSummaryRow {
  source: string;
  medium: string;
  campaign: string;
  orders: number;
  valuePaise: number;
}

/** The admin attribution report: per-UTM cohorts + window denominators. */
export interface AdminAttributionSummary {
  windowDays: number | null;
  totalOrders: number;
  attributedOrders: number;
  attributedValuePaise: number;
  rows: AttributionSummaryRow[];
}

/** One UTM cohort of creator profile completions on the admin attribution page. */
export interface CreatorAttributionSummaryRow {
  source: string;
  medium: string;
  campaign: string;
  completions: number;
}

/** The creator side of the admin attribution report. */
export interface AdminCreatorAttributionSummary {
  windowDays: number | null;
  totalCompletions: number;
  attributedCompletions: number;
  rows: CreatorAttributionSummaryRow[];
}

/** One UTM cohort of brand registrations on the admin attribution page. */
export interface BrandAttributionSummaryRow {
  source: string;
  medium: string;
  campaign: string;
  registrations: number;
}

/** The brand side of the admin attribution report. */
export interface AdminBrandAttributionSummary {
  windowDays: number | null;
  totalRegistrations: number;
  attributedRegistrations: number;
  rows: BrandAttributionSummaryRow[];
}
