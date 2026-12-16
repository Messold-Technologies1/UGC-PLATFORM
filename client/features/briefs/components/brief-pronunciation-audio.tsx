"use client";

import { useState } from "react";
import { ExternalLink, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface BriefPronunciationAudioProps {
  url: string;
  label?: string;
  className?: string;
}

/**
 * The brand's name-pronunciation recording, with an honest failure state.
 *
 * A bare `<audio src>` whose file will not load still renders a full set of
 * controls reading 0:00 / 0:00, so a missing recording looks exactly like a
 * silent one and the viewer is left pressing play at nothing. Briefs created
 * before the audio was stored at a permanent key have exactly that problem —
 * their object is gone — so say so, and offer the URL for anyone who wants to
 * check it themselves.
 */
export function BriefPronunciationAudio({
  url,
  label = "Brand pronunciation audio",
  className,
}: Readonly<BriefPronunciationAudioProps>) {
  const [failed, setFailed] = useState(false);

  return (
    <div className={cn("space-y-2", className)}>
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        <Volume2 className="h-3 w-3" />
        {label}
      </p>

      {failed ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <p className="font-semibold">This recording could not be loaded.</p>
          <p className="mt-0.5">
            The audio file is no longer available at its stored address.
          </p>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 font-semibold underline underline-offset-2"
          >
            Open the file directly
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      ) : (
        <audio
          controls
          preload="metadata"
          src={url}
          onError={() => setFailed(true)}
          className="h-10 w-full max-w-md"
        >
          Your browser does not support the audio element.
        </audio>
      )}
    </div>
  );
}
