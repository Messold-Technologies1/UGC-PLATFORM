// Relative, not the `@/` alias, on purpose. The server test suite
// (server/src/auth/client-workspace-routing.spec.ts) imports this file
// across the package boundary by path, and its Jest config defines no
// moduleNameMapper — an `@/` import here fails to resolve there.
import { SITE_URL } from "../config/site";

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/$/, "");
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
   * for Clarity. Set NEXT_PUBLIC_CLARITY_PROJECT_ID to enable; in production
   * it comes from the repository secret of that name, not from .env.production.
   */
  clarityProjectId: process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID?.trim() || "",
  get creatorOnboardingMode(): CreatorOnboardingMode {
    return readCreatorOnboardingMode();
  },
} as const;

/** Absolute API URL for paths like `/api/auth/login` (OAuth redirects, etc.). */
export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${apiUrl}${normalizedPath}`;
}
