"use client";

import { cn } from "@/lib/utils";
import {
  ADMIN_ORDER_STAGE_SECTIONS,
  STATUS_PILL_STYLE,
} from "@/features/orders/constants";

interface OrderStageSidebarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  tabCounts: Record<string, number>;
  /** Shown under the heading while a search is scoping the counts. */
  searchTerm?: string;
}

/** "All", "Due Today" and "Grace Period" are date windows, not lifecycle
 * statuses, so they have no status pill to borrow a colour from. */
const NON_STATUS_DOT: Record<string, string> = {
  all: "bg-foreground/40",
  // Informational, not yet a warning: the creator still has today.
  dueToday: "bg-[#0aa2d4]",
  grace: "bg-[#c4811a]",
};

function dotClass(key: string) {
  return NON_STATUS_DOT[key] ?? STATUS_PILL_STYLE[key]?.dot ?? "bg-border";
}

/**
 * Every lifecycle stage as its own entry, down the left of the order list.
 *
 * A sidebar rather than the row of tabs this replaced: fifteen stages plus two
 * overview entries do not fit across the top without either wrapping into a
 * block that pushes the table off-screen or scrolling sideways, which hides
 * exactly the late-lifecycle stages (disputes, refunds) an admin is looking
 * for. Down the side they are all visible at once and the section headings
 * carry the order of the lifecycle.
 */
export function OrderStageSidebar({
  activeTab,
  onTabChange,
  tabCounts,
  searchTerm,
}: OrderStageSidebarProps) {
  return (
    <nav
      id="orders-stage-sidebar"
      aria-label="Order stages"
      className="w-full lg:w-[13.5rem] lg:shrink-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto scrollbar-hide rounded-3xl border border-border/50 dark:border-border/10 bg-card dark:bg-card/10 glass-panel shadow-sm"
    >
      <div className="px-4 py-4 border-b border-border/50 dark:border-border/10">
        <h2 className="font-headline font-bold text-sm text-foreground">
          Order Stages
        </h2>
        <p className="mt-0.5 text-[10px] text-muted-foreground leading-snug">
          {searchTerm
            ? `Counts scoped to “${searchTerm}”.`
            : "Counts cover every order, not just this page."}
        </p>
      </div>

      <div className="p-2 space-y-3">
        {ADMIN_ORDER_STAGE_SECTIONS.map((section) => (
          <div key={section.title}>
            <p className="px-3 pt-2 pb-1.5 text-[9px] font-black uppercase tracking-[0.15em] text-muted-foreground/70">
              {section.title}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const isActive = activeTab === item.key;
                const count = tabCounts[item.key] ?? 0;

                return (
                  <li key={item.key}>
                    <button
                      id={`stage-${item.key}`}
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => onTabChange(item.key)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-bold transition-colors duration-150",
                        isActive
                          ? "bg-foreground text-white"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isActive ? "bg-white/70" : dotClass(item.key),
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {item.label}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-[7px] py-px text-[10px] font-extrabold leading-tight tabular-nums",
                          isActive
                            ? "bg-white/20 text-white"
                            : count > 0
                              ? "bg-muted text-muted-foreground"
                              : "bg-transparent text-muted-foreground/40",
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
