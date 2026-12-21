"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Loader2,
  Mic,
  RotateCcw,
  Square,
  Trash2,
  Upload,
} from "lucide-react";

import {
  CwFacet,
  CwFacetHelp,
  CwFacetLabel,
  CwFieldWarn,
  CwReq,
} from "@/features/creators/components/creator-profile-wizard/wizard-ui";
import { cn } from "@/lib/utils";

import {
  VOICE_SAMPLE_ACCEPT,
  VOICE_SAMPLE_CONTENT_TYPES,
  VOICE_SAMPLE_MAX_BYTES,
  VOICE_SAMPLE_MIN_MS,
  type VoiceSection,
} from "../api/types";
import {
  useDeleteVoiceSampleMutation,
  useSetVoiceLanguageMutation,
  useUploadVoiceSampleMutation,
} from "../hooks/use-voice-section";
import { useVoiceRecorder } from "../hooks/use-voice-recorder";

function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export type VoiceSampleSectionProps = {
  section: VoiceSection | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  disabled?: boolean;
};

export function VoiceSampleSection({
  section,
  loading,
  error,
  onRetry,
  disabled,
}: VoiceSampleSectionProps) {
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const setLanguage = useSetVoiceLanguageMutation();
  const upload = useUploadVoiceSampleMutation();
  const remove = useDeleteVoiceSampleMutation();
  const recorder = useVoiceRecorder();

  const languages = section?.languages ?? [];
  const primarySlug = section?.primaryLanguageSlug ?? null;
  const lines = section?.scriptLines ?? [];
  const sample = section?.sample ?? null;

  const busy =
    disabled || setLanguage.isPending || upload.isPending || remove.isPending;

  // Changing language invalidates a line chosen from the previous one: line 3
  // in Tamil and line 3 in Hindi are different sentences, and silently keeping
  // the number would upload a clip labelled with text the creator never read.
  useEffect(() => {
    setSelectedLine(null);
    recorder.discard();
    // recorder.discard is stable (useCallback with no deps that change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primarySlug]);

  const needsLanguageChoice = languages.length > 1 && !primarySlug;

  // Not memoised: `lines` is a fresh array each render (it comes from a
  // nullish-coalesced query field), so a useMemo over it would recompute every
  // time anyway -- and this is a find over at most ten items.
  const chosenLineText =
    lines.find((l) => l.lineNumber === selectedLine)?.text ?? null;

  async function handleUpload(blob: Blob, contentType: string, ms?: number) {
    setLocalError(null);
    if (selectedLine === null) {
      setLocalError("Pick the line you want to read first.");
      return;
    }
    if (blob.size > VOICE_SAMPLE_MAX_BYTES) {
      setLocalError("That file is over 10MB. Record a shorter clip.");
      return;
    }
    if (typeof ms === "number" && ms < VOICE_SAMPLE_MIN_MS) {
      setLocalError("That clip is too short. Read the whole line.");
      return;
    }
    try {
      await upload.mutateAsync({
        blob,
        contentType,
        lineNumber: selectedLine,
        durationMs: ms,
      });
      recorder.discard();
    } catch {
      setLocalError("Upload failed. Check your connection and try again.");
    }
  }

  function handleFile(file: File | null) {
    if (!file) return;
    setLocalError(null);
    const type = file.type.split(";")[0]?.trim();
    if (
      !type ||
      !(VOICE_SAMPLE_CONTENT_TYPES as readonly string[]).includes(type)
    ) {
      setLocalError("Use an MP3, M4A, WAV, OGG or WebM audio file.");
      return;
    }
    void handleUpload(file, type);
  }

  if (loading) {
    return (
      <CwFacet>
        <CwFacetLabel>Your voice sample</CwFacetLabel>
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading your
          languages…
        </div>
      </CwFacet>
    );
  }

  if (error) {
    return (
      <CwFacet>
        <CwFacetLabel>Your voice sample</CwFacetLabel>
        <CwFieldWarn>
          <AlertTriangle size={14} aria-hidden />
          Could not load this section.{" "}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={onRetry}
          >
            Try again
          </button>
        </CwFieldWarn>
      </CwFacet>
    );
  }

  // Languages are picked two steps earlier, in Your Base. Rendering an empty
  // picker here would read as a bug, so say where to go instead.
  if (languages.length === 0) {
    return (
      <CwFacet>
        <CwFacetLabel>Your voice sample</CwFacetLabel>
        <CwFacetHelp>
          Add the languages you create in on the{" "}
          <span className="font-semibold text-foreground">Your Base</span> step
          first — your script lines come from them.
        </CwFacetHelp>
      </CwFacet>
    );
  }

  return (
    <CwFacet>
      <CwFacetLabel>
        <span>
          Your voice sample <CwReq />
        </span>
        {sample ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
            <Check size={12} aria-hidden /> Recorded
          </span>
        ) : null}
      </CwFacetLabel>
      <CwFacetHelp>
        Brands want to hear how you actually sound before they book you. Pick a
        line and just say it the way you normally talk — don&apos;t perform it.
        Five to ten seconds, somewhere quiet.
      </CwFacetHelp>

      {/* Language ------------------------------------------------------- */}
      <div className="mt-1 flex flex-col gap-2">
        <label
          htmlFor="cw-voice-language"
          className="text-[12.5px] font-semibold text-foreground"
        >
          Record in
        </label>
        <select
          id="cw-voice-language"
          className={cn(
            "h-11 w-full max-w-xs rounded-xl border-[1.4px] border-border bg-card px-3 text-sm font-medium text-foreground",
            "focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
          )}
          value={primarySlug ?? ""}
          disabled={busy}
          onChange={(e) => {
            const slug = e.target.value;
            if (!slug) return;
            setLocalError(null);
            setLanguage.mutate(slug);
          }}
        >
          {needsLanguageChoice ? (
            <option value="">Choose a language…</option>
          ) : null}
          {languages.map((l) => (
            <option key={l.slug} value={l.slug}>
              {l.label}
            </option>
          ))}
        </select>
        <CwFacetHelp>
          {languages.length === 1
            ? "This is the only language on your profile, so your sample is in it."
            : "Pick one language you want to work in mostly. Only this language's lines are shown."}
        </CwFacetHelp>
        {setLanguage.isError ? (
          <CwFieldWarn>
            <AlertTriangle size={14} aria-hidden />
            Could not save that language. Try again.
          </CwFieldWarn>
        ) : null}
      </div>

      {/* Scripts -------------------------------------------------------- */}
      {needsLanguageChoice ? (
        <CwFacetHelp className="mt-1">
          Choose a language above to see the lines you can read.
        </CwFacetHelp>
      ) : (
        <div className="mt-2 flex flex-col gap-2">
          <span className="text-[12.5px] font-semibold text-foreground">
            Pick one line to read
          </span>
          <CwFacetHelp>
            Read it the way you would say it out loud, not the way you would
            read it off a page. Brands are listening for you, not the line.
          </CwFacetHelp>
          {section?.scriptsFallbackToEnglish ? (
            <CwFacetHelp>
              We do not have scripted lines in this language yet. Read one of
              these in your own words, in your language.
            </CwFacetHelp>
          ) : null}
          <ul className="flex flex-col gap-1.5">
            {lines.map((line) => {
              const active = selectedLine === line.lineNumber;
              return (
                <li key={line.id}>
                  <button
                    type="button"
                    disabled={busy}
                    data-checked={active}
                    onClick={() => {
                      setLocalError(null);
                      setSelectedLine(active ? null : line.lineNumber);
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl border-[1.4px] border-border bg-card p-3 text-left transition-[background,border-color]",
                      "hover:enabled:bg-muted disabled:cursor-not-allowed disabled:opacity-60",
                      active && "border-primary bg-primary/5",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border-[1.4px] border-border text-[11px] font-bold text-muted-foreground",
                        active &&
                          "border-primary bg-primary text-primary-foreground",
                      )}
                      aria-hidden
                    >
                      {active ? <Check size={12} /> : line.lineNumber}
                    </span>
                    <span className="text-[13.5px] leading-relaxed text-foreground">
                      {line.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Existing sample ------------------------------------------------ */}
      {sample ? (
        <div className="mt-2 rounded-xl border-[1.4px] border-border bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-foreground">
              Your sample · {sample.languageLabel}
              {sample.durationMs ? ` · ${formatMs(sample.durationMs)}` : ""}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => remove.mutate()}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-destructive hover:underline disabled:opacity-50"
            >
              <Trash2 size={13} aria-hidden /> Delete
            </button>
          </div>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
            “{sample.scriptText}”
          </p>
          {sample.audioUrl ? (
            <audio
              controls
              preload="none"
              src={sample.audioUrl}
              className="mt-2.5 w-full"
            />
          ) : null}
        </div>
      ) : null}

      {/* Recorder ------------------------------------------------------- */}
      {!needsLanguageChoice ? (
        <div className="mt-2 flex flex-col gap-2.5">
          {!recorder.supported ? (
            <CwFacetHelp>
              This browser cannot record audio. Upload an audio file instead.
            </CwFacetHelp>
          ) : null}

          <div className="flex flex-wrap items-center gap-2.5">
            {recorder.state === "recording" ? (
              <button
                type="button"
                onClick={recorder.stop}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-destructive bg-destructive px-5 text-sm font-semibold text-white"
              >
                <Square size={15} aria-hidden /> Stop ·{" "}
                {formatMs(recorder.elapsedMs)}
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  busy ||
                  !recorder.supported ||
                  recorder.state === "requesting" ||
                  selectedLine === null
                }
                onClick={() => void recorder.start()}
                title={selectedLine === null ? "Pick a line first" : undefined}
                className={cn(
                  "inline-flex h-11 items-center gap-2 rounded-xl border border-primary bg-primary px-5 text-sm font-semibold text-primary-foreground",
                  "hover:enabled:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50",
                )}
              >
                {recorder.state === "requesting" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Mic size={15} aria-hidden />
                )}
                {sample ? "Record again" : "Record"}
              </button>
            )}

            <label
              className={cn(
                "inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border-[1.4px] border-border bg-card px-5 text-sm font-semibold text-foreground hover:bg-muted",
                (busy || selectedLine === null) &&
                  "pointer-events-none opacity-50",
              )}
            >
              <Upload size={15} aria-hidden />
              Upload a file
              <input
                type="file"
                accept={VOICE_SAMPLE_ACCEPT}
                className="hidden"
                disabled={busy || selectedLine === null}
                onChange={(e) => {
                  handleFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </label>

            {upload.isPending ? (
              <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden />{" "}
                Uploading…
              </span>
            ) : null}
          </div>

          {selectedLine === null && !sample ? (
            <CwFacetHelp>Pick a line above to start recording.</CwFacetHelp>
          ) : null}

          {/* Review before it is saved. Hearing it back is the whole point —
              most first takes get re-recorded. */}
          {recorder.clip ? (
            <div className="rounded-xl border-[1.4px] border-primary/40 bg-primary/5 p-3.5">
              <span className="text-[12.5px] font-semibold text-foreground">
                Listen back · {formatMs(recorder.clip.durationMs)}
              </span>
              {chosenLineText ? (
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                  “{chosenLineText}”
                </p>
              ) : null}
              <audio
                controls
                src={recorder.clip.objectUrl}
                className="mt-2.5 w-full"
              />
              <div className="mt-2.5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const c = recorder.clip;
                    if (c)
                      void handleUpload(c.blob, c.contentType, c.durationMs);
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-primary bg-primary px-4 text-[13px] font-semibold text-primary-foreground hover:enabled:bg-primary/90 disabled:opacity-50"
                >
                  {upload.isPending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Check size={14} aria-hidden />
                  )}
                  Use this take
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={recorder.discard}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border-[1.4px] border-border bg-card px-4 text-[13px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                >
                  <RotateCcw size={14} aria-hidden /> Discard
                </button>
              </div>
            </div>
          ) : null}

          {recorder.error ? (
            <CwFieldWarn>
              <AlertTriangle size={14} aria-hidden />
              {recorder.error}
            </CwFieldWarn>
          ) : null}
          {localError ? (
            <CwFieldWarn>
              <AlertTriangle size={14} aria-hidden />
              {localError}
            </CwFieldWarn>
          ) : null}
        </div>
      ) : null}
    </CwFacet>
  );
}
