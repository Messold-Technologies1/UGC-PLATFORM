"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { VOICE_SAMPLE_MAX_MS } from "../api/types";

/**
 * Pick a container the browser can actually record AND that the server accepts.
 *
 * Safari produces audio/mp4 and ignores a webm request; Chrome and Firefox do
 * the opposite. Asking for a type the browser cannot produce makes MediaRecorder
 * throw on construction rather than fall back, so the list is probed in order.
 */
function pickMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return null;
}

/** The container, without codec parameters — what the API expects. */
function baseContentType(mimeType: string): string {
  return mimeType.split(";")[0]?.trim() ?? mimeType;
}

export type VoiceRecorderState =
  | "idle"
  | "requesting"
  | "recording"
  | "recorded"
  | "error";

/**
 * Whether this browser can record at all.
 *
 * Read through useSyncExternalStore rather than an effect: MediaRecorder does
 * not exist during SSR, so a plain `useState(() => ...)` initialiser would
 * return a different value on the server than on the client and trip a
 * hydration mismatch, while setting it from an effect is a cascading render.
 * The server snapshot optimistically says "supported" -- the overwhelmingly
 * common case -- and React re-renders after hydration if it is not.
 *
 * Nothing ever changes this value, so subscribe is a no-op.
 */
const subscribeNever = () => () => {};
const readSupported = () =>
  typeof MediaRecorder !== "undefined" &&
  typeof navigator !== "undefined" &&
  Boolean(navigator.mediaDevices);

function useRecordingSupported(): boolean {
  return useSyncExternalStore(subscribeNever, readSupported, () => true);
}

export type RecordedClip = {
  blob: Blob;
  contentType: string;
  durationMs: number;
  objectUrl: string;
};

export function useVoiceRecorder() {
  const supported = useRecordingSupported();
  const [state, setState] = useState<VoiceRecorderState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [clip, setClip] = useState<RecordedClip | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const startedAtRef = useRef<number>(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The latest object URL, so cleanup on unmount revokes the right one without
  // making `clip` a dependency of the unmount effect.
  const objectUrlRef = useRef<string | null>(null);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  // Unmount only. Releasing the mic matters: an abandoned stream leaves the
  // browser's recording indicator on until the tab is closed.
  useEffect(
    () => () => {
      stopTracks();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    },
    [stopTracks],
  );

  const discard = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setClip(null);
    setElapsedMs(0);
    setError(null);
    setState("idle");
  }, []);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
  }, []);

  const start = useCallback(async () => {
    if (!supported) return;
    const mimeType = pickMimeType();
    if (!mimeType) {
      setError(
        "This browser cannot record audio. Upload an audio file instead.",
      );
      setState("error");
      return;
    }

    discard();
    setState("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // Browser-side cleanup. A phone mic in a bedroom is the common case and
        // these three make the difference between usable and unlistenable.
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      chunksRef.current = [];

      const rec = new MediaRecorder(stream, { mimeType });
      recorderRef.current = rec;

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const durationMs = Date.now() - startedAtRef.current;
        const blob = new Blob(chunksRef.current, {
          type: baseContentType(mimeType),
        });
        chunksRef.current = [];
        stopTracks();

        if (blob.size === 0) {
          setError(
            "Nothing was recorded. Check your microphone and try again.",
          );
          setState("error");
          return;
        }
        const objectUrl = URL.createObjectURL(blob);
        objectUrlRef.current = objectUrl;
        setClip({
          blob,
          contentType: baseContentType(mimeType),
          durationMs,
          objectUrl,
        });
        setElapsedMs(durationMs);
        setState("recorded");
      };

      startedAtRef.current = Date.now();
      rec.start();
      setState("recording");

      tickRef.current = setInterval(() => {
        const ms = Date.now() - startedAtRef.current;
        setElapsedMs(ms);
        // A creator who walks away should not upload a ten-minute file.
        if (ms >= VOICE_SAMPLE_MAX_MS) stop();
      }, 100);
    } catch {
      stopTracks();
      setError(
        "Microphone access was blocked. Allow it in your browser, or upload an audio file instead.",
      );
      setState("error");
    }
  }, [discard, stop, stopTracks, supported]);

  return { supported, state, error, elapsedMs, clip, start, stop, discard };
}
