import { NextResponse } from "next/server";

import {
  COLLAB_CARD_TOKEN_PARAM,
  collabCardCacheToken,
  collabCardDataFromProfile,
} from "@/features/creators/lib/collab-card/collab-card-data";
import { renderCollabCard } from "@/features/creators/lib/collab-card/render-collab-card";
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

  const data = collabCardDataFromProfile(profile);
  if (!data) {
    // No public slug yet means no link to put on the card, and a card whose
    // whole point is the link is worth nothing without one.
    return NextResponse.json(
      { error: "Profile has no public link yet" },
      { status: 409 },
    );
  }

  const params = new URL(request.url).searchParams;
  const image = await renderCollabCard(data);

  const headers = new Headers(image.headers);

  if (params.has("download")) {
    // The file the creator keeps. Never cached: someone who changes their
    // photo and downloads again must not be handed yesterday's card.
    headers.set("cache-control", "no-store");
    headers.set(
      "content-disposition",
      'attachment; filename="gocollab-collab-card.png"',
    );
  } else if (
    params.get(COLLAB_CARD_TOKEN_PARAM) === collabCardCacheToken(data)
  ) {
    // The inline preview, requested at the URL for exactly this card. Drawing
    // it is Satori plus a photo re-encode, and the result cannot change while
    // the token holds — anything that would change it changes the token, and
    // with it the URL. So cache it for as long as a browser will: a creator
    // who has already seen their card never pays to draw it again, and an
    // edit still shows up on the next page load rather than when a timer
    // happens to run out. Stays `private`: the card carries a name and a face,
    // and the response is tied to the session that asked for it.
    headers.set("cache-control", "private, max-age=31536000, immutable");
  } else {
    // No token, or one from a card that has since changed. The URL says
    // nothing about what is behind it, so it only gets a cache long enough to
    // absorb a double render — the page will ask again under the right token.
    headers.set("cache-control", "private, max-age=60");
  }

  return new Response(image.body, { status: image.status, headers });
}
