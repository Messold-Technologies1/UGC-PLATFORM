import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  // Self-hosted on EC2 behind nginx, not on Vercel. `standalone` emits
  // .next/standalone with only the packages actually reached at runtime, so a
  // deploy ships tens of MB instead of the whole node_modules tree.
  // Note: `public/` and `.next/static/` are deliberately NOT copied in by Next
  // (they are meant to be served from a CDN), so the deploy has to copy them
  // alongside — without that the site renders with no CSS and no images.
  output: 'standalone',
  // The collab card is drawn by Satori in a route handler, which needs the
  // font and logo files as bytes at request time. Nothing imports them as
  // modules, so tracing cannot see them and they never reach the standalone
  // bundle — the route then 500s in production while working under
  // `next start`, which still has the source tree beside it. Listing them
  // here copies them into the release at the same project-relative path the
  // route reads from `process.cwd()`.
  outputFileTracingIncludes: {
    "/api/creator/collab-card": [
      "./features/creators/lib/collab-card/fonts/*.ttf",
      "./features/creators/lib/collab-card/brand-logo-wordmark.png",
    ],
  },
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    optimizePackageImports: ["lucide-react", "radix-ui"],
  },
  images: {
    // Bypass Vercel Image Optimization (avoids OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED)
    unoptimized: true,
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
  async rewrites() {
    // BFF proxy: browser calls go to the frontend's own origin (`/api/*`) and
    // are proxied to the backend here. This makes the auth cookie first-party,
    // so login/signup work inside in-app browsers (Instagram/Facebook) and
    // under Safari ITP, where cross-site cookies are blocked. Next's own
    // route handlers (e.g. `/api/internal/*`) still win via afterFiles order.
    const apiBase = (
      process.env.API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:4000"
    ).replace(/\/$/, "");

    return [
      {
        source: "/favicon.ico",
        destination: "/logo.png",
      },
      ...(apiBase
        ? [
            {
              source: "/api/:path*",
              destination: `${apiBase}/api/:path*`,
            },
          ]
        : []),
    ];
  },
  async redirects() {
    return [
      {
        source: "/brand/orders/:orderId/brief",
        destination: "/brand/orders/:orderId",
        permanent: true,
      },
      {
        // Renamed to match what it actually reports on. Kept so a bookmark
        // from the day it shipped under the old name still lands.
        source: "/admin/search-insights",
        destination: "/admin/filter-insights",
        permanent: true,
      },
      {
        source: "/register/creator",
        destination: "/register",
        permanent: true,
      },
      {
        source: "/register/brand/complete",
        destination: "/onboarding/brand",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(self), geolocation=()",
          },
        ],
      },
      {
        // The public-page design picker embeds this preview in an iframe so a
        // creator can try a template before applying it. The global DENY above
        // blocks framing outright — including same-origin — so this one route
        // relaxes to SAMEORIGIN. It stays behind the creator auth middleware
        // and only ever renders the creator's own already-public profile, so
        // the window this opens is same-origin framing of public content.
        // Listed after the catch-all: for a repeated key, the later rule wins.
        source: "/creator/public-page-preview",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: "messold-technologies",
  project: "gocollab-client",

  // Keep the build output quiet except in CI.
  silent: !process.env.CI,

  // Source map upload is deliberately off, so stack traces from the browser
  // bundle arrive minified. Turning it on means setting SENTRY_AUTH_TOKEN in
  // the build environment and dropping this flag.
  sourcemaps: { disable: true },
});
