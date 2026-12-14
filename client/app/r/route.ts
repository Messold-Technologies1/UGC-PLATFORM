import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";

/**
 * Notification click redirect.
 *
 * Every notification button points here (`/r?t=<signed-token>`). We record the
 * click server-side (best-effort — never block the user on it), then forward to
 * the same-origin destination the token carries. The destination keeps its UTM
 * query, so conversion attribution still works; this route only adds "who
 * clicked".
 *
 * Security: the redirect target is always resolved against our own origin and
 * verified same-origin, so a tampered token can never point the redirect
 * off-site. The click is only *logged* when the API confirms the token's
 * signature.
 */
export const dynamic = "force-dynamic";

/** Decode the forward path from the token for the redirect fallback (not trusted for logging). */
function decodePath(token: string): string | null {
  const dot = token.indexOf(".");
  const body = dot > 0 ? token.slice(0, dot) : token;
  try {
    const json = Buffer.from(
      body.replace(/-/g, "+").replace(/_/g, "/"),
      "base64",
    ).toString("utf8");
    const parsed = JSON.parse(json) as { p?: unknown };
    return typeof parsed.p === "string" ? parsed.p : null;
  } catch {
    return null;
  }
}

/** Resolve a same-origin URL from a relative path; anything off-origin falls back to home. */
function safeRedirectUrl(origin: string, path: string | null): string {
  if (!path) return `${origin}/`;
  const cleaned = path.replace(/^\/+/, "");
  try {
    const u = new URL(cleaned, `${origin}/`);
    return u.origin === origin ? u.toString() : `${origin}/`;
  } catch {
    return `${origin}/`;
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const token = req.nextUrl.searchParams.get("t") ?? "";
  const origin = req.nextUrl.origin;

  let verifiedPath: string | null = null;
  if (token) {
    try {
      const res = await fetch(`${env.apiUrl}/api/notifications/clicks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
        signal: AbortSignal.timeout(2500),
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as {
          path?: unknown;
        } | null;
        if (data && typeof data.path === "string") verifiedPath = data.path;
      }
    } catch {
      // API slow or down — fall back to the locally-decoded path so the click
      // still lands the user where they meant to go.
    }
  }

  const path = verifiedPath ?? decodePath(token);
  return NextResponse.redirect(safeRedirectUrl(origin, path), 302);
}
