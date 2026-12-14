/**
 * Campaign (UTM) attribution, captured in the buyer's browser.
 *
 * When someone lands from a tagged link — a notification message, an ad, a
 * social post — we read the `utm_*` params and store them in a cookie. At
 * checkout the stored values are sent with the order (see create-checkout), so
 * the admin can see what drove a sale. Last-touch: the newest tagged link an
 * order could be attributed to wins. Same-browser only, like the Meta cookies.
 */

const UTM_COOKIE = "gc_utm";
/** Attribution window: a click counts toward an order placed within 30 days. */
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** Matches the server DTO's MaxLength, so an over-long value can't 422 checkout. */
const MAX_VALUE_LENGTH = 255;

export type UtmAttribution = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
};

/** Read a single cookie value in the browser, or undefined. */
function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(
    new RegExp(`(?:^|; )${name.replace(/[.$?*|{}()[\]\\/+^]/g, "\\$&")}=([^;]*)`),
  );
  return match ? decodeURIComponent(match[1]) : undefined;
}

function clean(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, MAX_VALUE_LENGTH) : undefined;
}

/**
 * Read the UTM params from the current URL and, if any are present, store them
 * (last-touch, 30-day). A URL with no UTM params leaves any earlier touch in
 * place — the buyer may navigate on before checking out.
 */
export function captureUtmFromLocation(): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const value: UtmAttribution = {};
  const source = clean(params.get("utm_source"));
  const medium = clean(params.get("utm_medium"));
  const campaign = clean(params.get("utm_campaign"));
  if (source) value.utmSource = source;
  if (medium) value.utmMedium = medium;
  if (campaign) value.utmCampaign = campaign;
  if (!value.utmSource && !value.utmMedium && !value.utmCampaign) return;
  try {
    const encoded = encodeURIComponent(JSON.stringify(value));
    document.cookie = `${UTM_COOKIE}=${encoded}; path=/; max-age=${MAX_AGE_SECONDS}; SameSite=Lax`;
  } catch {
    // Storage blocked (private mode, no cookies): attribution is best-effort.
  }
}

/** The stored UTM attribution, if any, to send at checkout. */
export function getUtmAttribution(): UtmAttribution {
  const raw = readCookie(UTM_COOKIE);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as UtmAttribution;
    return {
      utmSource: clean(parsed.utmSource ?? null),
      utmMedium: clean(parsed.utmMedium ?? null),
      utmCampaign: clean(parsed.utmCampaign ?? null),
    };
  } catch {
    return {};
  }
}
