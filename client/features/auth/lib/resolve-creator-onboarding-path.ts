import type { AuthUser } from "@/features/auth/hooks/use-me-query";
import { getCreatorOnboardingMode } from "./creator-onboarding-mode";

function isCreatorWorkspaceUser(user: AuthUser): boolean {
  return user.primaryRole === "CREATOR" || user.roles.includes("CREATOR");
}

function callbackTargetsCreatorWorkspace(callbackUrl?: string | null): boolean {
  if (!callbackUrl?.trim()) return false;
  const path = callbackUrl.split("?")[0] ?? callbackUrl;
  return path.startsWith("/creator");
}

/**
 * Creator onboarding redirects only apply when the user is entering the creator
 * workspace — not merely because they also have a creator profile while their
 * primary role is brand (or another workspace).
 */
export function shouldApplyCreatorOnboarding(
  user: AuthUser,
  callbackUrl?: string | null,
): boolean {
  if (!isCreatorWorkspaceUser(user)) {
    return false;
  }
  if (user.primaryRole === "CREATOR") {
    return true;
  }
  return callbackTargetsCreatorWorkspace(callbackUrl);
}

/**
 * Returns a creator onboarding redirect path, or null when the user may proceed
 * to the normal workspace.
 */
export function resolveCreatorOnboardingPath(
  user: AuthUser,
  callbackUrl?: string | null,
): string | null {
  if (!shouldApplyCreatorOnboarding(user, callbackUrl)) {
    return null;
  }

  return creatorOnboardingPathForStatus(
    user.creatorApprovalStatus,
    user.creatorProfileComplete === true,
  );
}

/**
 * The same ladder, asked of an approval status rather than a user.
 *
 * Approval is the end of it: once a creator is APPROVED they go to the
 * workspace whether or not every profile field is filled in. An approved
 * creator with gaps is not blocked from looking at their orders — they are
 * stopped at the point it matters, by the per-order completion gate at
 * /creator/orders/[orderId]/complete-profile, which names what is missing.
 * Sending them to the profile editor instead meant an approved creator could
 * not reach the orders they had been approved to work on.
 *
 * Split out so the landing resolver — which decides where a reopened tab goes
 * and never has an `AuthUser`, only the handful of fields `/auth/me` returns —
 * can ask the identical question. It matters that it is identical: the landing
 * path and the post-login path now both point at the orders page, so a creator
 * still filling in their profile has to be turned back by the same rule on
 * both routes or the two will answer differently.
 */
export function creatorOnboardingPathForStatus(
  status: string | null | undefined,
  complete: boolean,
): string | null {
  const mode = getCreatorOnboardingMode();

  if (mode === "profile_first") {
    if (status === "PENDING" && !complete) {
      return "/creator/settings/profile";
    }
    // A withdrawn profile is back in the creator's hands to edit and resubmit.
    if (status === "WITHDRAWN") {
      return "/creator/settings/profile";
    }
    // SELF_COMPLETED sits behind an admin "Send for review" gate, but from the
    // creator's side it is indistinguishable from awaiting review.
    if ((status === "PENDING" || status === "SELF_COMPLETED") && complete) {
      return "/creator/under-review";
    }
    return null;
  }

  if (status === "PENDING") {
    return "/creator/under-review";
  }
  if (status === "WITHDRAWN") {
    return "/creator/settings/profile";
  }

  return null;
}
