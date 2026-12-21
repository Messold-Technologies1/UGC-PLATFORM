import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";

import type { VoiceSection } from "./types";

export const creatorVoiceSectionQueryKey = ["creator-voice", "me"] as const;

/** GET `/api/creator-voice/me` — languages, scripts and the existing sample. */
export async function fetchVoiceSection(): Promise<VoiceSection> {
  const { data } = await api.get<VoiceSection>(ENDPOINTS.CREATOR_VOICE.ME);
  return data;
}

/** PUT `/api/creator-voice/me/language` — choose the recording language. */
export async function setVoiceLanguage(
  languageSlug: string,
): Promise<VoiceSection> {
  const { data } = await api.put<VoiceSection>(
    ENDPOINTS.CREATOR_VOICE.ME_LANGUAGE,
    { languageSlug },
  );
  return data;
}

export type PresignVoiceUploadResponse = {
  key: string;
  uploadUrl: string;
  headers: Record<string, string>;
  expiresInSeconds: number;
  cdnUrl: string;
};

export async function presignVoiceUpload(payload: {
  contentType: string;
  contentLength?: number;
}): Promise<PresignVoiceUploadResponse> {
  const { data } = await api.post<PresignVoiceUploadResponse>(
    ENDPOINTS.CREATOR_VOICE.UPLOADS_PRESIGN,
    payload,
  );
  return data;
}

export async function putVoiceBlobToPresignedUrl(
  blob: Blob,
  presign: PresignVoiceUploadResponse,
): Promise<void> {
  const res = await fetch(presign.uploadUrl, {
    method: "PUT",
    headers: presign.headers,
    body: blob,
  });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
}

export async function saveVoiceSample(payload: {
  audioKey: string;
  lineNumber: number;
  durationMs?: number;
  sizeBytes?: number;
  contentType?: string;
}): Promise<VoiceSection> {
  const { data } = await api.put<VoiceSection>(
    ENDPOINTS.CREATOR_VOICE.ME,
    payload,
  );
  return data;
}

export async function deleteVoiceSample(): Promise<VoiceSection> {
  const { data } = await api.delete<VoiceSection>(ENDPOINTS.CREATOR_VOICE.ME);
  return data;
}
