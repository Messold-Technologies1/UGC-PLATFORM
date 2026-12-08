import { useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { authMeQueryKey } from "@/features/auth/hooks/use-me-query";
import { isProfileFirstOnboardingMode } from "@/features/auth/lib/creator-onboarding-mode";
import { creatorProfileMeQueryKey } from "../api/fetch-creator-profile-me";
import { creatorFacetOptionsQueryKey } from "../api/get-creator-facet-options";
import type { CreatorProfileItemApi } from "../api/types";

import {
  updateCreatorProfile,
  type UpdateCreatorProfilePayload,
} from "../api/update-creator-profile";
import { updateCreatorProfileAdmin } from "@/features/admin/api/update-creator";
import { withdrawCreatorProfile } from "../api/withdraw-creator-profile";
import { withdrawCreatorProfileAdmin } from "@/features/admin/api/withdraw-creator";
import {
  presignCreatorProfileIntroVideoUpload,
  putIntroVideoToPresignedUrl,
  type PresignProfileIntroVideoUploadResponse,
} from "../api/presign-creator-profile-intro-video";
import {
  presignCreatorProfileImageUpload,
  putProfileImageToPresignedUrl,
  type PresignProfileImageUploadResponse,
} from "../api/presign-creator-profile-image";
import {
  presignCreatorVoiceSampleUpload,
  putVoiceSampleToPresignedUrl,
  type PresignVoiceSampleUploadResponse,
} from "../api/presign-creator-voice-sample";
import {
  generateCreatorBio,
  type GenerateCreatorBioPayload,
} from "../api/generate-creator-bio";
import {
  resolveCreatorFacetOther,
  type ResolveFacetOtherPayload,
} from "../api/resolve-facet-other";

/**
 * Pull the human-readable reason out of an API error so the toast can show
 * *why* the save failed (e.g. "bio must be shorter than or equal to 500
 * characters") instead of a generic connection message. Returns null when the
 * error carries no server message (network/timeout) so callers can fall back.
 */
function extractProfileErrorMessage(error: unknown): string | null {
  if (!isAxiosError(error)) return null;
  const message = error.response?.data?.message;
  if (Array.isArray(message) && message.length > 0) {
    return message.join(", ");
  }
  if (typeof message === "string" && message.trim()) {
    return message;
  }
  return null;
}

type CreatorProfileMode = "create" | "update";

type SubmitCreatorProfileVariables = {
  payload: UpdateCreatorProfilePayload;
};

type SubmitCreatorProfileResult =
  | { status: "skipped" }
  | {
      status: "updated";
      goLive: boolean;
      /** The saved profile, so callers can re-seed from server-resolved data
       *  (e.g. an "Other" value that became a real catalog option). */
      profile?: CreatorProfileItemApi;
    };

export function useUploadCreatorIntroVideoMutation(options: {
  mode: CreatorProfileMode;
  creatorProfileId?: string;
}) {
  const { mode, creatorProfileId } = options;
  return useMutation({
    mutationKey: [
      "creators",
      "profile",
      "intro-video-upload",
      mode,
      creatorProfileId ?? "self",
    ],
    mutationFn: async ({
      file,
      contentType,
    }: {
      file: File;
      contentType: string;
    }): Promise<PresignProfileIntroVideoUploadResponse | null> => {
      const presign = await presignCreatorProfileIntroVideoUpload({
        contentType,
        contentLength: file.size,
        ...(creatorProfileId ? { creatorProfileId } : {}),
      });
      await putIntroVideoToPresignedUrl(file, presign);
      return presign;
    },
    onSuccess: (result) => {
      if (!result) {
        return;
      }

      toast.success(
        mode === "update"
          ? "Intro video uploaded — save your profile to apply."
          : "Intro video uploaded — create your profile to apply.",
      );
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 403) {
        toast.error("You do not have access to upload an intro video.");
        return;
      }

      toast.error("Could not upload intro video. Try again.");
    },
  });
}

export function useUploadCreatorVoiceSampleMutation(options: {
  mode: CreatorProfileMode;
  creatorProfileId?: string;
}) {
  const { mode, creatorProfileId } = options;
  return useMutation({
    mutationKey: [
      "creators",
      "profile",
      "voice-sample-upload",
      mode,
      creatorProfileId ?? "self",
    ],
    mutationFn: async ({
      blob,
      contentType,
    }: {
      // A Blob, not a File: this comes straight out of MediaRecorder and
      // nothing downstream reads a filename — the object key comes from the
      // presign response.
      blob: Blob;
      contentType: string;
    }): Promise<PresignVoiceSampleUploadResponse | null> => {
      const presign = await presignCreatorVoiceSampleUpload({
        contentType,
        contentLength: blob.size,
        ...(creatorProfileId ? { creatorProfileId } : {}),
      });
      await putVoiceSampleToPresignedUrl(blob, presign);
      return presign;
    },
    onSuccess: (result) => {
      if (!result) return;
      toast.success(
        mode === "update"
          ? "Voice sample recorded — save your profile to apply."
          : "Voice sample recorded — create your profile to apply.",
      );
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 403) {
        toast.error("You do not have access to upload a voice sample.");
        return;
      }
      toast.error("Could not upload your recording. Try again.");
    },
  });
}

export function useUploadCreatorProfileImageMutation(options: {
  mode: CreatorProfileMode;
  creatorProfileId?: string;
}) {
  const { mode, creatorProfileId } = options;
  return useMutation({
    mutationKey: [
      "creators",
      "profile",
      "profile-image-upload",
      mode,
      creatorProfileId ?? "self",
    ],
    mutationFn: async ({
      file,
      contentType,
    }: {
      file: File;
      contentType: string;
    }): Promise<PresignProfileImageUploadResponse | null> => {
      const presign = await presignCreatorProfileImageUpload({
        contentType,
        contentLength: file.size,
        ...(creatorProfileId ? { creatorProfileId } : {}),
      });
      await putProfileImageToPresignedUrl(file, presign);
      return presign;
    },
    onSuccess: (result) => {
      if (!result) {
        return;
      }

      toast.success(
        mode === "update"
          ? "Profile image uploaded — save your profile to apply."
          : "Profile image uploaded — create your profile to apply.",
      );
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 403) {
        toast.error("You do not have access to upload a profile image.");
        return;
      }

      toast.error("Could not upload profile image. Try again.");
    },
  });
}

export function useSubmitCreatorProfileMutation({
  mode,
  profileId,
  adminMode,
  onSuccess,
}: {
  mode: CreatorProfileMode;
  profileId?: string;
  adminMode?: boolean;
  onSuccess?: (result: SubmitCreatorProfileResult) => void | Promise<void>;
}) {
  const queryClient = useQueryClient();

  const invalidateCreatorQueries = useCallback(async () => {
    // Saving can create a brand-new facet option (an accepted "Other" value), so
    // refresh the catalog too — otherwise the new chip never appears.
    await queryClient.invalidateQueries({
      queryKey: creatorFacetOptionsQueryKey,
    });
    if (adminMode) {
      await queryClient.invalidateQueries({ queryKey: ["creators", "list"] });
      if (profileId) {
        await queryClient.invalidateQueries({
          queryKey: ["creators", "profile", profileId],
        });
      }
    } else {
      await queryClient.invalidateQueries({ queryKey: authMeQueryKey });
      await queryClient.invalidateQueries({
        queryKey: creatorProfileMeQueryKey,
      });
    }
  }, [queryClient, adminMode, profileId]);

  return useMutation({
    mutationKey: ["creators", "profile", "submit", mode, profileId ?? "new"],
    mutationFn: async ({
      payload,
    }: SubmitCreatorProfileVariables): Promise<SubmitCreatorProfileResult> => {
      if (mode === "update") {
        if (!profileId) {
          throw new Error("Missing profile id");
        }

        let profile: CreatorProfileItemApi | undefined;
        if (adminMode) {
          await updateCreatorProfileAdmin(
            profileId,
            payload as UpdateCreatorProfilePayload,
          );
        } else {
          profile = await updateCreatorProfile(
            profileId,
            payload as UpdateCreatorProfilePayload,
          );
        }
        return { status: "updated", goLive: payload.goLive === true, profile };
      }

      throw new Error("Create mode is no longer supported.");
    },
    onSuccess: async (result) => {
      if (result.status === "skipped") {
        return;
      }

      await invalidateCreatorQueries();

      if (result.status === "updated") {
        if (result.goLive) {
          toast.success(
            isProfileFirstOnboardingMode()
              ? "Profile submitted for review"
              : "You're live on the marketplace",
          );
        } else {
          toast.success("Profile updated");
        }
        await onSuccess?.(result);
        return;
      }

      await onSuccess?.(result);
    },
    onError: (error) => {
      toast.error("Could not update profile", {
        description:
          extractProfileErrorMessage(error) ??
          "Check your connection and try again.",
      });
    },
  });
}

/**
 * Withdraw a submitted profile back to Building so it can be edited and
 * resubmitted. Mirrors the submit mutation's admin/creator routing and query
 * invalidation, so the wizard reloads in its Building state on success.
 */
export function useWithdrawCreatorProfileMutation({
  profileId,
  adminMode,
  onSuccess,
}: {
  profileId?: string;
  adminMode?: boolean;
  onSuccess?: () => void | Promise<void>;
}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["creators", "profile", "withdraw", profileId ?? "new"],
    mutationFn: async (): Promise<void> => {
      if (!profileId) {
        throw new Error("Missing profile id");
      }
      if (adminMode) {
        await withdrawCreatorProfileAdmin(profileId);
      } else {
        await withdrawCreatorProfile(profileId);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: creatorFacetOptionsQueryKey,
      });
      if (adminMode) {
        await queryClient.invalidateQueries({ queryKey: ["creators", "list"] });
        if (profileId) {
          await queryClient.invalidateQueries({
            queryKey: ["creators", "profile", profileId],
          });
        }
      } else {
        await queryClient.invalidateQueries({ queryKey: authMeQueryKey });
        await queryClient.invalidateQueries({
          queryKey: creatorProfileMeQueryKey,
        });
      }
      toast.success("Withdrawn — you can edit and resubmit now.");
      await onSuccess?.();
    },
    onError: (error) => {
      toast.error("Could not withdraw profile", {
        description:
          extractProfileErrorMessage(error) ??
          "Check your connection and try again.",
      });
    },
  });
}

/**
 * Generate a short brand-facing bio with AI from the wizard's live signals.
 * Returns the generated text; the caller drops it into the bio field. Surfaces
 * a friendly toast on failure (unconfigured AI → 503, missing niche → 400).
 */
export function useGenerateCreatorBioMutation() {
  return useMutation({
    mutationFn: async (payload: GenerateCreatorBioPayload) => {
      const { bio } = await generateCreatorBio(payload);
      return bio;
    },
    onError: (error) => {
      toast.error("Couldn't generate a bio", {
        description:
          extractProfileErrorMessage(error) ?? "Please try again in a moment.",
      });
    },
  });
}

/**
 * Canonicalize a free-text "Other" facet value via the AI resolver. Returns the
 * resolution (match / created / rejected / kept); the caller applies it to the
 * wizard state. Silent on error — the caller falls back to keeping the text.
 */
export function useResolveFacetOtherMutation() {
  return useMutation({
    mutationFn: (payload: ResolveFacetOtherPayload) =>
      resolveCreatorFacetOther(payload),
  });
}
