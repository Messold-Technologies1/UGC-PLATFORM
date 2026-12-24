"use client";

import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EVENT_CATEGORY_LABELS,
  NOTIFICATION_EVENT_CATEGORIES,
} from "../types";
import type { NotificationEventCategory } from "../types";

/** "All", or one of the areas the data actually has rows in. */
export type Area = NotificationEventCategory | "ALL";

/** Narrows a list to one area. Paired with the buttons below. */
export function filterByArea<T>(
  rows: T[],
  area: Area,
  areaOf: (row: T) => NotificationEventCategory,
): T[] {
  return area === "ALL" ? rows : rows.filter((row) => areaOf(row) === area);
}

type AreaFilterProps<T> = {
  /**
   * Everything the screen could show. Decides which buttons exist, so they do
   * not appear and vanish as someone types in the search box next to them — a
   * filter that moves under the cursor is worse than one that sometimes says 0.
   */
  all: T[] | undefined;
  /**
   * The rows the other filters have already left standing. Only the counts
   * read from this, so each button says what picking it would actually give.
   */
  matches: T[];
  /**
   * Where a row's area lives — events carry `category`, templates `area`.
   * Define it at module scope so the counts are not recomputed every render.
   */
  areaOf: (row: T) => NotificationEventCategory;
  value: Area;
  onChange: (area: Area) => void;
};

/**
 * Area buttons for the admin notification screens.
 *
 * The catalog is one flat list of ~50 events and ~90 templates, but nobody
 * arrives asking about all of them: the question is "are the order mails
 * going out" or "is anything reaching agencies". This is that cut, shared by
 * the events list, the template list and the delivery log, so the three
 * screens group the same catalog the same way rather than drifting apart.
 *
 * Area is not the same as recipient: order chat reaches a creator but is an
 * order event, and a listing broadcast reaches creators but is a broadcast.
 * The server derives it — see `catalog/event-categories.ts`.
 */
export function AreaFilter<T>({
  all,
  matches,
  areaOf,
  value,
  onChange,
}: AreaFilterProps<T>) {
  const areas = useMemo(() => {
    const present = new Set((all ?? []).map(areaOf));
    // "Other" is in the list but only shows up if something has fallen outside
    // the five real areas — in practice an event since removed from code.
    return NOTIFICATION_EVENT_CATEGORIES.filter((c) => present.has(c));
  }, [all, areaOf]);

  const counts = useMemo(() => {
    const by = new Map<NotificationEventCategory, number>();
    for (const row of matches) {
      const area = areaOf(row);
      by.set(area, (by.get(area) ?? 0) + 1);
    }
    return by;
  }, [matches, areaOf]);

  // One area is no choice at all.
  if (areas.length < 2) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {(["ALL", ...areas] as Area[]).map((option) => {
        const active = value === option;
        const count =
          option === "ALL" ? matches.length : (counts.get(option) ?? 0);
        return (
          <Button
            key={option}
            type="button"
            size="sm"
            variant={active ? "secondary" : "ghost"}
            aria-pressed={active}
            className={cn(
              "rounded-full",
              active && "ring-border ring-1",
              // An area the search has emptied stays clickable but reads as
              // the dead end it is.
              !active && count === 0 && "text-muted-foreground/60",
            )}
            onClick={() => onChange(option)}
          >
            {option === "ALL" ? "All" : EVENT_CATEGORY_LABELS[option]}
            <span
              className={cn(
                "ml-1.5 tabular-nums",
                active ? "text-foreground/60" : "text-muted-foreground",
              )}
            >
              {count}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
