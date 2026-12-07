"use client";

import { useMemo, useState, useRef, useCallback, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CreatorOrderListItem } from "../../api/get-creator-orders";

/**
 * The creator's order tabs, in the order an order passes through them.
 *
 * Labels name the stage an order is AT, matching the journey on the order
 * page itself — "Brief Received" is the same step that page calls Brief
 * Received, and "Brief Accepted" the same one it calls Create Content via the
 * acceptance that starts it. "New Requests" and "Active" described how the
 * work felt rather than where it had got to, and neither word appeared
 * anywhere else in the product.
 *
 * Revisions sits after Delivered because that is when it happens: a revision
 * can only be asked for on something already delivered, so reading the tabs
 * left to right now follows the order rather than jumping back a step.
 *
 * Shipping is two stages, not one, because two different people act: the brand
 * marks the product shipped, and then the creator confirms they have it. The
 * server enforces that order — PRODUCT_SHIPPED is only reachable from
 * BRIEF_ACCEPTED, PRODUCT_RECEIVED only from PRODUCT_SHIPPED — and confirming
 * receipt is what starts the delivery clock, so an order sitting in Product
 * Shipped is waiting on the creator in a way one in Brief Accepted is not.
 * Folding all three into one tab hid that.
 *
 * The labels are the ones STATUS_LABELS already uses for these statuses, so
 * the tab and the badge on the row inside it say the same words.
 *
 * Existing `id`s are deliberately unchanged. They are the `?tab=` value in the
 * URL and the `data-tour` hook the onboarding tour targets, so renaming them
 * would break shared links and silently detach the tour. Note that `active`
 * now holds only BRIEF_ACCEPTED: an old `?tab=active` link still opens, and
 * shows the first of the three stages it used to show.
 */
export const TAB_DEFINITIONS = [
  { id: "all", label: "All Orders", statuses: [] },
  {
    id: "new",
    label: "Brief Received",
    statuses: ["BRIEF_SUBMISSION_PENDING", "BRIEF_SUBMITTED"],
  },
  {
    id: "active",
    label: "Brief Accepted",
    statuses: ["BRIEF_ACCEPTED"],
  },
  {
    id: "shipped",
    label: "Product Shipped",
    statuses: ["PRODUCT_SHIPPED"],
  },
  {
    id: "received",
    label: "Product Received",
    statuses: ["PRODUCT_RECEIVED"],
  },
  {
    id: "delivered",
    label: "Delivered",
    statuses: ["DELIVERED", "REVISION_SUBMITTED"],
  },
  {
    id: "revisions",
    label: "Revisions",
    statuses: ["REVISION_REQUESTED"],
  },
  {
    id: "completed",
    label: "Completed",
    statuses: ["ACCEPTED", "CREATOR_PAYMENT_DONE"],
  },
  {
    id: "dispute",
    label: "Dispute",
    statuses: ["DISPUTED"],
  },
  {
    id: "cancelled",
    label: "Cancelled",
    statuses: ["REJECTED", "REFUNDED", "CANCELLED_CREDITED"],
  },
];

export const CREATOR_ORDERS_TAB_IDS = TAB_DEFINITIONS.map((tab) => tab.id);

export function isCreatorOrdersTab(
  value: string | null,
): value is (typeof TAB_DEFINITIONS)[number]["id"] {
  return value != null && CREATOR_ORDERS_TAB_IDS.includes(value);
}

export function getCreatorOrdersTabForStatus(status?: string): string {
  if (!status) return "new";
  const tab = TAB_DEFINITIONS.find(
    (t) => t.id !== "all" && t.statuses.includes(status),
  );
  return tab?.id ?? "all";
}

export function getCreatorOrdersPageHref(
  orderId: string,
  _status?: string,
): string {
  // Creator orders now open on a dedicated full-page detail view (mirroring the
  // brand order experience) rather than a side panel on the list page.
  return `/creator/orders/${orderId}`;
}

interface CreatorOrdersTabsProps {
  activeTab: string;
  onTabChange: (tabId: string, selectOrderId?: string) => void;
  allItems: CreatorOrderListItem[];
  totalCount?: number;
}

export function CreatorOrdersTabs({
  activeTab,
  onTabChange,
  allItems,
  totalCount,
}: CreatorOrdersTabsProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [navArrows, setNavArrows] = useState({ left: false, right: false });

  const updateNavArrows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setNavArrows({
      left: scrollLeft > 4,
      right: scrollLeft + clientWidth < scrollWidth - 4,
    });
  }, []);

  const scrollTabs = useCallback((dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.max(150, el.clientWidth * 0.5),
      behavior: "smooth",
    });
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateNavArrows();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateNavArrows)
        : null;
    ro?.observe(el);
    el.addEventListener("scroll", updateNavArrows, { passive: true });
    window.addEventListener("resize", updateNavArrows);
    return () => {
      ro?.disconnect();
      el.removeEventListener("scroll", updateNavArrows);
      window.removeEventListener("resize", updateNavArrows);
    };
  }, [updateNavArrows]);

  // Keep the selected tab on screen. The strip scrolls sideways on a phone and
  // these labels name a stage rather than abbreviating it, so landing on
  // ?tab=revisions could otherwise leave the only highlighted tab off the
  // right-hand edge, with nothing to say which list was being shown.
  useEffect(() => {
    scrollRef.current
      ?.querySelector(`[data-tour="creator-orders-tab-${activeTab}"]`)
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [activeTab]);

  const dynamicTabs = useMemo(() => {
    return TAB_DEFINITIONS.map((tab) => {
      let count = 0;
      if (tab.id === "all") {
        count = totalCount ?? allItems.length;
      } else if (tab.id === "new") {
        count = allItems.filter(
          (item) =>
            Boolean(item.order.hasBrief) &&
            tab.statuses.includes(item.order.status as string),
        ).length;
      } else {
        count = allItems.filter((item) =>
          tab.statuses.includes(item.order.status as string),
        ).length;
      }
      return {
        ...tab,
        count,
        active: activeTab === tab.id,
      };
    });
  }, [allItems, activeTab, totalCount]);

  return (
    <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-md border-b border-border/40 pb-px pt-3">
      <div className="relative group/tabs">
        {/* Left Arrow Fade & Button */}
        <div
          className={cn(
            "absolute left-0 top-0 bottom-0 w-16 bg-gradient-to-r from-background via-background/95 to-transparent z-10 flex items-center pl-1 pb-3 transition-opacity duration-200 pointer-events-none",
            navArrows.left ? "opacity-100" : "opacity-0",
          )}
        >
          <button
            type="button"
            onClick={() => scrollTabs(-1)}
            className="h-8 w-8 rounded-full border border-border bg-background shadow-sm flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors pointer-events-auto"
            aria-label="Scroll left"
          >
            <ChevronLeft size={18} />
          </button>
        </div>

        <div
          ref={scrollRef}
          data-tour="creator-orders-tabs"
          className="flex items-center gap-2 sm:gap-6 overflow-x-auto scrollbar-hide relative px-2 sm:px-4"
        >
          {dynamicTabs.map((tab) => (
            <button
              key={tab.id}
              data-tour={`creator-orders-tab-${tab.id}`}
              onClick={() => onTabChange(tab.id)}
              className={cn(
                "flex items-center gap-2 pb-3 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors px-1",
                tab.active
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted",
              )}
            >
              {tab.label}
              <span
                className={cn(
                  "px-2 py-0.5 rounded-full text-xs font-bold",
                  tab.active
                    ? "bg-primary/10 text-primary"
                    : "bg-muted/50 text-muted-foreground",
                )}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Right Arrow Fade & Button */}
        <div
          className={cn(
            "absolute right-0 top-0 bottom-0 w-16 bg-gradient-to-l from-background via-background/95 to-transparent z-10 flex items-center justify-end pr-1 pb-3 transition-opacity duration-200 pointer-events-none",
            navArrows.right ? "opacity-100" : "opacity-0",
          )}
        >
          <button
            type="button"
            onClick={() => scrollTabs(1)}
            className="h-8 w-8 rounded-full border border-border bg-background shadow-sm flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors pointer-events-auto"
            aria-label="Scroll right"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
