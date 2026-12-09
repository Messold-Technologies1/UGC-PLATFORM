// Relative, not the `@/` alias, on purpose. The server test suite
// (server/src/auth/client-workspace-routing.spec.ts) imports this file
// across the package boundary by path, and its Jest config defines no
// moduleNameMapper — an `@/` import here fails to resolve there.
import { SITE_URL } from "../config/site";

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * WhatsApp's wa.me links take digits only: country code first, no `+`, no
 * spaces, no dashes. Normalizing here means whoever sets the env var can paste
 * the number however they have it — "+91 98765 43210", "0091-98765-43210" —
 * and the link still works.
 *
 * A leading `00` is the other way of writing `+`, so it is dropped too.
 * Anything left that is not a plausible international number (7-15 digits, as
 * E.164 allows) is treated as unset rather than shipped as a broken link.
 */
function normalizeWhatsappNumber(raw: string | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "").replace(/^00/, "");
  return digits.length >= 7 && digits.length <= 15 ? digits : "";
}

function normalizeCookieDomain(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  return trimmed.startsWith(".") ? trimmed : `.${trimmed}`;
}

export type CreatorOnboardingMode = "approval_first" | "profile_first";

function readCreatorOnboardingMode(): CreatorOnboardingMode {
  const raw =
    process.env.NEXT_PUBLIC_CREATOR_ONBOARDING_MODE ??
    process.env.CREATOR_ONBOARDING_MODE;
  return raw === "profile_first" ? "profile_first" : "approval_first";
}

/**
 * Phone OTP master switch, default on. 'false' drops the OTP step from signup
 * and the profile screens: the number is typed and saved directly.
 *
 * This only controls the UI. The server's own PHONE_OTP_ENABLED is what
 * actually enforces it, so the two must be set together — a client that still
 * shows the OTP step against a server with it switched off will get 503s from
 * the send endpoint.
 */
function readPhoneOtpEnabled(): boolean {
  const raw =
    process.env.NEXT_PUBLIC_PHONE_OTP_ENABLED ?? process.env.PHONE_OTP_ENABLED;
  return raw !== "false";
}

const apiUrl = normalizeBaseUrl(
  process.env.API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:4000",
);

export const env = {
  apiUrl,
  phoneOtpEnabled: readPhoneOtpEnabled(),
  // Shareable links (a creator's public profile URL) must be the real site
  // even when built locally, so this is the canonical origin, not a guess.
  siteUrl: SITE_URL,
  authCookieName: process.env.AUTH_COOKIE_NAME || "accessToken",
  refreshCookieName: process.env.REFRESH_COOKIE_NAME || "refreshToken",
  socketUrl: normalizeBaseUrl(
    process.env.NEXT_PUBLIC_SOCKET_URL ||
      process.env.API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:4000",
  ),
  cookieDomain: normalizeCookieDomain(
    process.env.COOKIE_DOMAIN || process.env.NEXT_PUBLIC_COOKIE_DOMAIN,
  ),
  /**
   * Meta (Facebook) Pixel ID. When empty the base pixel never loads and every
   * browser tracking call becomes a silent no-op — the client-side kill switch
   * for Meta tracking. Set NEXT_PUBLIC_META_PIXEL_ID to enable.
   */
  metaPixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || "",
  /**
   * Meta (Facebook) Pixel ID for the *brand* dataset. Brand signup events are
   * reported here instead of {@link env.metaPixelId} so brand and creator ad
   * campaigns optimize on their own dataset. When empty, brand events fall
   * back to the main pixel (the behaviour before the split).
   * Set NEXT_PUBLIC_META_BRAND_PIXEL_ID to enable.
   */
  metaBrandPixelId: process.env.NEXT_PUBLIC_META_BRAND_PIXEL_ID?.trim() || "",
  /**
   * Microsoft Clarity project ID. When empty the Clarity SDK never initializes
   * and every clarity call becomes a silent no-op — the client-side kill switch
   * for Clarity. Set NEXT_PUBLIC_CLARITY_PROJECT_ID in client/.env.production
   * to enable: it is compiled in at build time, not read on the instance.
   */
  clarityProjectId: process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID?.trim() || "",
  /**
   * WhatsApp number the creator growth banner's CTA opens a chat with.
   *
   * Read through a getter, and read server-side, so it is a RUNTIME value: set
   * GOCOLLAB_TEAM_WHATSAPP_NUMBER in /etc/gocollab/client.env and restart the
   * service — no rebuild. NEXT_PUBLIC_GOCOLLAB_TEAM_WHATSAPP_NUMBER is also
   * accepted for local .env files, but that one is compiled in at build time
   * like every other NEXT_PUBLIC_ var, so changing it needs a new build.
   *
   * Empty is the kill switch: the banner renders nothing. A "Connect with the
   * GoCollab Team" button that opens WhatsApp with no recipient is worse than
   * no banner.
   */
  get gocollabTeamWhatsappNumber(): string {
    return normalizeWhatsappNumber(
      process.env.GOCOLLAB_TEAM_WHATSAPP_NUMBER ??
        process.env.NEXT_PUBLIC_GOCOLLAB_TEAM_WHATSAPP_NUMBER,
    );
  },
  get creatorOnboardingMode(): CreatorOnboardingMode {
    return readCreatorOnboardingMode();
  },
} as const;

/** Absolute API URL for paths like `/api/auth/login` (OAuth redirects, etc.). */
export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${apiUrl}${normalizedPath}`;
}
