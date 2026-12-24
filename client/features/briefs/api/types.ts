export type BriefShootLocationKind =
  | "CREATOR_OWN_SETUP"
  | "OUTDOOR_PUBLIC_LOCATION"
  | "BRAND_SELECTED_LOCATION"
  | "CREATOR_DECIDES";

export type BriefDurationBucket =
  | "SEC_0_15"
  | "SEC_15_30"
  | "SEC_30_45"
  | "SEC_45_60"
  | "SEC_60_100"
  | "NOT_SURE";

export type BriefContentType =
  | "TALKING_VIDEO"
  | "PRODUCT_DEMO"
  | "TESTIMONIAL"
  | "AESTHETIC_REEL"
  | "UGC_AD"
  | "CREATOR_DECIDES";

export type BriefToneStyle =
  | "FUNNY"
  | "EMOTIONAL"
  | "PREMIUM"
  | "CASUAL"
  | "TRENDY"
  | "CREATOR_DECIDES";

export type BriefScript = Record<string, unknown> | unknown[];

export type BriefFieldOptionsResponse = {
  shootLocationKinds: BriefShootLocationKind[];
  durationBuckets: BriefDurationBucket[];
  contentTypes: BriefContentType[];
  toneStyles: BriefToneStyle[];
};

export type Brief = {
  id: string;
  brandName?: string | null;
  brandPronunciationAudioKey?: string | null;
  brandPronunciationAudioUrl?: string | null;
  industry?: string | null;
  brandLogoKey?: string | null;
  brandLogoUrl?: string | null;
  productName?: string | null;
  productDescription?: string | null;
  productPageUrl?: string | null;
  productImageKey?: string | null;
  productImageUrl?: string | null;
  isProduct: boolean;
  willShipPhysicalProductToCreator: boolean;
  wantsPhysicalProductReturned: boolean;
  shootLocationKind?: BriefShootLocationKind | null;
  shootLocationAddress?: string | null;
  durationBucket?: BriefDurationBucket | null;
  contentType: BriefContentType[];
  toneStyle: BriefToneStyle[];
  keyNoteToInclude?: string | null;
  ctaNote?: string | null;
  referenceLinks: string[];
  script?: BriefScript | null;
  finalNotes?: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Set when this brief is a private copy belonging to one order, made by
   * editing that order's brief. Such a copy is not a reusable template: it is
   * kept out of the saved-brief list and cannot be sent to another order.
   */
  orderScopedOrderId?: string | null;
};

export type ListBriefsResponse = {
  items: Brief[];
};

export type CreateBriefPayload = {
  brandName?: string;
  industry?: string;
  brandLogoKey?: string;
  brandLogoUrl?: string;
  brandPronunciationAudioKey?: string;
  brandPronunciationAudioUrl?: string;
  productName?: string;
  productDescription?: string;
  productPageUrl?: string;
  productImageKey?: string;
  isProduct?: boolean;
  willShipPhysicalProductToCreator?: boolean;
  wantsPhysicalProductReturned?: boolean;
  shootLocationKind?: BriefShootLocationKind;
  shootLocationAddress?: string;
  durationBucket?: BriefDurationBucket;
  contentType?: BriefContentType[];
  toneStyle?: BriefToneStyle[];
  keyNoteToInclude?: string;
  ctaNote?: string;
  referenceLinks?: string[];
  script?: BriefScript;
  finalNotes?: string;
};

export type CreateBriefResponse = {
  id: string;
};

/**
 * The brief as it stands in the form, for AI script generation. A subset of
 * CreateBriefPayload — only what turns into a sentence of prompt — plus the
 * booked creator's details, which are known when the brief is written against
 * an order and absent for a library brief.
 */
export type GenerateBriefScriptPayload = {
  brandName?: string;
  industry?: string;
  isProduct?: boolean;
  productName?: string;
  productDescription?: string;
  durationBucket?: BriefDurationBucket;
  contentType?: BriefContentType[];
  toneStyle?: BriefToneStyle[];
  shootLocationKind?: BriefShootLocationKind;
  keyNoteToInclude?: string;
  ctaNote?: string;
  finalNotes?: string;
  creatorNiche?: string;
  creatorLanguages?: string[];
};

export type GenerateBriefScriptResponse = {
  /** Three different takes on the brief. */
  scripts: string[];
};
