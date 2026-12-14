/**
 * Read the `gc_utm` attribution cookie set on landing (see the landing-page
 * capture that writes it as JSON, 30-day, SameSite=Lax).
 *
 * Small, self-contained reader shared by the conversion points that attribute
 * a sign-up or completion (creator go-live, brand registration); the checkout
 * path has its own reader in `@/lib/attribution`. All agree on the cookie name
 * and shape.
 *
 * Returns only the keys that are actually set, so callers can spread it
 * straight into a request body without planting empty strings.
 */
export type UtmAttribution = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
};

export function readUtmCookie(): UtmAttribution {
  if (typeof document === "undefined") return {};
  try {
    const match = document.cookie
      .split("; ")
      .find((row) => row.startsWith("gc_utm="));
    if (!match) return {};
    const raw = decodeURIComponent(match.slice("gc_utm=".length));
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const pick = (v: unknown): string | undefined => {
      if (typeof v !== "string") return undefined;
      const t = v.trim();
      return t ? t.slice(0, 255) : undefined;
    };
    const out: UtmAttribution = {};
    const source = pick(parsed.utmSource);
    const medium = pick(parsed.utmMedium);
    const campaign = pick(parsed.utmCampaign);
    if (source) out.utmSource = source;
    if (medium) out.utmMedium = medium;
    if (campaign) out.utmCampaign = campaign;
    return out;
  } catch {
    return {};
  }
}
