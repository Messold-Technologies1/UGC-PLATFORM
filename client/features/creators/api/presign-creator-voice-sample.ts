import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";

export type PresignVoiceSampleUploadPayload = {
  contentType: string;
  contentLength?: number;
  /** Required for admin uploads; optional for profile owner (resolved from JWT). */
  creatorProfileId?: string;
};

export type PresignVoiceSampleUploadResponse = {
  key: string;
  uploadUrl: string;
  headers: Record<string, string>;
  expiresInSeconds: number;
  cdnUrl: string;
};

export async function presignCreatorVoiceSampleUpload(
  payload: PresignVoiceSampleUploadPayload,
): Promise<PresignVoiceSampleUploadResponse> {
  const { data } = await api.post<PresignVoiceSampleUploadResponse>(
    ENDPOINTS.CREATORS.PROFILE_VOICE_SAMPLE_PRESIGN,
    payload,
  );
  return data;
}

/**
 * The recorder hands over a `Blob` straight from MediaRecorder rather than a
 * `File` — there is no file picker in this flow and nothing downstream reads a
 * filename, since the object key comes from the presign.
 */
export async function putVoiceSampleToPresignedUrl(
  blob: Blob,
  presign: PresignVoiceSampleUploadResponse,
): Promise<void> {
  const res = await fetch(presign.uploadUrl, {
    method: "PUT",
    headers: presign.headers,
    body: blob,
  });
  if (!res.ok) {
    throw new Error(`Upload failed (${res.status})`);
  }
}
