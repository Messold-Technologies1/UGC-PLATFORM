import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { buildLoginHref } from "@/features/auth/lib/login-redirect";
import { env } from "@/lib/env";
import { ENDPOINTS } from "@/lib/endpoints";

/**
 * Thrown when the auth API can't be reached (network error / 5xx) rather than
 * returning a definitive authenticated/unauthenticated answer. Guards throw this
 * instead of redirecting to login so a transient API blip does NOT sign a
 * creator out — the nearest error boundary renders a "try again" instead, and
 * the still-valid session cookies survive the retry.
 */
export class WorkspaceUnavailableError extends Error {
  constructor() {
    super("WORKSPACE_TEMPORARILY_UNAVAILABLE");
    this.name = "WorkspaceUnavailableError";
  }
}

type ServerWorkspaceRole = "CREATOR" | "BRAND" | "ADMIN" | "AGENCY";

export type ServerAuthUser = {
  id: string;
  email: string;
  roles?: ServerWorkspaceRole[];
  primaryRole?: ServerWorkspaceRole | null;
  /**
   * Creator onboarding state, as `/auth/me` returns it for a creator. Read by
   * resolveLandingWorkspacePath, which has to know whether a creator may be
   * sent to the orders page or still owes a profile.
   */
  creatorApprovalStatus?: string | null;
  creatorProfileComplete?: boolean;
};

type MeResponse = {
  user?: ServerAuthUser | null;
};

type ServerAuthUserState = {
  user: ServerAuthUser | null;
  status: "authenticated" | "unauthenticated" | "unavailable";
};

function normalizeInternalPath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) {
    return "/";
  }
  return path;
}

function sessionRestoreHref(callbackPath: string, fallbackPath: string): string {
  const params = new URLSearchParams({
    callbackUrl: normalizeInternalPath(callbackPath),
    fallbackUrl: normalizeInternalPath(fallbackPath),
  });

  return `/auth/session-restore?${params.toString()}`;
}

export async function redirectToSessionRestoreIfPossible(
  callbackPath: string,
  fallbackPath: string,
) {
  const cookieStore = await cookies();
  const hasRefreshToken = !!cookieStore.get(env.refreshCookieName)?.value;

  if (hasRefreshToken) {
    redirect(sessionRestoreHref(callbackPath, fallbackPath));
  }
}

/**
 * Cold visit to `/` with an expired access cookie but a live refresh cookie.
 * Restore once, then send the user straight to their workspace (not back to `/`).
 * Failed restore lands on `/?noRestore=1` so we cannot loop.
 */
export async function redirectToHomeSessionRestoreIfPossible() {
  const cookieStore = await cookies();
  const hasRefreshToken = !!cookieStore.get(env.refreshCookieName)?.value;
  if (!hasRefreshToken) return;

  const params = new URLSearchParams({
    resumeHome: "1",
    fallbackUrl: "/?noRestore=1",
  });
  redirect(`/auth/session-restore?${params.toString()}`);
}

/**
 * Memoized for the lifetime of a single server request (React `cache`). A page
 * render commonly hits a guard in the segment template AND an auth-aware loader;
 * without this they would each fire a separate `/auth/me` round-trip. The memo
 * collapses them into one request-scoped fetch and never leaks across requests.
 */
export const fetchServerAuthUserState = cache(
  async function fetchServerAuthUserState(): Promise<ServerAuthUserState> {
  try {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore
      .getAll()
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");

    // Auth identity is per-request and must never be cached. Next.js's fetch
    // Data Cache keys on URL + options but NOT on the Cookie header, so a cached
    // `revalidate` response would (a) leak one user's identity to another and
    // (b) keep returning a stale 401 for up to 60s after a token refresh —
    // bouncing the viewer through /auth/session-restore in a loop, which is the
    // "pages keep loading" symptom creators hit when their 15m access token
    // expires. `no-store` guarantees a fresh check on every navigation.
    const res = await fetch(`${env.apiUrl}${ENDPOINTS.AUTH.ME}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        user: null,
        status:
          res.status === 401 || res.status === 403
            ? "unauthenticated"
            : "unavailable",
      };
    }

    const data = (await res.json()) as MeResponse;
    return {
      user: data.user ?? null,
      status: data.user ? "authenticated" : "unauthenticated",
    };
  } catch {
    return {
      user: null,
      status: "unavailable",
    };
  }
  },
);

export async function fetchServerAuthUser(): Promise<ServerAuthUser | null> {
  const result = await fetchServerAuthUserState();
  return result.user;
}

export async function requireAuthenticatedUser(callbackPath: string) {
  const auth = await fetchServerAuthUserState();
  const user = auth.user;
  if (!user) {
    if (auth.status === "unavailable") {
      throw new WorkspaceUnavailableError();
    }
    if (auth.status === "unauthenticated") {
      await redirectToSessionRestoreIfPossible(
        callbackPath,
        buildLoginHref(callbackPath),
      );
    }
    redirect(buildLoginHref(callbackPath));
  }
}

function workspacePathForRole(role: ServerWorkspaceRole): string {
  if (role === "ADMIN") return "/admin";
  if (role === "AGENCY") return "/agency/creators";
  if (role === "BRAND") return "/brand/creators";
  return "/creator/orders";
}

function canAccessWorkspaceRole(
  user: ServerAuthUser,
  role: ServerWorkspaceRole,
): boolean {
  if (role === "BRAND") {
    const hasBrandAccess =
      (user.roles?.includes("BRAND") || user.roles?.includes("AGENCY")) ?? false;
    if (!hasBrandAccess) return false;
    return true;
  }

  return user.roles?.includes(role) ?? false;
}

function fallbackWorkspacePath(user: ServerAuthUser): string {
  const rolePriority: Array<ServerWorkspaceRole | null | undefined> = [
    "ADMIN",
    user.primaryRole,
    "BRAND",
    "CREATOR",
  ];

  for (const role of rolePriority) {
    if (role && canAccessWorkspaceRole(user, role)) {
      return workspacePathForRole(role);
    }
  }

  return "/";
}

async function requireWorkspaceRole(
  callbackPath: string,
  role: ServerWorkspaceRole,
) {
  const auth = await fetchServerAuthUserState();
  const user = auth.user;
  if (!user) {
    if (auth.status === "unavailable") {
      throw new WorkspaceUnavailableError();
    }
    if (auth.status === "unauthenticated") {
      await redirectToSessionRestoreIfPossible(
        callbackPath,
        buildLoginHref(callbackPath),
      );
    }
    redirect(buildLoginHref(callbackPath));
  }

  if (!canAccessWorkspaceRole(user, role)) {
    redirect(fallbackWorkspacePath(user));
  }

  return user;
}

export async function requireAdminWorkspace(callbackPath: string) {
  return requireWorkspaceRole(callbackPath, "ADMIN");
}

export async function requireBrandWorkspace(callbackPath: string) {
  return requireWorkspaceRole(callbackPath, "BRAND");
}

export async function requireCreatorWorkspace(callbackPath: string) {
  return requireWorkspaceRole(callbackPath, "CREATOR");
}
