import type {
  CreatorContentVolumeBucket,
  CreatorGender,
} from "./create-creator-profile";
import type { CreatorFacetDimension } from "./get-creator-facet-options";

export type CreatorProfileCategoryApi = {
  id: string;
  category: string;
};

export type CreatorProfilePackageApi = {
  /** Set when the creator priced in their own currency; `priceAmount` is the
   *  rupee conversion the server stored. */
  priceCurrency?: string | null;
  priceAmountOriginal?: string | number | null;
  id: string;
  name: string;
  deliverables: string[];
  videoLengthSeconds: number;
  priceAmount: string;
  deliveryDays: number;
  maxRevisions: number;
};

export type CreatorProfilePersonaTagApi = {
  id: string;
  tag: string;
};

export type CreatorProfileRestrictionApi = {
  id: string;
  restriction: string;
};

export type CreatorProfileAddOnApi = {
  id: string;
  name: string;
  priceAmount: string;
};

export type CreatorProfileFacetSelectionApi = {
  id?: string;
  dimension: CreatorFacetDimension;
  slug: string;
  label: string;
  /** Niche ordering (CONTENT_CATEGORY only): 0 = primary, 1..2 = secondary. */
  rank?: number;
  /** Free text when slug is "other". */
  customLabel?: string | null;
};

export type CreatorProfileStructuredLanguageApi = {
  id?: string;
  slug: string;
  label: string;
};

export type CreatorPortfolioVideoPreviewApi = {
  id: string;
  creatorId: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  createdAt: string;
};

export type CreatorPublicListPackageApi = {
  /** Present where the package is orderable (e.g. wishlist detail). */
  id?: string;
  name: string;
  priceAmount: string;
  deliveryDays: number;
  basicEditing: boolean;
};

export type CreatorPublicListItemApi = {
  id: string;
  name: string;
  profileImageUrl?: string | null;
  introVideoUrl?: string | null;
  /** Server-generated card preview (faststart + downscaled), when available. */
  previewVideoUrl?: string | null;
  city?: string | null;
  countryName?: string | null;
  stateName?: string | null;
  bio?: string | null;
  gender?: CreatorGender | string | null;
  age?: number | null;
  contentVolume?: CreatorContentVolumeBucket | string | null;
  collaborationCount?: number;
  avgRating?: string | null;
  reviewCount: number;
  completedOrders?: number;
  totalOrders?: number;
  /** Wishlists this creator is currently saved to, across every buyer. */
  savedCount?: number;
  onLocationAvailable: boolean;
  /** The creator prices the on-location shoot add-on, so a brand can buy travel. */
  onLocationShootAvailable?: boolean;
  firstOrderFree?: boolean;
  firstOrderFreeEligible?: boolean;
  languages: string[];
  profileLanguages?: CreatorProfileStructuredLanguageApi[];
  facetSelections?: CreatorProfileFacetSelectionApi[];
  categories: string[];
  personaTags: string[];
  restrictions: string[];
  packages: CreatorPublicListPackageApi[];
  portfolioVideos: CreatorPortfolioVideoPreviewApi[];
  available?: boolean;
  unavailableFrom?: string | null;
  unavailableTo?: string | null;
};

export type CreatorProfileItemApi = {
  id: string;
  userId: string;
  displayName: string;
  /** Unique public URL slug; may be absent until API migration is applied. */
  publicSlug?: string;
  /**
   * Admin-revealed real name, sent ONLY by the public-profile-by-slug endpoint
   * the public page renders from. Absent/null everywhere else, which keeps the
   * creator anonymous on orders, chat and brand browse.
   */
  publicDisplayName?: string | null;
  /** Canonical public URL segment while a name is revealed. */
  publicNameSlug?: string | null;
  /**
   * Which public-page template the creator has chosen (see the template
   * registry). Unknown or missing values fall back to the default template.
   */
  publicPageTemplate?: string | null;
  phone?: string | null;
  phoneVerified?: boolean;
  /** Last OTP outcome on User; `approved` when verification succeeded. */
  phoneOtpLastStatus?: string | null;
  profileImageUrl?: string | null;
  introVideoUrl?: string | null;
  /** Server-generated card preview (faststart + downscaled), when available. */
  previewVideoUrl?: string | null;
  city?: string | null;
  countryName?: string | null;
  stateName?: string | null;
  bio?: string | null;
  gender?: CreatorGender | string | null;
  dateOfBirth?: string | null;
  age?: number | null;
  ageGroup?: string | null;
  ageRange?: string | null;
  shippingAddress?: string | null;
  contactEmail?: string | null;
  instagramUrl?: string | null;
  youtubeUrl?: string | null;
  snapchatUrl?: string | null;
  contentVolume?: CreatorContentVolumeBucket | string | null;
  collaborationCount?: number;
  avgRating?: string | null;
  reviewCount: number;
  totalOrders?: number;
  travelRadius?: number | null;
  onLocationAvailable?: boolean;
  profileLanguages?: CreatorProfileStructuredLanguageApi[];
  facetSelections?: CreatorProfileFacetSelectionApi[];
  categories: CreatorProfileCategoryApi[];
  personaTags?: CreatorProfilePersonaTagApi[];
  restrictions?: CreatorProfileRestrictionApi[];
  packages: CreatorProfilePackageApi[];
  addOns?: CreatorProfileAddOnApi[];
  timezone?: string | null;
  highlights?: string[];
  createdAt?: string;
  completedOrders?: number;
  /** Creator payout total in paise across paid-out orders (owner/admin only). */
  totalEarningsPaise?: number;
  totalEarnings?: number;
  responseRate?: number;
  topReviews?: CreatorRatingReviewApi[];
  /** Admin approval status; the public profile is only reachable when APPROVED. */
  approvalStatus?:
    | "PENDING"
    | "APPROVED"
    | "REJECTED"
    | "SELF_COMPLETED"
    | "WITHDRAWN";
  /** One-way Go-Live latch: true once every requirement has been met. */
  completeProfile?: boolean;
  /** Discovery gate = approved AND completeProfile. */
  isListed?: boolean;
  firstOrderFree?: boolean;
  firstOrderFreeEligible?: boolean;
  /** Whether the creator has accepted the Go-Live policies. */
  acceptedGoLivePolicies?: boolean;
  available?: boolean;
  unavailableFrom?: string | null;
  unavailableTo?: string | null;
  /** Null until the creator records one. */
  voiceSample?: CreatorVoiceSampleApi | null;
};

export type CreatorVoiceSampleApi = {
  languageSlug: string;
  /** Falls back to the slug when the creator has dropped that language. */
  languageLabel: string;
  /** The line they read, snapshotted at record time. */
  scriptText: string;
  audioUrl?: string | null;
  durationMs?: number | null;
  createdAt?: string;
};

export type SuggestedCreatorContentCategoryApi = {
  slug: string;
  label: string;
};

export type SuggestedCreatorPortfolioVideoApi = {
  id: string;
  creatorId: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
};

export type SuggestedCreatorListItemApi = {
  id: string;
  creatorName: string;
  contentCategories: SuggestedCreatorContentCategoryApi[];
  priceAmount?: string | null;
  city?: string | null;
  firstPortfolioVideo?: SuggestedCreatorPortfolioVideoApi | null;
};

export type SuggestedCreatorsResponse = {
  items: SuggestedCreatorListItemApi[];
};

export type CreatorsListResponse = {
  items: CreatorPublicListItemApi[];
  total: number;
  page: number;
  limit: number;
};

/** One outstanding profile requirement, with the key that routes it to a fix. */
export type CreatorProfileRequirementApi = {
  key: string;
  label: string;
};

export type CreatorProfileCompletenessApi = {
  complete: boolean;
  isListed: boolean;
  missing: CreatorProfileRequirementApi[];
};

export type CreatorPayoutDetailsMaskedApi = {
  configured: boolean;
  hasBankDetails?: boolean;
  accountNumberLast4?: string;
  ifsc?: string;
  accountHolderName?: string;
  hasUpi?: boolean;
  upiMasked?: string;
};

export type UpsertCreatorPayoutDetailsApi = {
  accountHolderName?: string;
  accountNumber?: string;
  ifsc?: string;
  upiId?: string;
};

export type CreatorRatingReviewBrandSnapshotApi = {
  id: string;
  brandName: string | null;
  logoUrl?: string | null;
};

export type CreatorRatingReviewApi = {
  id: string;
  orderId: string;
  creatorId: string;
  rating: number;
  review?: string | null;
  packageNameSnapshot?: string | null;
  brand: CreatorRatingReviewBrandSnapshotApi;
  createdAt: string;
};

export type ListCreatorRatingReviewsResponse = {
  items: CreatorRatingReviewApi[];
  total: number;
  page: number;
  limit: number;
  avgRating?: string | null;
  reviewCount: number;
};
