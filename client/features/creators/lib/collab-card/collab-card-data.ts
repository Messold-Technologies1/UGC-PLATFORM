import type { CreatorProfileItemApi } from "@/features/creators/api/types";
import { creatorPublicProfileDisplayUrlForProfile } from "@/features/creators/lib/creator-public-profile-url";

import type { CollabCardData } from "./render-collab-card";

/**
 * Bump whenever the card's artwork changes.
 *
 * It is mixed into the cache token below, so a redesign lands on creators who
 * are still holding a year-long cached copy of the old one.
 */
export const COLLAB_CARD_VERSION = "1";

/**
 * Build the card's inputs from a creator profile.
 *
 * Shared by the route that draws the card and the page that embeds it, so the
 * two can never disagree about what the current card contains — which is what
 * makes the cache token below trustworthy. Returns null when the creator has
 * no public link yet: the card is a way to hand that link out, so there is no
 * card to draw without one.
 */
export function collabCardDataFromProfile(
  profile: CreatorProfileItemApi,
): CollabCardData | null {
  const profileUrl = creatorPublicProfileDisplayUrlForProfile(profile);
  if (!profileUrl) return null;

  const niche = profile.facetSelections
    ?.filter((facet) => facet.dimension === "CONTENT_CATEGORY")
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0]?.label;

  // The API sends avgRating as a decimal string, not a number.
  const rating = profile.avgRating ? Number(profile.avgRating) : null;

  return {
    name: profile.displayName,
    profileUrl,
    photoUrl: profile.profileImageUrl,
    completedOrders: profile.completedOrders,
    rating: Number.isFinite(rating) ? rating : null,
    reviewCount: profile.reviewCount,
    city: profile.city,
    languages: (profile.profileLanguages ?? []).map((item) => item.label),
    niche,
  };
}

/** FNV-1a. Not a security hash — just a short, stable key, and it runs in the
 * browser, where `node:crypto` does not. */
function hash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * A short token that changes whenever the card would look different.
 *
 * The preview URL carries it, which is what lets the card be cached hard
 * instead of briefly: the bytes behind a given token never change, so a new
 * photo or a delivered order produces a new URL and shows up at once, while
 * an unchanged card is never fetched twice. It also keeps two creators who
 * share a browser from ever seeing each other's cached card.
 */
export function collabCardCacheToken(data: CollabCardData): string {
  return hash(
    [
      COLLAB_CARD_VERSION,
      data.name,
      data.profileUrl,
      data.photoUrl ?? "",
      data.completedOrders ?? "",
      data.rating ?? "",
      data.reviewCount ?? "",
      data.city ?? "",
      (data.languages ?? []).join("|"),
      data.niche ?? "",
    ].join("\u0000"),
  );
}

/** Query parameter the preview URL carries its cache token in. */
export const COLLAB_CARD_TOKEN_PARAM = "v";
