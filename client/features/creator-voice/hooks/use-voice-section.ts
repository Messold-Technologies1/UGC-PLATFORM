"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  creatorVoiceSectionQueryKey,
  deleteVoiceSample,
  fetchVoiceSection,
  presignVoiceUpload,
  putVoiceBlobToPresignedUrl,
  saveVoiceSample,
  setVoiceLanguage,
} from "../api/creator-voice";
import type { VoiceSection } from "../api/types";

export function useVoiceSectionQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: creatorVoiceSectionQueryKey,
    queryFn: fetchVoiceSection,
    enabled: options?.enabled,
  });
}

/**
 * Every mutation here resolves to the whole refreshed section, so the cache is
 * set from the response rather than invalidated. Picking a language has to
 * repaint the ten lines immediately; a refetch round trip would leave the old
 * language's lines on screen for a beat.
 */
export function useSetVoiceLanguageMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (languageSlug: string) => setVoiceLanguage(languageSlug),
    onSuccess: (section: VoiceSection) =>
      qc.setQueryData(creatorVoiceSectionQueryKey, section),
  });
}

export type UploadVoiceSampleInput = {
  blob: Blob;
  contentType: string;
  lineNumber: number;
  durationMs?: number;
};

export function useUploadVoiceSampleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: UploadVoiceSampleInput,
    ): Promise<VoiceSection> => {
      const presign = await presignVoiceUpload({
        contentType: input.contentType,
        contentLength: input.blob.size,
      });
      await putVoiceBlobToPresignedUrl(input.blob, presign);
      return saveVoiceSample({
        audioKey: presign.key,
        lineNumber: input.lineNumber,
        durationMs: input.durationMs,
        sizeBytes: input.blob.size,
        contentType: input.contentType,
      });
    },
    onSuccess: (section) =>
      qc.setQueryData(creatorVoiceSectionQueryKey, section),
  });
}

export function useDeleteVoiceSampleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteVoiceSample,
    onSuccess: (section) =>
      qc.setQueryData(creatorVoiceSectionQueryKey, section),
  });
}
