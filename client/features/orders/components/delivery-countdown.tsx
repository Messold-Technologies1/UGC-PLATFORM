"use client";

import { useSyncExternalStore } from "react";
import { AlertTriangle, Clock3 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  creatorOwesDelivery,
  getOrderWorkTimeline,
  type DeliveryTimelineInput,
} from "../lib/delivery-timeline";

/**
 * A clock that ticks once a second, as an external store.
 *
 * `useSyncExternalStore` rather than state in an effect: it is the hook meant
 * for subscribing to something outside React, and its server snapshot is what
 * keeps hydration honest — the server cannot know the browser's clock, so it
 * renders no digits and React swaps them in on the client without a mismatch.
 */
function subscribeToSeconds(onTick: () => void) {
  const id = window.setInterval(onTick, 1000);
  return () => window.clearInterval(id);
}

/** Whole seconds since the epoch: a primitive, so React can compare it. */
function currentSecond() {
  return Math.floor(Date.now() / 1000);
}

/** No clock on the server. */
function noSecond() {
  return 0;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatDeadline(value: string) {
  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function partsUntil(target: Date, now: Date) {
  const totalSeconds = Math.max(
    0,
    Math.floor((target.getTime() - now.getTime()) / 1000),
  );
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

function Unit({ value, label }: Readonly<{ value: string; label: string }>) {
  return (
    <div className="flex min-w-[2.75rem] flex-1 flex-col items-center rounded-lg bg-background/80 px-2 py-1.5 sm:flex-none">
      <span className="text-base font-extrabold leading-none tabular-nums text-foreground">
        {value}
      </span>
      <span className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
    </div>
  );
}

/**
 * How long the creator has left to deliver, ticking.
 *
 * The deadline it counts to is whichever one is actually running:
 * `displayDate` is the promised deadline while the order is on time and the
 * grace deadline once that has passed, so this follows the order from brief
 * acceptance through to the end of grace — and through a revision, whose own
 * deadline the same timeline reports.
 *
 * Seconds are shown because the stage turns at an instant, not at midnight: a
 * creator with two hours left should see two hours, not "1 day".
 */
export function DeliveryCountdown({
  order,
  className,
}: Readonly<{
  order: DeliveryTimelineInput;
  className?: string;
}>) {
  const second = useSyncExternalStore(
    subscribeToSeconds,
    currentSecond,
    noSecond,
  );
  const now = second === 0 ? null : new Date(second * 1000);

  const timeline = getOrderWorkTimeline(order, now ?? undefined);
  const { phase, displayDate, isInGrace } = timeline;

  // Only while the creator still owes the delivery. This sits in the page
  // header now rather than inside the upload card, so it is rendered for every
  // phase — and a cancelled or disputed order keeps the deadlines it had, which
  // would otherwise be counted down as if someone were still waiting on it.
  if (order.status && !creatorOwesDelivery(order.status)) return null;

  if (phase === "not_started" || phase === "delivered" || !displayDate) {
    return null;
  }

  const tone = phase === "overdue" ? "overdue" : isInGrace ? "grace" : "active";

  const caption =
    tone === "overdue"
      ? "Past grace period"
      : tone === "grace"
        ? "Grace period ends in"
        : "Time left to deliver";

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between",
        tone === "overdue"
          ? "border-red-200 bg-red-50/70 dark:border-red-900/50 dark:bg-red-950/30"
          : tone === "grace"
            ? "border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/30"
            : "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        {tone === "overdue" ? (
          <AlertTriangle className="size-4 shrink-0 text-red-500" />
        ) : (
          <Clock3
            className={cn(
              "size-4 shrink-0",
              tone === "grace" ? "text-amber-500" : "text-emerald-500",
            )}
          />
        )}
        <div>
          <p
            className={cn(
              "text-sm font-semibold",
              tone === "overdue"
                ? "text-red-900 dark:text-red-300"
                : tone === "grace"
                  ? "text-amber-900 dark:text-amber-300"
                  : "text-emerald-900 dark:text-emerald-300",
            )}
          >
            {caption}
          </p>
          <p className="text-xs text-muted-foreground">
            {/* Past grace, `displayDate` is the grace deadline, not the
                promised one — so it must not be captioned "Due". */}
            {tone === "overdue"
              ? "Grace ended"
              : isInGrace
                ? "Grace ends"
                : "Due"}{" "}
            {/* Like the digits, only once mounted: this is formatted in the
                reader's timezone, which the server cannot know, and rendering
                it server-side made the two disagree and fail hydration. */}
            {now ? formatDeadline(displayDate) : "—"}
          </p>
        </div>
      </div>

      {tone === "overdue" ? (
        <span className="text-sm font-bold text-red-600 dark:text-red-400">
          Overdue
        </span>
      ) : now ? (
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          {(() => {
            const p = partsUntil(new Date(displayDate), now);
            return (
              <>
                <Unit value={pad(p.days)} label="days" />
                <Unit value={pad(p.hours)} label="hrs" />
                <Unit value={pad(p.minutes)} label="min" />
                <Unit value={pad(p.seconds)} label="sec" />
              </>
            );
          })()}
        </div>
      ) : (
        // Pre-mount placeholder, so the box does not resize on hydration.
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          <Unit value="--" label="days" />
          <Unit value="--" label="hrs" />
          <Unit value="--" label="min" />
          <Unit value="--" label="sec" />
        </div>
      )}
    </div>
  );
}
