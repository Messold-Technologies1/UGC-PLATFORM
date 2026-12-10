"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PortfolioVideoApi } from "@/features/creator-portfolio/api/types";
import { PortfolioCard } from "./portfolio-card";

type DisplayVideo = PortfolioVideoApi & { isIntro?: boolean };

/**
 * The portfolio used to be a grid capped at four tiles, so a creator with
 * eight reels could only ever see half of them from this page. A scroll-snap
 * track shows every one of them without making the card taller: the arrows
 * page it by roughly a viewport, and touch/trackpad swiping works on its own.
 *
 * Deliberately not a library carousel — these tiles each own a <video> with
 * its own play state, and re-mounting them on slide changes (which is what a
 * virtualised track does) would reset playback mid-watch.
 */
export function PortfolioCarousel({ videos }: { videos: DisplayVideo[] }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const sync = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    // Tolerance, not equality: a sub-pixel track width leaves scrollLeft a
    // fraction short of the end, and scroll-snap parks it a pixel or two past
    // zero at rest, which would otherwise light the left arrow on first paint.
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft < max - 4);
  }, []);

  useEffect(() => {
    sync();
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return;
    // Both boxes matter, and for different reasons. The viewport changes with
    // the window; the track changes as the tiles size themselves up after
    // their posters load. Watching only the viewport left the arrows holding
    // the measurement taken before any tile had a width — permanently dead.
    const observer = new ResizeObserver(sync);
    observer.observe(viewport);
    observer.observe(track);
    return () => observer.disconnect();
  }, [sync, videos.length]);

  const page = useCallback((direction: 1 | -1) => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.9, behavior: "smooth" });
  }, []);

  if (videos.length === 0) return null;

  return (
    <div className="relative">
      <div
        ref={viewportRef}
        onScroll={sync}
        className="scrollbar-hide snap-x snap-mandatory overflow-x-auto"
      >
        <div ref={trackRef} className="flex gap-4 pb-1">
          {videos.map((video) => (
            <div
              key={video.id}
              className="w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-[23%]"
            >
              <PortfolioCard video={video} isIntro={video.isIntro} />
            </div>
          ))}
        </div>
      </div>

      <CarouselArrow
        side="left"
        disabled={!canScrollLeft}
        onClick={() => page(-1)}
      />
      <CarouselArrow
        side="right"
        disabled={!canScrollRight}
        onClick={() => page(1)}
      />
    </div>
  );
}

function CarouselArrow({
  side,
  disabled,
  onClick,
}: {
  side: "left" | "right";
  disabled: boolean;
  onClick: () => void;
}) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={
        side === "left" ? "Previous portfolio items" : "More portfolio items"
      }
      className={cn(
        // Pinned to the thumbnail's vertical centre, not the whole block's:
        // the caption rows below each tile would otherwise drag the arrows low.
        "absolute top-[32%] z-20 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-gc-line bg-card text-gc-ink shadow-md transition hover:bg-gc-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        disabled && "pointer-events-none opacity-0",
        side === "left" ? "-left-3" : "-right-3",
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}
