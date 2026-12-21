"use client";

import { Volume2 } from "lucide-react";

import { cn } from "@/lib/utils";

export type VoiceSamplePlayerData = {
  languageLabel: string;
  scriptText: string;
  audioUrl: string | null;
  durationMs?: number | null;
};

function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * The creator reading one scripted line aloud, shown to a brand or an admin.
 *
 * `preload="none"` on purpose: the browse drawer opens on a tap and most
 * brands never press play, so fetching the clip up front would cost a request
 * per profile viewed for nothing.
 */
export function VoiceSamplePlayer({
  sample,
  className,
  showHeading = true,
}: {
  sample: VoiceSamplePlayerData;
  className?: string;
  /**
   * Off where the surrounding panel already has a "Voice sample" title of its
   * own -- the admin review drawer -- so the words are not printed twice.
   */
  showHeading?: boolean;
}) {
  if (!sample.audioUrl) return null;

  return (
    <div
      className={cn(
        "rounded-xl border border-border/60 bg-card/60 p-3.5",
        className,
      )}
    >
      {showHeading ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Volume2 size={14} className="text-muted-foreground" aria-hidden />
          <span className="text-[12.5px] font-semibold text-foreground">
            Voice sample
          </span>
          <span className="text-[12px] text-muted-foreground">
            · {sample.languageLabel}
            {typeof sample.durationMs === "number"
              ? ` · ${formatMs(sample.durationMs)}`
              : ""}
          </span>
        </div>
      ) : null}
      <p
        className={cn(
          "text-[12.5px] leading-relaxed text-muted-foreground",
          showHeading && "mt-1.5",
        )}
      >
        &ldquo;{sample.scriptText}&rdquo;
      </p>
      <audio
        controls
        preload="none"
        src={sample.audioUrl}
        className="mt-2.5 w-full"
      >
        <track kind="captions" />
      </audio>
    </div>
  );
}
