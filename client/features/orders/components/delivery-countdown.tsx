"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { AlertTriangle, Clock3 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  creatorOwesDelivery,
  getDeliveryUrgency,
  getOrderWorkTimeline,
  type DeliveryTimelineInput,
  type DeliveryUrgency,
} from "../lib/delivery-timeline";

/**
 * A clock that ticks once a second, as an external store.
 *
 * `useSyncExternalStore` rather than state in an effect: it is the hook meant
 * for subscribing to something outside React, and its server snapshot is what
 * keeps hydration honest — the server cannot know the browser's clock, so it
 * renders no digits and React swaps them in on the client without a mismatch.
 */
const tickListeners = new Set<() => void>();
let tickTimer: number | null = null;

function subscribeToSeconds(onTick: () => void) {
  tickListeners.add(onTick);
  // One interval for the page, not one per countdown: a list of orders mounts
  // a countdown per row, and each keeping its own timer would wake the tab a
  // dozen times a second to do the same thing.
  tickTimer ??= window.setInterval(() => {
    for (const listener of tickListeners) listener();
  }, 1000);

  return () => {
    tickListeners.delete(onTick);
    if (tickListeners.size === 0 && tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
  };
}

/** Whole seconds since the epoch: a primitive, so React can compare it. */
function currentSecond() {
  return Math.floor(Date.now() / 1000);
}

/** No clock on the server. */
function noSecond() {
  return 0;
}

/**
 * One palette per urgency, read by both countdowns.
 *
 * Green while there is room, amber inside the last day, red once the promised
 * deadline has passed — grace is already late, so it does not get the gentler
 * colour. Past grace stays red and swaps the digits for a flat "Overdue",
 * because there is nothing left to count down to.
 */
const TONE = {
  steady: {
    box: "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30",
    icon: "text-emerald-500",
    heading: "text-emerald-900 dark:text-emerald-300",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
  urgent: {
    box: "border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/30",
    icon: "text-amber-500",
    heading: "text-amber-900 dark:text-amber-300",
    chip: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
  },
  grace: {
    box: "border-red-200 bg-red-50/70 dark:border-red-900/50 dark:bg-red-950/30",
    icon: "text-red-500",
    heading: "text-red-900 dark:text-red-300",
    chip: "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300",
  },
  overdue: {
    box: "border-red-200 bg-red-50/70 dark:border-red-900/50 dark:bg-red-950/30",
    icon: "text-red-500",
    heading: "text-red-900 dark:text-red-300",
    chip: "border-red-300 bg-red-100 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300",
  },
} as const satisfies Record<DeliveryUrgency, Record<string, string>>;

function headingFor(tone: DeliveryUrgency) {
  if (tone === "overdue") return "Past grace period";
  if (tone === "grace") return "Grace period ends in";
  return "Time left to deliver";
}

/** The same wording, cut to fit a list row. */
function captionFor(tone: DeliveryUrgency) {
  if (tone === "overdue") return "Grace period ended";
  if (tone === "grace") return "Grace ends in";
  return "Left to deliver";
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
  const { phase, displayDate } = timeline;

  // Only while the creator still owes the delivery. This sits in the page
  // header now rather than inside the upload card, so it is rendered for every
  // phase — and a cancelled or disputed order keeps the deadlines it had, which
  // would otherwise be counted down as if someone were still waiting on it.
  if (order.status && !creatorOwesDelivery(order.status)) return null;

  if (phase === "not_started" || phase === "delivered" || !displayDate) {
    return null;
  }

  // Before mount there is no clock, so no honest urgency either: the box opens
  // in its calm colour and takes the real one on the first tick, the same way
  // the digits arrive.
  const tone = now ? getDeliveryUrgency(timeline, now) : "steady";
  const styles = TONE[tone];

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between",
        styles.box,
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        {tone === "overdue" ? (
          <AlertTriangle className={cn("size-4 shrink-0", styles.icon)} />
        ) : (
          <Clock3 className={cn("size-4 shrink-0", styles.icon)} />
        )}
        <div>
          <p className={cn("text-sm font-semibold", styles.heading)}>
            {headingFor(tone)}
          </p>
          <p className="text-xs text-muted-foreground">
            {/* Past grace, `displayDate` is the grace deadline, not the
                promised one — so it must not be captioned "Due". */}
            {tone === "overdue"
              ? "Grace ended"
              : tone === "grace"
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

/** The two most useful units, largest first — short enough for a list row. */
function compactRemaining(target: Date, now: Date): string {
  const { days, hours, minutes, seconds } = partsUntil(target, now);
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(minutes)}m`;
  if (hours > 0) return `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  return `${pad(minutes)}m ${pad(seconds)}s`;
}

/**
 * The same clock as {@link DeliveryCountdown}, sized for an order list row.
 *
 * Rendered as a tinted pill rather than plain text, because in a row it is
 * competing with the brand, the package, the payout and a status badge — the
 * one number a creator scans the list for should not be the quietest thing on
 * the line. It carries the same colour the header box would, so a row the
 * creator is late on reads red at a glance.
 *
 * Renders `fallback` — whatever the row showed before — until it is mounted
 * and only while the order actually has a delivery clock. Deciding that on the
 * server would be guesswork: the phase depends on the current time, so the row
 * would be built one way in the HTML and another in the browser, and React
 * would throw the list away and rebuild it.
 */
export function DeliveryCountdownInline({
  order,
  fallback,
  align = "end",
}: Readonly<{
  order: DeliveryTimelineInput;
  fallback: ReactNode;
  align?: "start" | "end";
}>) {
  const second = useSyncExternalStore(
    subscribeToSeconds,
    currentSecond,
    noSecond,
  );
  const now = second === 0 ? null : new Date(second * 1000);

  const timeline = getOrderWorkTimeline(order, now ?? undefined);
  const { phase, displayDate } = timeline;

  // "overdue" joins the running phases here: the row has to say so in its own
  // colour, and the plain grey text it used to fall back to did not.
  const hasClock =
    phase === "promised" || phase === "grace" || phase === "overdue";
  if (!now || !displayDate || !hasClock) return <>{fallback}</>;
  if (order.status && !creatorOwesDelivery(order.status))
    return <>{fallback}</>;

  const tone = getDeliveryUrgency(timeline, now);
  const styles = TONE[tone];

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col",
        align === "end" ? "items-end text-right" : "items-start",
      )}
    >
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1",
          styles.chip,
        )}
      >
        {tone === "overdue" ? (
          <AlertTriangle className="size-3.5 shrink-0" />
        ) : (
          <Clock3 className="size-3.5 shrink-0" />
        )}
        <span className="text-sm font-bold leading-none tabular-nums">
          {tone === "overdue"
            ? "Overdue"
            : compactRemaining(new Date(displayDate), now)}
        </span>
      </span>
      <span className="mt-1 text-[11px] font-medium text-muted-foreground">
        {captionFor(tone)}
      </span>
    </div>
  );
}
