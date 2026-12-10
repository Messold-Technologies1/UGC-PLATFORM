import { NextResponse } from "next/server";

import {
  renderCollabCard,
  type CollabCardData,
} from "@/features/creators/lib/collab-card/render-collab-card";
import { creatorPublicProfileDisplayUrlForProfile } from "@/features/creators/lib/creator-public-profile-url";
import type { CreatorProfileItemApi } from "@/features/creators/api/types";
import { ENDPOINTS } from "@/lib/endpoints";
import { env } from "@/lib/env";
import { fetchWithOptionalSessionRefresh } from "@/lib/server-auth-fetch";

/**
 * The signed-in creator's collab card, as a PNG.
 *
 * Owner-scoped on purpose. Creators are anonymous on GoCollab by default — the
 * public profile leads with the niche and only shows a real name once an admin
 * has revealed it. A card keyed by slug would hand anyone that creator's name
 * and face from a URL, which is the thing the anonymity is there to prevent.
 * Reading the session instead means the only person who can generate a card is
 * the one whose name is on it, and sharing it stays their decision.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let profile: CreatorProfileItemApi;
  try {
    const res = await fetchWithOptionalSessionRefresh(
      `${env.apiUrl}${ENDPOINTS.CREATORS.PROFILE_ME}`,
    );
    if (!res.ok) {
      return NextResponse.json(
        { error: "Not signed in as a creator" },
        { status: res.status === 401 || res.status === 403 ? 401 : 502 },
      );
    }
    profile = (await res.json()) as CreatorProfileItemApi;
  } catch {
    return NextResponse.json({ error: "Profile unavailable" }, { status: 502 });
  }

  const profileUrl = creatorPublicProfileDisplayUrlForProfile(profile);
  if (!profileUrl) {
    // No public slug yet means no link to put on the card, and a card whose
    // whole point is the link is worth nothing without one.
    return NextResponse.json(
      { error: "Profile has no public link yet" },
      { status: 409 },
    );
  }

  const niche = profile.facetSelections
    ?.filter((facet) => facet.dimension === "CONTENT_CATEGORY")
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0]?.label;

  // The API sends avgRating as a decimal string, not a number.
  const rating = profile.avgRating ? Number(profile.avgRating) : null;

  const data: CollabCardData = {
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

  const image = await renderCollabCard(data);

  const headers = new Headers(image.headers);

  if (new URL(request.url).searchParams.has("download")) {
    // The file the creator keeps. Never cached: someone who changes their
    // photo and downloads again must not be handed yesterday's card.
    headers.set("cache-control", "no-store");
    headers.set(
      "content-disposition",
      'attachment; filename="gocollab-collab-card.png"',
    );
  } else {
    // The inline preview. Rendering is Satori plus a photo re-encode, so a
    // short private cache keeps moving around the dashboard from paying for
    // it on every visit; it is still short enough that an edit shows up.
    headers.set("cache-control", "private, max-age=300");
  }

  return new Response(image.body, { status: image.status, headers });
}
