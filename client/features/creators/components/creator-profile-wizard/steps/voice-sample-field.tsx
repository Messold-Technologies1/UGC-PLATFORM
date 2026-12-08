"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, Loader2, Mic, Square } from "lucide-react";

import {
  VOICE_SAMPLE_MAX_BYTES,
  VOICE_SAMPLE_MAX_SECONDS,
  VOICE_SAMPLE_MIN_SECONDS,
  VOICE_SAMPLE_SCRIPTS,
  formatVoiceSampleDuration,
  type VoiceSampleScript,
} from "@/features/creators/lib/creator-voice-sample-scripts";
import { cn } from "@/lib/utils";

import { CwFacetHelp, CwFieldLabel, CwFieldWarn, CwReq } from "../wizard-ui";

/**
 * Picks a container MediaRecorder will actually produce. Chrome and Firefox
 * give WebM/Opus; Safari only ever offers MP4, and refuses the WebM strings
 * outright, so the list has to be probed rather than assumed.
 */
function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "audio/webm";
}

function getRecordingStartErrorMessage(error: unknown): string {
  if (!(error instanceof DOMException)) {
    return "Could not start recording. Check your microphone and try again.";
  }
  switch (error.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Microphone permission is blocked. Allow microphone access in your browser settings, then try again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No microphone was found on this device.";
    case "NotReadableError":
    case "TrackStartError":
      return "Your microphone is already in use by another app.";
    case "SecurityError":
      return "Microphone recording needs a secure (HTTPS) page.";
    case "NotSupportedError":
      return "Audio recording is not supported in this browser.";
    default:
      return "Could not start recording. Check your microphone and try again.";
  }
}

/**
 * Renders one script, with `[bracketed]` blanks picked out so a creator does
 * not read the brackets aloud.
 */
function ScriptLine({ line }: { line: string }) {
  const parts = line.split(/(\[[^\]]+\])/g);
  return (
    <p className="m-0 text-[14px] leading-[1.75] text-foreground">
      {parts.map((part, index) =>
        part.startsWith("[") && part.endsWith("]") ? (
          <span
            key={index}
            className="rounded-[5px] bg-[color-mix(in_oklab,var(--primary)_14%,transparent)] px-1.5 py-0.5 font-[650] text-primary"
          >
            {part.slice(1, -1)}
          </span>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </p>
  );
}

export type VoiceSampleFieldProps = {
  disabled: boolean;
  /** Which script the creator has chosen to read. */
  scriptId: string;
  onScriptIdChange: (scriptId: string) => void;
  /** Playable URL for the saved or just-recorded clip, or null. */
  audioUrl: string | null;
  /** Length of the clip behind `audioUrl`, in seconds. */
  durationSeconds: number | null;
  uploading: boolean;
  /** Called with the finished recording and its measured length. */
  onRecorded: (blob: Blob, durationSeconds: number) => void;
  error?: string;
};

export function VoiceSampleField({
  disabled,
  scriptId,
  onScriptIdChange,
  audioUrl,
  durationSeconds,
  uploading,
  onRecorded,
  error,
}: VoiceSampleFieldProps) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const mimeRef = useRef<string>("audio/webm");
  const startedAtRef = useRef<number>(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeScript: VoiceSampleScript =
    VOICE_SAMPLE_SCRIPTS.find((script) => script.id === scriptId) ??
    VOICE_SAMPLE_SCRIPTS[0];

  const clearTimers = useCallback(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const cleanup = useCallback(() => {
    clearTimers();
    mediaRecorderRef.current = null;
    chunksRef.current = [];
    stopStream();
  }, [clearTimers, stopStream]);

  // The microphone must be released when the creator navigates away mid-take,
  // or the browser keeps showing a live recording indicator on the tab.
  useEffect(() => () => cleanup(), [cleanup]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.requestData();
      } catch {
        // Safari throws if the recorder is already flushing; the stop below
        // still delivers whatever has been buffered.
      }
      recorder.stop();
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      toast.error(
        typeof window !== "undefined" && !window.isSecureContext
          ? "Microphone recording needs a secure (HTTPS) page."
          : "Audio recording is not supported in this browser.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // Phone microphones in a noisy room are the common case here, and a
        // sample is judged on how the voice reads, so let the browser clean it.
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;

      const mimeType = pickRecorderMimeType();
      mimeRef.current = mimeType;
      chunksRef.current = [];

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        toast.error("Recording failed. Try again.");
        cleanup();
        setRecording(false);
        setElapsed(0);
      };

      recorder.onstop = () => {
        clearTimers();
        const parts = chunksRef.current.slice();
        chunksRef.current = [];
        mediaRecorderRef.current = null;
        stopStream();
        setRecording(false);

        // Wall-clock, not the chunk count: MediaRecorder does not report a
        // duration, and a WebM/Opus blob written by MediaRecorder carries no
        // duration header either, so an <audio> element reads it as Infinity
        // until it has been played end to end.
        const seconds = Math.round((Date.now() - startedAtRef.current) / 1000);
        setElapsed(0);

        const blob = new Blob(parts, {
          type: mimeRef.current.split(";")[0] || "audio/webm",
        });

        if (seconds < VOICE_SAMPLE_MIN_SECONDS) {
          toast.error(
            `That was ${seconds}s. Read the whole script — at least ${VOICE_SAMPLE_MIN_SECONDS} seconds.`,
          );
          return;
        }
        if (blob.size > VOICE_SAMPLE_MAX_BYTES) {
          toast.error("That recording is too large. Try a shorter take.");
          return;
        }
        onRecorded(blob, Math.min(seconds, VOICE_SAMPLE_MAX_SECONDS));
      };

      startedAtRef.current = Date.now();
      setElapsed(0);
      recorder.start(250);
      setRecording(true);

      tickRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 250);

      maxTimerRef.current = setTimeout(() => {
        toast.message("Maximum length reached", {
          description: "Recording stopped automatically.",
        });
        stopRecording();
      }, VOICE_SAMPLE_MAX_SECONDS * 1000);
    } catch (startError) {
      toast.error(getRecordingStartErrorMessage(startError));
      cleanup();
      setRecording(false);
      setElapsed(0);
    }
  }, [cleanup, clearTimers, onRecorded, stopRecording, stopStream]);

  const busy = disabled || uploading;
  const hasRecording = Boolean(audioUrl);
  const tooShortSoFar = elapsed < VOICE_SAMPLE_MIN_SECONDS;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <CwFieldLabel>
          Record your voice <CwReq />
        </CwFieldLabel>
        <CwFacetHelp>
          Pick a script and read it aloud. Brands listen to this before they
          book you, and our team reviews it when approving your profile.
        </CwFacetHelp>
      </div>

      {/* Script picker. Tabs rather than a dropdown: the choice is the point,
          and a creator should be able to compare the three at a glance. */}
      <div
        className="flex flex-wrap gap-2"
        role="radiogroup"
        aria-label="Voice sample script"
      >
        {VOICE_SAMPLE_SCRIPTS.map((script) => {
          const active = script.id === activeScript.id;
          return (
            <button
              key={script.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={busy || recording}
              onClick={() => onScriptIdChange(script.id)}
              className={cn(
                "rounded-full border-[1.4px] px-3.5 py-2 text-[12.5px] font-[650] transition-[background,border-color,color]",
                "disabled:cursor-not-allowed disabled:opacity-60",
                active
                  ? "border-[color-mix(in_oklab,var(--primary)_45%,var(--border))] bg-[color-mix(in_oklab,var(--primary)_10%,var(--background))] text-primary"
                  : "border-border bg-background text-foreground hover:border-[color-mix(in_oklab,var(--primary)_35%,var(--border))] hover:text-primary",
              )}
            >
              {script.title}
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-border bg-muted/40 px-4 py-4">
        <p className="m-0 mb-3 text-[12.5px] font-medium text-muted-foreground">
          {activeScript.blurb}
        </p>
        <div className="flex flex-col gap-2">
          {activeScript.lines.map((line, index) => (
            <ScriptLine key={`${activeScript.id}-${index}`} line={line} />
          ))}
        </div>
        {activeScript.direction ? (
          <p className="m-0 mt-3.5 border-t border-border pt-3 text-[12.5px] leading-normal text-muted-foreground">
            <span className="font-[700] text-foreground">How to read it: </span>
            {activeScript.direction}
          </p>
        ) : null}
      </div>

      {/* Recorder */}
      <div
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3.5 transition-colors",
          recording
            ? "border-[color-mix(in_oklab,#dc2626_45%,var(--border))] bg-[color-mix(in_oklab,#dc2626_6%,var(--background))]"
            : "border-border bg-background",
        )}
      >
        {recording ? (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-red-600 px-4 py-2.5 text-[13px] font-[700] text-white transition-colors hover:bg-red-700"
          >
            <Square size={13} fill="currentColor" aria-hidden />
            Stop
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void startRecording()}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-[700] transition-[background,opacity]",
              "bg-primary text-primary-foreground hover:enabled:opacity-90",
              "disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            {uploading ? (
              <Loader2 size={14} className="animate-spin" aria-hidden />
            ) : (
              <Mic size={14} aria-hidden />
            )}
            {uploading
              ? "Uploading…"
              : hasRecording
                ? "Record again"
                : "Start recording"}
          </button>
        )}

        <div
          className="min-w-0 flex-1 text-[13px] font-medium"
          aria-live="polite"
        >
          {recording ? (
            <span
              className={cn(
                "tabular-nums",
                tooShortSoFar ? "text-muted-foreground" : "text-foreground",
              )}
            >
              <span className="mr-2 inline-block size-2 animate-pulse rounded-full bg-red-600 align-middle" />
              {formatVoiceSampleDuration(elapsed)}
              <span className="ml-2 text-muted-foreground">
                {tooShortSoFar
                  ? `keep going — ${VOICE_SAMPLE_MIN_SECONDS}s minimum`
                  : "sounding good, stop when you finish the script"}
              </span>
            </span>
          ) : hasRecording ? (
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <Check
                size={14}
                strokeWidth={3}
                className="text-primary"
                aria-hidden
              />
              Recorded
              {durationSeconds ? (
                <span className="text-muted-foreground tabular-nums">
                  · {formatVoiceSampleDuration(durationSeconds)}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-muted-foreground">
              Find a quiet room, hold your phone a hand&apos;s width away, and
              read it the way you would say it.
            </span>
          )}
        </div>
      </div>

      {audioUrl && !recording ? (
        <audio
          key={audioUrl}
          controls
          src={audioUrl}
          preload="metadata"
          className="h-10 w-full"
        />
      ) : null}

      {error ? (
        <CwFieldWarn>
          <AlertTriangle size={13} aria-hidden />
          {error}
        </CwFieldWarn>
      ) : null}
    </div>
  );
}
