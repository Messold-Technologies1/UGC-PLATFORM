import type { Creator, CreatorProfile, Package } from "../types";
import type { CreatorProfileItemApi, CreatorPublicListItemApi } from "./types";

type ListingProfileApi = CreatorProfileItemApi | CreatorPublicListItemApi;

function trimString(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function trimStringArray(
  values: Array<string | null | undefined> | null | undefined,
): string[] {
  if (!values?.length) return [];
  return values.map((value) => trimString(value)).filter(Boolean);
}

function isCreatorProfileItemApi(
  profile: ListingProfileApi,
): profile is CreatorProfileItemApi {
  return "displayName" in profile;
}

function getProfileName(profile: ListingProfileApi): string {
  return isCreatorProfileItemApi(profile) ? profile.displayName : profile.name;
}

function getProfileLanguages(profile: ListingProfileApi): string[] {
  if (isCreatorProfileItemApi(profile)) {
    return trimStringArray(
      (profile.profileLanguages ?? []).map((item) => item?.label),
    );
  }
  return trimStringArray(profile.languages);
}

function getContentCategoryLabels(profile: ListingProfileApi): string[] {
  // rank is the creator's own ordering — 0 is their primary niche, 1..2 the
  // secondaries — so the card can lead with one category and show two behind
  // it. Sorted here rather than trusting arrival order, since not every
  // endpoint orders the rows.
  const fromFacets = trimStringArray(
    (profile.facetSelections ?? [])
      .filter((facet) => facet.dimension === "CONTENT_CATEGORY")
      .slice()
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
      .map((facet) => facet.label),
  );
  if (fromFacets.length > 0) return fromFacets;

  if (isCreatorProfileItemApi(profile)) {
    return trimStringArray(
      (profile.categories ?? []).map((item) => item?.category),
    );
  }
  return trimStringArray(profile.categories);
}

function getProfileCategories(profile: ListingProfileApi): string[] {
  return getContentCategoryLabels(profile);
}

/**
 * Only the public list carries the wishlist save count. The full profile
 * shape feeds the drawer rather than a card, so nothing there reads it.
 */
function getSavedCount(profile: ListingProfileApi): number {
  return isCreatorProfileItemApi(profile) ? 0 : (profile.savedCount ?? 0);
}

function getFirstPortfolioVideo(profile: ListingProfileApi) {
  if (isCreatorProfileItemApi(profile)) {
    return null;
  }
  return profile.portfolioVideos?.[0] ?? null;
}

function getTravelRadius(profile: ListingProfileApi): number | null {
  return isCreatorProfileItemApi(profile)
    ? (profile.travelRadius ?? null)
    : null;
}

function normalizeGender(
  raw: string | null | undefined,
): "male" | "female" | "other" {
  const g = (raw ?? "").toLowerCase();
  if (g === "male" || g === "female") return g;
  return "other";
}

function minPackagePrice(
  packages: Array<{ priceAmount: string }> | undefined,
): number {
  if (!packages?.length) return 0;
  let min: number | null = null;
  for (const p of packages) {
    const n = Number.parseFloat(p.priceAmount);
    if (Number.isNaN(n)) continue;
    min = min === null || n < min ? n : min;
  }
  return min ?? 0;
}

/** Fastest delivery across a creator's packages — shown as the headline promise
 *  so it stays consistent with a "within N days" filter (which matches a creator
 *  who has any package delivering that fast). */
function minDeliveryDays(
  packages: Array<{ deliveryDays?: number }> | undefined,
): number {
  if (!packages?.length) return 5;
  let min: number | null = null;
  for (const p of packages) {
    const n = p.deliveryDays;
    if (typeof n !== "number" || Number.isNaN(n)) continue;
    min = min === null || n < min ? n : min;
  }
  return min ?? 5;
}

function parseRating(value: string | number | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (!value) return 0;
  const rating = Number.parseFloat(value);
  return Number.isFinite(rating) ? rating : 0;
}

function buildTags(profile: ListingProfileApi): string[] {
  return getContentCategoryLabels(profile);
}

export function mapProfileToListingCreator(
  profile: ListingProfileApi,
): Creator {
  const categoryNames = getProfileCategories(profile);
  const category = categoryNames[0] ?? "General";
  const categories = categoryNames.length > 0 ? categoryNames : [category];
  const travelRadius = getTravelRadius(profile);

  const thumb = trimString(profile.profileImageUrl);
  const thumbnail =
    thumb && (thumb.startsWith("http://") || thumb.startsWith("https://"))
      ? thumb
      : "";
  const firstPortfolioVideo = getFirstPortfolioVideo(profile);
  const introVideoUrl = trimString(profile.introVideoUrl);
  // Prefer the server-generated card preview (faststart + downscaled) when it
  // exists; fall back to the raw intro / first portfolio video until the
  // rendition has been produced (or on older records).
  const serverPreviewVideoUrl = trimString(profile.previewVideoUrl);
  const previewVideoUrl =
    serverPreviewVideoUrl ||
    introVideoUrl ||
    trimString(firstPortfolioVideo?.videoUrl) ||
    null;
  const previewVideoThumbnail =
    trimString(firstPortfolioVideo?.thumbnailUrl) || null;

  return {
    id: profile.id,
    name: getProfileName(profile),
    location: trimString(profile.city) || "Location not set",
    rating: parseRating(profile.avgRating),
    reviewCount: profile.reviewCount ?? 0,
    startingPrice: Math.round(minPackagePrice(profile.packages)),
    ordersCompleted: profile.completedOrders ?? 0,
    savedCount: getSavedCount(profile),
    collaborationCount: profile.collaborationCount ?? 0,
    thumbnail,
    previewVideoUrl,
    introVideoUrl: introVideoUrl || null,
    previewVideoThumbnail,
    tags: buildTags(profile),
    available: profile.available !== false,
    unavailableFrom: profile.unavailableFrom ?? null,
    unavailableTo: profile.unavailableTo ?? null,
    firstOrderFree: profile.firstOrderFree ?? false,
    firstOrderFreeEligible: profile.firstOrderFreeEligible ?? false,
    onLocationShoot:
      ("onLocationShootAvailable" in profile &&
        profile.onLocationShootAvailable) ||
      false,
    storeVisit: profile.onLocationAvailable ?? false,
    travelAvailable:
      (travelRadius != null && travelRadius > 0) ||
      (profile.onLocationAvailable ?? false),
    gender: normalizeGender(profile.gender),
    category,
    categories,
    languages: getProfileLanguages(profile),
    deliveryDays: minDeliveryDays(
      profile.packages as Array<{ deliveryDays?: number }> | undefined,
    ),
    basicEditing: (() => {
      const firstPkg = profile.packages?.[0] as
        | {
            basicEditing?: boolean;
            deliverables?: string[];
          }
        | undefined;
      if (!firstPkg) return true;
      if (typeof firstPkg.basicEditing === "boolean")
        return firstPkg.basicEditing;
      if (Array.isArray(firstPkg.deliverables)) {
        return firstPkg.deliverables.includes("Basic editing");
      }
      return true;
    })(),
  };
}

const PACKAGE_TIERS: Package["tier"][] = ["basic", "standard", "premium"];

function mapApiPackages(
  packages: CreatorProfileItemApi["packages"] | undefined,
): Package[] {
  if (!packages?.length) return [];
  const sorted = [...packages].sort(
    (a, b) =>
      Number.parseFloat(a.priceAmount) - Number.parseFloat(b.priceAmount),
  );
  return sorted.map((p, index) => ({
    id: p.id,
    tier: PACKAGE_TIERS[Math.min(index, PACKAGE_TIERS.length - 1)]!,
    label: p.name,
    price: Math.round(Number.parseFloat(p.priceAmount)) || 0,
    deliveryDays: p.deliveryDays,
    revisions: p.maxRevisions,
    features:
      p.deliverables.length > 0 ? p.deliverables : ["See package details"],
    videoLengthSeconds: p.videoLengthSeconds,
  }));
}

function mapApiAddOns(
  addOns: CreatorProfileItemApi["addOns"] | undefined,
): CreatorProfile["addOns"] {
  if (!addOns?.length) return [];
  return addOns.map((addOn) => ({
    id: addOn.id,
    label: addOn.name,
    price: Math.round(Number.parseFloat(addOn.priceAmount)) || 0,
  }));
}

export function mapProfileItemToCreatorProfile(
  profile: CreatorProfileItemApi,
): CreatorProfile {
  const base = mapProfileToListingCreator(profile);
  return {
    ...base,
    bio: profile.bio?.trim() || "No bio yet.",
    languages: getProfileLanguages(profile),
    profileLanguages: (profile.profileLanguages ?? []).map((lang) => ({
      label: lang.label,
    })),
    personaTags: (profile.personaTags ?? []).map((t) => t.tag),
    restrictions: (profile.restrictions ?? []).map((r) => r.restriction),
    travelRadiusKm:
      profile.travelRadius != null && !Number.isNaN(profile.travelRadius)
        ? profile.travelRadius
        : null,
    facetSelections: profile.facetSelections ?? [],
    packages: mapApiPackages(profile.packages),
    addOns: mapApiAddOns(profile.addOns),
    reviews: [],
    // A sample with no audioUrl is unplayable, so it is no sample at all --
    // drop it here rather than make every consumer re-check.
    voiceSample: profile.voiceSample?.audioUrl
      ? {
          languageSlug: profile.voiceSample.languageSlug,
          languageLabel: profile.voiceSample.languageLabel,
          scriptText: profile.voiceSample.scriptText,
          audioUrl: profile.voiceSample.audioUrl,
          durationMs: profile.voiceSample.durationMs ?? null,
        }
      : null,
  };
}
