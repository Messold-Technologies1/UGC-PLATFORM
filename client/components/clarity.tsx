"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Clarity from "@microsoft/clarity";
import { env } from "@/lib/env";
import { identifyClarityUser } from "@/lib/clarity";
import { useMeQuery } from "@/features/auth/hooks/use-me-query";

function shouldSyncClarityUser(pathname: string | null): boolean {
  if (!pathname) return true;
  if (pathname === "/login" || pathname === "/signup" || pathname === "/register")
    return false;
  if (pathname === "/admin/login") return false;
  if (pathname.startsWith("/register/")) return false;
  if (pathname.startsWith("/onboarding/")) return false;
  if (pathname.startsWith("/auth/")) return false;
  return true;
}

/**
 * Initializes the Microsoft Clarity SDK once on the client. No-op when
 * NEXT_PUBLIC_CLARITY_PROJECT_ID is empty (the kill switch). Mounted in
 * `app/layout.tsx` alongside the other analytics loaders.
 */
export function ClarityInit() {
  useEffect(() => {
    if (!env.clarityProjectId) return;
    try {
      Clarity.init(env.clarityProjectId);
    } catch {
      // Ignore init failures (e.g. blocked by an ad blocker).
    }
  }, []);

  return null;
}

/**
 * Links Clarity sessions to the signed-in user via a stable, non-PII id.
 * Re-runs whenever the authenticated user changes (login, OAuth, reload).
 * No-op when Clarity is disabled or no user is present.
 */
export function ClarityUserSync() {
  const pathname = usePathname();
  const { data: user } = useMeQuery({
    enabled: shouldSyncClarityUser(pathname),
  });

  useEffect(() => {
    if (!user?.id) return;
    identifyClarityUser(user.id, user.primaryRole);
  }, [user?.id, user?.primaryRole]);

  return null;
}
