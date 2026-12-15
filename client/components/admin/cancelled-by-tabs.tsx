"use client";

import { cn } from "@/lib/utils";

/** The side a termination is attributed to, or "all" for no narrowing. */
export type CancelledByFilter = "all" | "CREATOR" | "BRAND";

export const CANCELLED_BY_VALUES: readonly CancelledByFilter[] = [
  "all",
  "CREATOR",
  "BRAND",
];

/**
 * Reads a `by` URL param into a filter, defaulting anything unrecognised to
 * "all" so a hand-edited link cannot put the list in a state the tabs cannot
 * show.
 */
export function parseCancelledBy(raw: string | null): CancelledByFilter {
  return raw === "CREATOR" || raw === "BRAND" ? raw : "all";
}

interface CancelledByTabsProps {
  value: CancelledByFilter;
  onChange: (next: CancelledByFilter) => void;
  counts: { all: number; creator: number; brand: number };
}

const TABS: ReadonlyArray<{
  key: CancelledByFilter;
  label: string;
  countKey: "all" | "creator" | "brand";
}> = [
  { key: "all", label: "All", countKey: "all" },
  { key: "CREATOR", label: "Cancelled by Creator", countKey: "creator" },
  { key: "BRAND", label: "Cancelled by Brand", countKey: "brand" },
];

/**
 * Splits a cancellation stage by the side that ended the order.
 *
 * Every termination records which side it is attributed to
 * (`Order.cancelledOnBehalfOf`), but the list had no way to ask: telling a
 * brand's cancellation from a creator's brief rejection meant reading the
 * Actioned By column row by row. These sit directly above the table rather
 * than in the stage sidebar, because they narrow the stage already chosen
 * there instead of being stages of their own.
 */
export function CancelledByTabs({
  value,
  onChange,
  counts,
}: Readonly<CancelledByTabsProps>) {
  // The two sides need not sum to the stage total — an order terminated with
  // no attributed side (the admin refund path) is in neither — so say so
  // rather than leave the arithmetic looking broken.
  const attributed = counts.creator + counts.brand;
  const unattributed = Math.max(0, counts.all - attributed);

  return (
    <div className="flex flex-col gap-2">
      <div
        role="tablist"
        aria-label="Filter cancellations by who ended the order"
        className="flex w-full flex-wrap gap-1.5 rounded-[14px] border border-border bg-card p-1.5 shadow-sm"
      >
        {TABS.map((tab) => {
          const isActive = value === tab.key;
          const count = counts[tab.countKey];

          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.key)}
              className={cn(
                "flex min-w-[8rem] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-4 py-2.5 text-[13px] font-bold transition-colors duration-150 whitespace-nowrap",
                isActive
                  ? "bg-foreground text-white"
                  : "bg-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
              <span
                className={cn(
                  "rounded-full px-[7px] py-px text-[11px] font-extrabold leading-tight tabular-nums",
                  isActive
                    ? "bg-white/20 text-white"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {unattributed > 0 ? (
        <p className="px-1 text-[11px] text-muted-foreground">
          {unattributed} of these {counts.all} record no side — they were ended
          without a brand or creator attribution, so they appear only under All.
        </p>
      ) : null}
    </div>
  );
}
