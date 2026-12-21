export interface Creator {
  id: string;
  name: string;
  location: string;
  rating: number;
  reviewCount: number;
  startingPrice: number;
  ordersCompleted: number;
  /**
   * Wishlists this creator is currently saved to. A live count — un-saving
   * removes the row — so the card shows it only when it is above zero.
   */
  savedCount: number;
  collaborationCount: number;
  thumbnail: string;
  previewVideoUrl?: string | null;
  introVideoUrl?: string | null;
  previewVideoThumbnail?: string | null;
  tags: string[];
  available: boolean;
  storeVisit: boolean;
  travelAvailable: boolean;
  /**
   * The creator prices the catalog's on-location shoot add-on, so a brand can
   * actually buy travel from them at checkout. Distinct from `travelAvailable`,
   * which is the older "has a radius or says yes to on-location" flag and
   * promises nothing purchasable.
   */
  onLocationShoot: boolean;
  gender: "male" | "female" | "other";

  category: string;

  /**
   * Content niches, primary first. The creator ranks these themselves
   * (rank 0 = primary, 1..2 = secondary), and the card leads with the
   * primary one.
   */
  categories: string[];
  languages: string[];
  deliveryDays: number;
  basicEditing?: boolean;
  /** Present when unavailable now — ISO date YYYY-MM-DD */
  unavailableFrom?: string | null;
  unavailableTo?: string | null;
  /** "First order free" promo is enabled for this creator. */
  firstOrderFree?: boolean;
  /**
   * The signed-in brand hasn't ordered from this creator yet, so their next
   * order would be free (₹0, no payment). Only meaningful for a brand viewer.
   */
  firstOrderFreeEligible?: boolean;
}

export interface CreatorProfile extends Creator {
  bio: string;
  languages: string[];
  profileLanguages: { label: string }[];

  personaTags: string[];

  restrictions: string[];

  travelRadiusKm: number | null;

  facetSelections: {
    dimension: string;
    slug: string;
    label: string;
  }[];

  packages: Package[];
  addOns: AddOn[];
  reviews: Review[];

  /**
   * The creator reading one scripted line aloud. Brands play it to hear the
   * voice and pronunciation before booking. Null until they record one.
   */
  voiceSample: VoiceSample | null;
}

export interface VoiceSample {
  languageSlug: string;
  languageLabel: string;
  /** The line they read, as it was worded when they recorded. */
  scriptText: string;
  audioUrl: string | null;
  durationMs: number | null;
}

export interface Package {
  id: string;
  tier: "basic" | "standard" | "premium";
  label: string;
  price: number;
  deliveryDays: number;
  revisions: number;
  features: string[];
  videoLengthSeconds?: number;
}

export interface AddOn {
  id: string;
  label: string;
  price: number;
}

export interface Review {
  id: string;
  author: string;
  rating: number;
  date: string;
  comment: string;
  brand: string;
}
