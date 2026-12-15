"use client";

import { cn } from "@/lib/utils";

/** How a termination came about, or "all" for no narrowing. */
export type CancelledByFilter = "all" | "CREATOR" | "BRAND" | "DISPUTE";

export const CANCELLED_BY_VALUES: readonly CancelledByFilter[] = [
  "all",
  "CREATOR",
  "BRAND",
  "DISPUTE",
];

/**
 * Reads a `by` URL param into a filter, defaulting anything unrecognised to
 * "all" so a hand-edited link cannot put the list in a state the tabs cannot
 * show.
 */
export function parseCancelledBy(raw: string | null): CancelledByFilter {
  return raw === "CREATOR" || raw === "BRAND" || raw === "DISPUTE"
    ? raw
    : "all";
}

/** Human wording for a side, for empty states and the like. */
export const CANCELLED_BY_DESCRIPTION: Record<
  Exclude<CancelledByFilter, "all">,
  string
> = {
  BRAND: "cancelled by the brand",
  CREATOR: "rejected by the creator",
  DISPUTE: "closed by a dispute ruling",
};

interface CancelledByTabsProps {
  value: CancelledByFilter;
  onChange: (next: CancelledByFilter) => void;
  counts: { all: number; creator: number; brand: number; dispute: number };
}

const TABS: ReadonlyArray<{
  key: CancelledByFilter;
  label: string;
  countKey: "all" | "creator" | "brand" | "dispute";
}> = [
  { key: "all", label: "All", countKey: "all" },
  { key: "CREATOR", label: "Cancelled by Creator", countKey: "creator" },
  { key: "BRAND", label: "Cancelled by Brand", countKey: "brand" },
  { key: "DISPUTE", label: "Cancelled via Dispute", countKey: "dispute" },
];

/**
 * Splits a cancellation stage by how the order ended.
 *
 * Three routes land in the same stage: the brand cancels, the creator rejects
 * the brief, or an admin resolves a dispute in the brand's favour. The first
 * two record a side (`Order.cancelledOnBehalfOf`); the third deliberately
 * does not, because nobody cancelled — the money moved on a ruling — so it is
 * matched by its resolved dispute instead. Telling them apart used to mean
 * reading the Actioned By column row by row. These sit directly above the
 * table rather than in the stage sidebar, because they narrow the stage
 * already chosen there instead of being stages of their own.
 */
export function CancelledByTabs({
  value,
  onChange,
  counts,
}: Readonly<CancelledByTabsProps>) {
  // The three routes are disjoint but need not sum to the stage total: an
  // order ended with no side and no resolved dispute — legacy rows written
  // before the dispute ruling was mirrored onto the order — is in none of
  // them, so say so rather than leave the arithmetic looking broken.
  const accounted = counts.creator + counts.brand + counts.dispute;
  const unattributed = Math.max(0, counts.all - accounted);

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
          {unattributed} of these {counts.all} match none of the three routes —
          they were ended without an attributed side and without a resolved
          dispute, so they appear only under All.
        </p>
      ) : null}
    </div>
  );
}
