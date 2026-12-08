import { useCallback, useEffect, useRef, useState } from "react";

import {
  DEFAULT_VOICE_SAMPLE_SCRIPT_ID,
  VOICE_SAMPLE_SCRIPTS,
} from "@/features/creators/lib/creator-voice-sample-scripts";
import type { CreatorProfileItemApi } from "@/features/creators/api/types";

import { useUploadCreatorVoiceSampleMutation } from "./use-creator-profile-form-mutation";

export type UseCreatorVoiceSampleOptions = {
  mode: "create" | "update";
  profileId?: string;
  initialProfile?: CreatorProfileItemApi | null;
};

function initialScriptId(profile?: CreatorProfileItemApi | null): string {
  const saved = profile?.voiceSampleScriptId?.trim();
  if (saved && VOICE_SAMPLE_SCRIPTS.some((script) => script.id === saved)) {
    return saved;
  }
  return DEFAULT_VOICE_SAMPLE_SCRIPT_ID;
}

function httpUrlOrNull(value: string | null | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  return url.startsWith("http://") || url.startsWith("https://") ? url : null;
}

/**
 * Owns the Portfolio step's voice sample: which script is selected, the clip
 * being played back, and the upload of a fresh take.
 *
 * It mirrors `useCreatorIntroVideo` — the recording is uploaded to S3 as soon
 * as it is captured, and the resulting key is held as `pendingVoiceSampleKey`
 * until the step is saved, so an abandoned wizard leaves an orphan object
 * rather than a half-written profile.
 */
export function useCreatorVoiceSample({
  mode,
  profileId,
  initialProfile,
}: UseCreatorVoiceSampleOptions) {
  const uploadMutation = useUploadCreatorVoiceSampleMutation({
    mode,
    creatorProfileId: profileId,
  });

  const [scriptId, setScriptId] = useState<string>(() =>
    initialScriptId(initialProfile),
  );
  const [voiceSampleUrl, setVoiceSampleUrl] = useState<string | null>(() =>
    httpUrlOrNull(initialProfile?.voiceSampleUrl),
  );
  const [durationSeconds, setDurationSeconds] = useState<number | null>(
    () => initialProfile?.voiceSampleDurationSeconds ?? null,
  );
  const [pendingVoiceSampleKey, setPendingVoiceSampleKey] = useState<
    string | null
  >(null);

  /**
   * Object URL for a take that is still uploading, so the creator can listen
   * back immediately instead of waiting on the CDN. Revoked when it is
   * replaced, and on unmount — an un-revoked object URL pins the whole blob in
   * memory for the life of the document.
   */
  const localUrlRef = useRef<string | null>(null);
  const releaseLocalUrl = useCallback(() => {
    if (localUrlRef.current) {
      URL.revokeObjectURL(localUrlRef.current);
      localUrlRef.current = null;
    }
  }, []);
  useEffect(() => () => releaseLocalUrl(), [releaseLocalUrl]);

  const handleRecorded = useCallback(
    (blob: Blob, recordedSeconds: number) => {
      const contentType = blob.type || "audio/webm";

      releaseLocalUrl();
      const localUrl = URL.createObjectURL(blob);
      localUrlRef.current = localUrl;
      setVoiceSampleUrl(localUrl);
      setDurationSeconds(recordedSeconds);

      uploadMutation.mutate(
        { blob, contentType },
        {
          onSuccess: (result) => {
            if (!result) return;
            setPendingVoiceSampleKey(result.key);
          },
          onError: () => {
            // Drop the preview too: leaving a playable clip on screen after a
            // failed upload reads as saved when nothing was stored, and the
            // step would then block on a key that never arrives.
            releaseLocalUrl();
            setVoiceSampleUrl(httpUrlOrNull(initialProfile?.voiceSampleUrl));
            setDurationSeconds(
              initialProfile?.voiceSampleDurationSeconds ?? null,
            );
          },
        },
      );
    },
    [initialProfile, releaseLocalUrl, uploadMutation],
  );

  const restoreInitialVoiceSample = useCallback(() => {
    releaseLocalUrl();
    setPendingVoiceSampleKey(null);
    setScriptId(initialScriptId(initialProfile));
    setVoiceSampleUrl(httpUrlOrNull(initialProfile?.voiceSampleUrl));
    setDurationSeconds(initialProfile?.voiceSampleDurationSeconds ?? null);
  }, [initialProfile, releaseLocalUrl]);

  return {
    scriptId,
    setScriptId,
    voiceSampleUrl,
    durationSeconds,
    pendingVoiceSampleKey,
    uploadingVoiceSample: uploadMutation.isPending,
    /** True once there is a clip the creator can save — saved or just recorded. */
    hasVoiceSample: Boolean(
      pendingVoiceSampleKey || httpUrlOrNull(initialProfile?.voiceSampleUrl),
    ),
    handleRecorded,
    restoreInitialVoiceSample,
  };
}
