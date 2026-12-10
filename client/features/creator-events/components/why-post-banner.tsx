"use client";

import { useEffect, useState } from "react";
import { Megaphone, MapPin, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Why a creator should bother posting at all.
 *
 * The page opened straight onto an empty composer. The rail says what makes a
 * good post and the composer header says a post goes live immediately, but
 * nothing said what a creator gets out of it — so the screen read as another
 * form to fill in. This banner answers that before the composer asks for
 * anything.
 *
 * Not dismissible on purpose: it is three lines, it sits above the fold only
 * once per visit, and hiding it would need somewhere to remember that.
 */
const BENEFITS = [
  {
    icon: Megaphone,
    title: "Every brand sees it",
    body: "Your post lands in the feed brands read when they are deciding who to brief.",
  },
  {
    icon: MapPin,
    title: "Work where you already are",
    body: "Say where you will be and what you can shoot there, and the brief comes to you.",
  },
  {
    icon: Zap,
    title: "No waiting to be found",
    body: "You do not need an order or a search ranking first — posting puts you in front of brands today.",
  },
] as const;

const ROTATE_MS = 3800;
const DESKTOP = "(min-width: 40rem)"; // Tailwind's sm breakpoint.

export function WhyPostBanner() {
  const [shown, setShown] = useState(0);

  // Three stacked cards push the composer off a phone screen, so below sm the
  // cards share one grid cell and only one is visible at a time. The timer is
  // the one part CSS cannot do, and it is pointless above sm where all three
  // are on screen together — hence the media query rather than a bare
  // setInterval.
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    let timer: ReturnType<typeof setInterval> | undefined;

    const sync = () => {
      clearInterval(timer);
      if (mq.matches) {
        setShown(0);
        return;
      }
      timer = setInterval(
        () => setShown((i) => (i + 1) % BENEFITS.length),
        ROTATE_MS,
      );
    };

    sync();
    mq.addEventListener("change", sync);
    return () => {
      clearInterval(timer);
      mq.removeEventListener("change", sync);
    };
  }, []);

  return (
    <section
      className="overflow-hidden rounded-gc-lg border border-border bg-gradient-to-br from-gc-brand/10 via-gc-brand/5 to-gc-brand/[0.02] p-5 shadow-pop sm:p-6"
      aria-labelledby="why-post-heading"
    >
      <span className="inline-flex items-center gap-1.5 rounded-full bg-gc-brand px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white">
        <Megaphone className="size-3" aria-hidden="true" />
        Why post here
      </span>

      <h2
        id="why-post-heading"
        className="mt-2.5 text-lg font-extrabold tracking-tight text-gc-ink sm:text-xl"
      >
        Brands check this feed before they go looking for creators.
      </h2>
      <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-gc-muted sm:text-balance">
        A post is the fastest way to tell every brand on GoCollab what you are
        shooting next — and the quickest route to a brief that was never
        advertised.
      </p>

      <ul className="mt-4 grid gap-3 sm:grid-cols-3 sm:gap-4">
        {BENEFITS.map(({ icon: Icon, title, body }, i) => (
          <li
            key={title}
            className={cn(
              // Every card sits in the same cell below sm, so the list is as
              // tall as the tallest card and nothing jumps as they swap.
              // `grid-area:auto` hands them back their own rows, which is both
              // what sm does and what reduced motion falls back to.
              "[grid-area:1/1] transition-opacity duration-500 ease-out",
              "sm:[grid-area:auto] sm:opacity-100",
              "motion-reduce:[grid-area:auto] motion-reduce:opacity-100 motion-reduce:transition-none",
              i === shown
                ? "opacity-100"
                : "pointer-events-none opacity-0 sm:pointer-events-auto motion-reduce:pointer-events-auto",
            )}
          >
            <div className="flex h-full items-start gap-2.5 rounded-gc-md border border-border/60 bg-card/70 p-3.5">
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gc-brand-soft text-gc-tint-rose-ink"
                aria-hidden="true"
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-bold text-gc-ink">
                  {title}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-gc-muted">
                  {body}
                </span>
              </span>
            </div>
          </li>
        ))}
      </ul>

      {/* Tells a phone reader there are three of these, and how far through
          they are. Pointless where all three are already on screen. */}
      <div
        className="mt-3 flex justify-center gap-1.5 sm:hidden motion-reduce:hidden"
        aria-hidden="true"
      >
        {BENEFITS.map(({ title }, i) => (
          <span
            key={title}
            className={cn(
              "h-1.5 rounded-full transition-all duration-500",
              i === shown ? "w-4 bg-gc-brand" : "w-1.5 bg-gc-brand/25",
            )}
          />
        ))}
      </div>
    </section>
  );
}
