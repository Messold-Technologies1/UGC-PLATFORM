"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import OrderRow from "@/components/admin/OrderRow";
import { OrderStageSidebar } from "@/components/admin/order-stage-sidebar";
import {
  CancelledByTabs,
  CANCELLED_BY_DESCRIPTION,
  parseCancelledBy,
  type CancelledByFilter,
} from "@/components/admin/cancelled-by-tabs";
import {
  ADMIN_ORDER_STAGE_GROUPS,
  ADMIN_ORDER_STAGE_TABS,
  STATUS_TAB_GROUPS,
  tabCountsFromStatusCounts,
} from "@/features/orders/constants";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { AdminCreatorListSearch } from "@/features/admin/components/admin-creator-list-search";
import { useAdminOrdersQuery } from "@/features/admin/hooks/use-admin-orders-query";

function OrderTableSkeleton({ rows }: { rows: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, index) => (
        <tr key={index} className="border-b border-border/10">
          <td className="px-6 py-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-4">
                <Skeleton className="h-12 w-12 rounded-full" />
                <Skeleton className="h-8 w-px" />
                <Skeleton className="h-10 w-10 rounded-md" />
              </div>
              <div className="flex gap-4">
                <div className="space-y-2">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-2 w-12" />
                </div>
                <Skeleton className="h-6 w-px" />
                <div className="space-y-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-2 w-10" />
                </div>
              </div>
            </div>
          </td>
          <td className="px-6 py-6">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="mt-2 h-3 w-24" />
          </td>
          <td className="px-6 py-6">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-2 h-3 w-20" />
          </td>
          <td className="px-6 py-6">
            <div className="flex flex-col gap-2">
              {Array.from({ length: 3 }).map((_, line) => (
                <div key={line} className="space-y-1">
                  <Skeleton className="h-2 w-20" />
                  <Skeleton className="h-3 w-24" />
                </div>
              ))}
            </div>
          </td>
          <td className="px-6 py-6">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-2 h-3 w-16" />
          </td>
          <td className="px-6 py-6">
            <Skeleton className="h-6 w-28 rounded-full" />
          </td>
          <td className="px-6 py-6">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2 h-2 w-16" />
          </td>
          <td className="px-6 py-6">
            <div className="flex justify-end gap-2">
              <Skeleton className="h-9 w-9 rounded-lg" />
              <Skeleton className="h-9 w-9 rounded-lg" />
              <Skeleton className="h-9 w-9 rounded-lg" />
            </div>
          </td>
        </tr>
      ))}
    </>
  );
}

/** Page sizes the rows-per-page picker offers; anything else in the URL is
 * ignored rather than trusted, so a hand-edited link cannot ask the API for
 * an arbitrary page size. */
const LIMIT_OPTIONS = [5, 10, 20, 50];

export default function OrderManagement() {
  // The list's position lives in the URL, not in component state.
  //
  // Opening an order and coming back used to land on All Orders, page 1, with
  // the search cleared — so working through a filtered stage meant re-filtering
  // after every single order. The browser restores a URL; it cannot restore a
  // useState. Written with replace() so filtering does not fill the history
  // with every intermediate tab, while the row's push() still leaves exactly
  // one entry to come back to.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const writeParams = useCallback(
    (next: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(next)) {
        if (value === null || value === "") params.delete(key);
        else params.set(key, value);
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [router, pathname, searchParams],
  );

  const activeTab = searchParams.get("stage") ?? "all";
  const pageParam = Number(searchParams.get("page"));
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const limitParam = Number(searchParams.get("limit"));
  const limit = LIMIT_OPTIONS.includes(limitParam) ? limitParam : 5;

  const setPage = useCallback(
    (next: number | ((current: number) => number)) => {
      const value = typeof next === "function" ? next(page) : next;
      writeParams({ page: value <= 1 ? null : String(value) });
    },
    [page, writeParams],
  );

  // The search box keeps local state so typing stays instant; the URL is
  // mirrored alongside it so the term survives the trip to an order and back.
  const [search, setSearchValue] = useState(() => searchParams.get("q") ?? "");
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [dueTodayCount, setDueTodayCount] = useState(0);
  const [gracePeriodCount, setGracePeriodCount] = useState(0);
  const [overdueCount, setOverdueCount] = useState(0);
  const [awaitingShipmentCount, setAwaitingShipmentCount] = useState(0);
  const [cancelledByBrandCount, setCancelledByBrandCount] = useState(0);
  const [cancelledByCreatorCount, setCancelledByCreatorCount] = useState(0);
  const [cancelledViaDisputeCount, setCancelledViaDisputeCount] = useState(0);

  // Filter and paginate the list on the server. Tab badges use statusCounts /
  // gracePeriodCount, which are aggregates over every order (not this page).
  const isDueTodayTab = activeTab === "dueToday";
  const isGraceTab = activeTab === "grace";
  const isOverdueTab = activeTab === "overdue";
  const isAwaitingShippingTab = activeTab === "awaitingShipping";
  // Who-cancelled narrows one stage only. Read off the URL like the rest of
  // the list's position, and ignored elsewhere so a stale `by` left in a
  // link cannot silently filter a stage that has no such tabs.
  const showsCancelledByTabs = activeTab === "CANCELLED_CREDITED";
  // Why an order ended is only ever filled in on a stage it ended at, so the
  // column rides along with those stages instead of taking width on every
  // other one to render a dash. The shared grouping keeps it from drifting
  // away from the statuses OrderRow treats as terminations.
  const showsCancellationReason = STATUS_TAB_GROUPS.cancelled.includes(
    activeTab as (typeof STATUS_TAB_GROUPS.cancelled)[number],
  );
  const columnCount = showsCancellationReason ? 8 : 7;
  const cancelledBy: CancelledByFilter = showsCancelledByTabs
    ? parseCancelledBy(searchParams.get("by"))
    : "all";
  const activeStatuses =
    isDueTodayTab ||
    isGraceTab ||
    isOverdueTab ||
    isAwaitingShippingTab ||
    activeTab === "all"
      ? []
      : (ADMIN_ORDER_STAGE_GROUPS[activeTab] ?? []);
  const trimmedSearch = search.trim();
  const { data, isLoading, isError, isFetching } = useAdminOrdersQuery({
    page,
    limit,
    statuses: activeStatuses.length > 0 ? activeStatuses.join(",") : undefined,
    dueToday: isDueTodayTab ? true : undefined,
    inGracePeriod: isGraceTab ? true : undefined,
    overdue: isOverdueTab ? true : undefined,
    awaitingProductShipment: isAwaitingShippingTab ? true : undefined,
    cancelledBy: cancelledBy === "all" ? undefined : cancelledBy,
    search: trimmedSearch || undefined,
  });

  useEffect(() => {
    if (data?.statusCounts) setStatusCounts(data.statusCounts);
    if (typeof data?.dueTodayCount === "number") {
      setDueTodayCount(data.dueTodayCount);
    }
    if (typeof data?.gracePeriodCount === "number") {
      setGracePeriodCount(data.gracePeriodCount);
    }
    if (typeof data?.overdueCount === "number") {
      setOverdueCount(data.overdueCount);
    }
    if (typeof data?.awaitingProductShipmentCount === "number") {
      setAwaitingShipmentCount(data.awaitingProductShipmentCount);
    }
    if (typeof data?.cancelledByBrandCount === "number") {
      setCancelledByBrandCount(data.cancelledByBrandCount);
    }
    if (typeof data?.cancelledByCreatorCount === "number") {
      setCancelledByCreatorCount(data.cancelledByCreatorCount);
    }
    if (typeof data?.cancelledViaDisputeCount === "number") {
      setCancelledViaDisputeCount(data.cancelledViaDisputeCount);
    }
  }, [
    data?.statusCounts,
    data?.dueTodayCount,
    data?.gracePeriodCount,
    data?.overdueCount,
    data?.awaitingProductShipmentCount,
    data?.cancelledByBrandCount,
    data?.cancelledByCreatorCount,
    data?.cancelledViaDisputeCount,
  ]);

  const items = useMemo(() => data?.items ?? [], [data?.items]);

  const tabCounts = useMemo(() => {
    const counts = tabCountsFromStatusCounts(
      statusCounts,
      ADMIN_ORDER_STAGE_TABS,
      ADMIN_ORDER_STAGE_GROUPS,
    );
    // These three cut across statuses rather than being one, so each badge
    // comes from its own API aggregate instead of the per-status counts.
    counts.dueToday = dueTodayCount;
    counts.grace = gracePeriodCount;
    counts.overdue = overdueCount;
    counts.awaitingShipping = awaitingShipmentCount;
    return counts;
  }, [
    statusCounts,
    dueTodayCount,
    gracePeriodCount,
    overdueCount,
    awaitingShipmentCount,
  ]);

  function handleTabChange(tab: string) {
    // One write, not two: each writeParams builds its query from the current
    // searchParams, so a second call in the same handler would discard what
    // the first had just set.
    writeParams({ stage: tab === "all" ? null : tab, page: null, by: null });
  }

  function handleCancelledByChange(next: CancelledByFilter) {
    writeParams({ by: next === "all" ? null : next, page: null });
  }

  function handleSearchChange(next: string) {
    const wasSearching = trimmedSearch.length > 0;
    const isSearching = next.trim().length > 0;
    setSearchValue(next);
    writeParams({
      q: next.trim() || null,
      // Page 3 of the old result set is rarely page 3 of the new one, and is
      // usually past its end — a search that lands on "no orders" when matches
      // exist reads as a broken search.
      page: null,
      // A search is meant to reach every stage. Started from inside a stage tab
      // it would otherwise answer out of that one stage, hiding the order the
      // admin is after behind a tab they have no reason to suspect. Only on the
      // way INTO a search, so a stage picked while already searching sticks.
      ...(!wasSearching && isSearching ? { stage: null, by: null } : {}),
    });
  }

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const showingStart = items.length === 0 ? 0 : (page - 1) * limit + 1;
  const showingEnd = Math.min(page * limit, total);

  return (
    <div className="px-8 pb-8 pt-1 xl:px-10 xl:pb-10 2xl:px-12 2xl:pb-12 max-w-[1800px] mx-auto space-y-6 group selection-active">
      {/* Search sits ABOVE the tabs because it scopes them: the term reaches
          the status counts, so the row of badges under it is the answer to
          "which stage is this order in?" rather than a filter applied first. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {trimmedSearch
            ? `Searching every stage for “${trimmedSearch}” — the counts below show where the matches are.`
            : "Search every stage by brand, creator, agency, or order ID."}
        </p>
        <AdminCreatorListSearch
          value={search}
          onChange={handleSearchChange}
          isLoading={isFetching && !isLoading}
          placeholder="Search brand, creator, agency, or order ID…"
          className="relative w-full sm:w-[26rem]"
        />
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <OrderStageSidebar
          activeTab={activeTab}
          onTabChange={handleTabChange}
          tabCounts={tabCounts}
          searchTerm={trimmedSearch || undefined}
        />

        <div className="min-w-0 flex-1 space-y-6">
          {showsCancelledByTabs ? (
            <CancelledByTabs
              value={cancelledBy}
              onChange={handleCancelledByChange}
              counts={{
                all: tabCounts.CANCELLED_CREDITED ?? 0,
                creator: cancelledByCreatorCount,
                brand: cancelledByBrandCount,
                dispute: cancelledViaDisputeCount,
              }}
            />
          ) : null}

          <section className="bg-card dark:bg-card/10 border border-border/50 dark:border-border/10 rounded-3xl overflow-hidden glass-panel shadow-sm">
            <div className="px-8 py-6 bg-muted/50 dark:bg-card/20 border-b border-border/50 dark:border-border/10">
              <h3 className="font-headline font-bold text-xl text-foreground">
                Recent Transactions
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Creator and brand snapshots are loaded from the admin orders
                API.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table
                className={cn(
                  "w-full text-left border-collapse",
                  showsCancellationReason ? "min-w-[1440px]" : "min-w-[1280px]",
                )}
              >
                <thead className="bg-muted/50 dark:bg-card/30 text-[11px] text-muted-foreground uppercase tracking-[0.15em] font-black whitespace-nowrap">
                  <tr>
                    <th className="px-6 py-4">Creator & Brand</th>
                    {showsCancellationReason ? (
                      <th className="px-6 py-4 w-[15rem]">
                        Cancellation Reason
                      </th>
                    ) : null}
                    <th className="px-6 py-4">Package Details</th>
                    <th className="px-6 py-4">Order Total</th>
                    <th className="px-6 py-4">Stage Date</th>
                    <th className="px-6 py-4">Due Date</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Actioned By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/10">
                  {isLoading && <OrderTableSkeleton rows={limit} />}

                  {!isLoading && isError && (
                    <tr>
                      <td
                        colSpan={columnCount}
                        className="px-6 py-20 text-center text-sm text-muted-foreground"
                      >
                        We could not load the order list right now. Try again
                        shortly.
                      </td>
                    </tr>
                  )}

                  {!isLoading && !isError && items.length === 0 && (
                    <tr>
                      <td
                        colSpan={columnCount}
                        className="px-6 py-20 text-center text-sm text-muted-foreground"
                      >
                        {trimmedSearch
                          ? `No orders match “${trimmedSearch}”${
                              activeTab === "all" ? "" : " in this stage"
                            }.`
                          : isDueTodayTab
                            ? "No orders are due today."
                            : isGraceTab
                              ? "No orders are currently in their grace period."
                              : isOverdueTab
                                ? "No orders are past their grace deadline."
                                : isAwaitingShippingTab
                                  ? "No orders are waiting on a product shipment."
                                  : cancelledBy !== "all"
                                    ? `No orders in this stage were ${CANCELLED_BY_DESCRIPTION[cancelledBy]}.`
                                    : "No orders are available yet."}
                      </td>
                    </tr>
                  )}

                  {!isLoading &&
                    !isError &&
                    items.map((item, index) => (
                      <OrderRow
                        key={item.order.id}
                        order={item.order}
                        creator={item.creator}
                        brand={item.brand}
                        cancelledByActor={item.cancelledByActor}
                        briefAcceptedByActor={item.briefAcceptedByActor}
                        delay={index * 60}
                        showCancellationReason={showsCancellationReason}
                      />
                    ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="flex flex-col md:flex-row items-center justify-between border-t border-border/50 pt-8 mt-12 pb-20 gap-6">
            <div className="flex items-center justify-center md:justify-start space-x-4 min-w-[150px] w-full md:w-auto">
              <div className="flex items-center space-x-1">
                <span className="text-sm text-muted-foreground">Page</span>
                <span className="text-sm font-bold text-foreground">
                  {page}
                </span>
                <span className="text-sm text-muted-foreground">
                  of {totalPages}
                </span>
              </div>
              <span className="text-xs text-muted-foreground font-bold border-l border-border uppercase tracking-widest whitespace-nowrap pl-4">
                Showing: {showingStart}-{showingEnd} of {total} results
              </span>
            </div>

            <div className="flex-1 flex justify-center w-full">
              <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      onClick={(event: MouseEvent) => {
                        event.preventDefault();
                        setPage((current) => Math.max(1, current - 1));
                      }}
                      disabled={page <= 1}
                    />
                  </PaginationItem>

                  {Array.from({ length: totalPages }).map((_, index) => {
                    const pageNumber = index + 1;

                    if (
                      pageNumber === 1 ||
                      pageNumber === totalPages ||
                      (pageNumber >= page - 1 && pageNumber <= page + 1)
                    ) {
                      return (
                        <PaginationItem key={pageNumber}>
                          <PaginationLink
                            href="#"
                            isActive={page === pageNumber}
                            onClick={(event: MouseEvent) => {
                              event.preventDefault();
                              setPage(pageNumber);
                            }}
                          >
                            {pageNumber}
                          </PaginationLink>
                        </PaginationItem>
                      );
                    }

                    if (pageNumber === page - 2 || pageNumber === page + 2) {
                      return (
                        <PaginationItem key={pageNumber}>
                          <PaginationEllipsis />
                        </PaginationItem>
                      );
                    }

                    return null;
                  })}

                  <PaginationItem>
                    <PaginationNext
                      onClick={(event: MouseEvent) => {
                        event.preventDefault();
                        setPage((current) => Math.min(totalPages, current + 1));
                      }}
                      disabled={page >= totalPages}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            </div>

            <div className="flex items-center space-x-2 min-w-[150px] justify-center md:justify-end w-full md:w-auto">
              <span className="text-xs text-muted-foreground font-bold uppercase tracking-widest whitespace-nowrap">
                Rows per page:
              </span>
              <Select
                value={limit.toString()}
                onValueChange={(value) => {
                  writeParams({
                    limit: Number(value) === 5 ? null : value,
                    page: null,
                  });
                }}
              >
                <SelectTrigger className="w-[75px] h-8 bg-background/50 border border-border/50 hover:border-border font-bold text-xs focus:ring-1 focus:ring-primary/40 gap-1 px-2.5 transition-colors rounded-lg">
                  <SelectValue placeholder={limit.toString()} />
                </SelectTrigger>
                <SelectContent align="end" className="min-w-[75px]">
                  <SelectItem
                    value="5"
                    className="text-xs font-bold cursor-pointer"
                  >
                    5
                  </SelectItem>
                  <SelectItem
                    value="10"
                    className="text-xs font-bold cursor-pointer"
                  >
                    10
                  </SelectItem>
                  <SelectItem
                    value="20"
                    className="text-xs font-bold cursor-pointer"
                  >
                    20
                  </SelectItem>
                  <SelectItem
                    value="50"
                    className="text-xs font-bold cursor-pointer"
                  >
                    50
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
