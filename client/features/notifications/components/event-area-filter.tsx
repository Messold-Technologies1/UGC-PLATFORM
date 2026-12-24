"use client";

import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EVENT_CATEGORY_LABELS,
  NOTIFICATION_EVENT_CATEGORIES,
} from "../types";
import type {
  NotificationEventCategory,
  NotificationEventSummary,
} from "../types";

/** "All", or one of the areas the catalog actually has events in. */
export type EventArea = NotificationEventCategory | "ALL";

/** Narrows a list to one area. Paired with the buttons below. */
export function filterByArea<T extends { category: NotificationEventCategory }>(
  rows: T[],
  area: EventArea,
): T[] {
  return area === "ALL" ? rows : rows.filter((row) => row.category === area);
}

type EventAreaFilterProps = {
  /**
   * The whole catalog. Decides which buttons exist, so they do not appear and
   * vanish as someone types in the search box next to them — a filter that
   * moves under the cursor is worse than one that sometimes says 0.
   */
  events: NotificationEventSummary[] | undefined;
  /**
   * The rows the other filters have already left standing. Only the counts
   * read from this, so each button says what picking it would actually give.
   */
  matches: NotificationEventSummary[];
  value: EventArea;
  onChange: (area: EventArea) => void;
};

/**
 * Area buttons for the admin event screens.
 *
 * The catalog is one flat list of ~50 events, but nobody arrives asking about
 * all of them: the question is "are the order mails going out" or "is anything
 * reaching agencies". This is that cut, shared by the events list and the
 * delivery log so the two screens group the catalog the same way.
 *
 * Area is not the same as recipient: order chat reaches a creator but is an
 * order event, and a listing broadcast reaches creators but is a broadcast.
 * The server derives it from the event key — see `catalog/event-categories.ts`.
 */
export function EventAreaFilter({
  events,
  matches,
  value,
  onChange,
}: EventAreaFilterProps) {
  const areas = useMemo(() => {
    const present = new Set((events ?? []).map((event) => event.category));
    // "Other" is in the list but only shows up if something has fallen outside
    // the five real areas — in practice an event since removed from code.
    return NOTIFICATION_EVENT_CATEGORIES.filter((c) => present.has(c));
  }, [events]);

  const counts = useMemo(() => {
    const by = new Map<NotificationEventCategory, number>();
    for (const event of matches) {
      by.set(event.category, (by.get(event.category) ?? 0) + 1);
    }
    return by;
  }, [matches]);

  // One area is no choice at all.
  if (areas.length < 2) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {(["ALL", ...areas] as EventArea[]).map((option) => {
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
