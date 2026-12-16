import type { MouseEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { AdminOrderListItemDto } from "@/features/admin/types";
import {
  STATUS_COLORS,
  STATUS_LABELS,
  STATUS_TAB_GROUPS,
} from "@/features/orders/constants";
import {
  creatorOwesDelivery,
  getOrderWorkTimeline,
  getPromisedDeliveryDueAt,
} from "@/features/orders/lib/delivery-timeline";
import { getOrderStageDate } from "@/features/orders/lib/order-stage-date";
import { resolveOrderTotalInr } from "@/features/orders/lib/creator-payout";
import { AdminOrderRowActions } from "@/features/admin/components/admin-order-row-actions";

interface OrderRowProps extends AdminOrderListItemDto {
  delay?: number;
  /**
   * Render the cancellation-reason cell. Driven by the stage the list is on
   * rather than by the row, so every row in a page has the same number of
   * cells as the header — and so the column does not take width on the stages
   * where it would read "—" all the way down.
   */
  showCancellationReason?: boolean;
}

function initials(value?: string | null) {
  if (!value?.trim()) return "?";
  return value
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
  }).format(Number.isFinite(amount) ? amount : 0);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

/**
 * A deadline, with the time of day it falls at.
 *
 * The hour is shown because the stage an order sits in turns at that moment,
 * not at midnight: an order dated today can already be in grace, and without
 * the hour the row looks like it is contradicting itself.
 */
function formatDeadline(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function OrderRow({
  order,
  creator,
  brand,
  cancelledByActor,
  briefAcceptedByActor,
  delay = 0,
  showCancellationReason = false,
}: OrderRowProps) {
  const router = useRouter();
  const listQuery = useSearchParams().toString();
  const statusClass =
    STATUS_COLORS[order.status] ??
    "bg-muted text-muted-foreground border-border";
  const statusLabel =
    STATUS_LABELS[order.status] ?? order.status.replaceAll("_", " ");
  const brandLabel = brand.brandName?.trim() || "Unnamed Brand";
  const creatorLabel = creator.displayName?.trim() || "Creator";

  // The whole order, not just the package: expectedAmountPaise is base +
  // add-ons (and any add-on bought after checkout), which is what the detail
  // page's ledger settles on. Showing priceAmountSnapshot here made the list
  // disagree with the order it links to on every order with an add-on. Falls
  // back to the package price for a row that carries no paise total.
  const orderTotal = resolveOrderTotalInr(order);

  // On a disputed order, name the side that raised it so admins can triage the
  // list without opening each order.
  const disputeRaisedBy =
    order.status === "DISPUTED" && order.disputeOpenedBy
      ? order.disputeOpenedBy === "BRAND"
        ? "Brand"
        : "Creator"
      : null;
  const disputeRaisedOn =
    disputeRaisedBy && order.disputeOpenedAt
      ? formatDate(order.disputeOpenedAt)
      : null;

  // "Actioned by": who ended the order early, or accepted the brief.
  // role ADMIN means our support team acted on a party's behalf.
  //
  // Every terminal state an early ending can land on counts, not just REJECTED:
  // a PAID order ended before acceptance goes to CANCELLED_CREDITED (the money
  // returns to the brand's credits) and a refunded one to REFUNDED. Matching
  // only REJECTED left the column blank for exactly the cancellations where
  // money moved — the ones an admin most needs attributed. Uses the shared
  // "cancelled" grouping so this can't drift from the status tabs.
  const terminated =
    STATUS_TAB_GROUPS.cancelled.includes(order.status) && !!cancelledByActor;
  const actor = terminated ? cancelledByActor : (briefAcceptedByActor ?? null);
  const bySupport = actor?.role === "ADMIN";

  // A third route ends an order without a side at all: an admin resolving a
  // dispute in the brand's favour. It is an admin acting on a ruling, not on
  // a party's behalf, so it gets its own verb and no "for <side>" suffix —
  // which previously read "for creator" on every one of them.
  const actionVerb = terminated
    ? order.cancelledBy === "BRAND"
      ? "Cancelled"
      : order.cancelledBy === "CREATOR"
        ? "Rejected"
        : "Closed on dispute"
    : "Accepted";
  const onBehalf =
    order.cancelledBy === "BRAND"
      ? "brand"
      : order.cancelledBy === "CREATOR"
        ? "creator"
        : null;

  const cancellationReason = order.cancellationReason?.trim() || null;

  // One date, naming the stage the order is on, rather than every milestone
  // it has passed — see getOrderStageDate.
  const stageDate = getOrderStageDate(order);

  const workTimeline = getOrderWorkTimeline(order);
  // The date the label is talking about, not the promised due date.
  //
  // `displayDate` moves with the phase — the due date while the order is still
  // promised, the grace deadline once it is past due — which is what the
  // creator-facing display already renders. This column used to pair the
  // label with the promised due date regardless, so an order that ran out of
  // grace on 2 December read "30 November / OVERDUE": the right verdict
  // against the wrong deadline, and it made the grace window look like it had
  // never happened.
  //
  // Only an order the creator still owes gets stage language. The timeline
  // reads the two deadlines whatever state the order is in, so a cancelled or
  // disputed order whose grace date had simply gone by rendered a red
  // "OVERDUE" — against a deadline nobody was working to, and under a stage
  // filter that counted it nowhere. Past that point the due date is history,
  // so it is shown plainly: the promised date, not the grace deadline the
  // overdue phase points at.
  const owesDelivery = creatorOwesDelivery(order.status);
  const stageOver =
    !owesDelivery &&
    workTimeline.phase !== "delivered" &&
    workTimeline.phase !== "not_started";

  const dueAt = stageOver
    ? getPromisedDeliveryDueAt(order)
    : workTimeline.displayDate
      ? new Date(workTimeline.displayDate)
      : null;
  let dueDateLabel: string | null = "Due";
  if (workTimeline.phase === "delivered") dueDateLabel = "Delivered";
  else if (workTimeline.phase === "not_started") dueDateLabel = null;
  else if (stageOver) dueDateLabel = "Due date";
  else if (workTimeline.isInGrace) dueDateLabel = "In grace";
  else if (workTimeline.phase === "overdue") dueDateLabel = "Overdue";

  let dueDateClass = "text-foreground";
  if (stageOver) {
    dueDateClass = "text-muted-foreground";
  } else if (workTimeline.isInGrace) {
    dueDateClass = "text-amber-600 dark:text-amber-400";
  } else if (workTimeline.phase === "overdue") {
    dueDateClass = "text-destructive";
  }

  /**
   * The detail URL carries where the list was, so the page can offer a way
   * back to it.
   *
   * Browser back alone is not enough: the detail page has its own Back button
   * and breadcrumb, and a link has to name a destination. Carrying the list's
   * query here means that destination survives a refresh or a shared link,
   * which reading history would not.
   */
  const href = listQuery
    ? `/admin/orderManagement/${order.id}?back=${encodeURIComponent(listQuery)}`
    : `/admin/orderManagement/${order.id}`;

  /**
   * The row is the link now, so it has to behave like one.
   *
   * A modified click still opens a new tab, which a bare onClick would
   * otherwise swallow — losing the one thing an admin working through a list
   * does constantly.
   */
  function openDetail(event: MouseEvent<HTMLTableRowElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(href);
  }

  return (
    <tr
      className="hover:bg-muted/50 hover:scale-[1.005] transition-all duration-300 ease-in-out group reveal-item cursor-pointer"
      style={{ animationDelay: `${delay}ms` }}
      onClick={openDetail}
      onAuxClick={(event) => {
        // Middle click, which never reaches onClick.
        if (event.button === 1) {
          event.preventDefault();
          window.open(href, "_blank", "noopener,noreferrer");
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          router.push(href);
        }
      }}
      tabIndex={0}
      role="link"
      aria-label={`Open order for ${creatorLabel} and ${brandLabel}`}
    >
      <td className="px-6 py-6">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-4">
            <div className="relative">
              <Avatar className="w-12 h-12 rounded-full ring-2 ring-primary/20">
                <AvatarImage
                  alt={creatorLabel}
                  className="object-cover"
                  src={creator.profileImageUrl || undefined}
                />
                <AvatarFallback className="bg-primary/5 text-primary text-xs font-bold">
                  {initials(creatorLabel)}
                </AvatarFallback>
              </Avatar>
              {order.status === "DELIVERED" && (
                <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full border-2 border-background animate-pulse"></div>
              )}
            </div>
            <div className="w-px h-8 bg-linear-to-b from-transparent via-border/40 to-transparent self-center"></div>
            <div className="p-1 bg-accent/20 rounded-lg border border-border/10">
              <Avatar className="w-10 h-10 rounded-md">
                <AvatarImage
                  alt={brandLabel}
                  className="object-cover"
                  src={brand.logoUrl || undefined}
                />
                <AvatarFallback className="rounded-md bg-secondary/10 text-secondary text-xs font-bold">
                  {initials(brandLabel)}
                </AvatarFallback>
              </Avatar>
            </div>
          </div>
          <div className="flex gap-4">
            <div className="w-12">
              <p className="font-bold text-foreground text-xs leading-tight">
                {creatorLabel}
              </p>
              <p className="text-[10px] text-muted-foreground">
                {creator.city ?? "Remote"}
              </p>
            </div>
            <div className="w-px h-6 bg-border/20 self-center"></div>
            <div className="min-w-0">
              <p className="font-bold text-muted-foreground text-xs leading-tight truncate">
                {brandLabel}
              </p>
              {brand.contactFullName?.trim() ? (
                <p className="text-[10px] text-muted-foreground truncate">
                  {brand.contactFullName.trim()}
                </p>
              ) : (
                <p className="text-[10px] text-muted-foreground/60">Brand</p>
              )}
              {brand.contactEmail?.trim() ? (
                <p
                  className="text-[10px] text-muted-foreground/80 truncate"
                  title={brand.contactEmail.trim()}
                >
                  {brand.contactEmail.trim()}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </td>
      {showCancellationReason ? (
        <td className="px-6 py-6 align-top w-[15rem] max-w-[15rem]">
          {cancellationReason ? (
            // Shown whole rather than clipped to a few lines: a reason is the
            // one free-text field on the row, and a truncated one is exactly
            // the case where an admin would have to open the order anyway.
            <p className="text-xs leading-relaxed text-muted-foreground wrap-anywhere">
              {cancellationReason}
            </p>
          ) : (
            <span className="text-xs text-muted-foreground/40">
              No reason recorded
            </span>
          )}
        </td>
      ) : null}
      <td className="px-6 py-6">
        <div className="flex flex-col">
          <span className="text-sm font-bold text-foreground">
            {formatMoney(orderTotal, order.currency)}
          </span>
          <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-tighter">
            {order.currency} / {order.deliveryDaysSnapshot} days
          </span>
        </div>
      </td>
      <td className="px-6 py-6">
        <div className="flex flex-col gap-0.5">
          <span
            className={cn(
              "text-sm font-bold whitespace-nowrap",
              stageDate.value ? "text-foreground" : "text-muted-foreground/40",
            )}
          >
            {stageDate.value ? formatDate(stageDate.value) : "—"}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {stageDate.label}
          </span>
        </div>
      </td>
      <td className="px-6 py-6">
        {dueAt && dueDateLabel ? (
          <div className="flex flex-col gap-0.5">
            <span
              className={`text-sm font-bold whitespace-nowrap ${dueDateClass}`}
            >
              {formatDeadline(dueAt.toISOString())}
            </span>
            <span className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">
              {dueDateLabel}
            </span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground/40">—</span>
        )}
      </td>
      <td className="px-6 py-6">
        <div className="flex flex-col items-start gap-1">
          <Badge
            variant="outline"
            className={`${statusClass} px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest whitespace-nowrap`}
          >
            {statusLabel}
          </Badge>
          {disputeRaisedBy ? (
            <span className="text-[10px] text-muted-foreground uppercase tracking-wide">
              Raised by {disputeRaisedBy}
              {disputeRaisedOn ? ` · ${disputeRaisedOn}` : ""}
            </span>
          ) : null}
        </div>
      </td>
      <td className="px-6 py-6">
        {actor ? (
          <div className="flex flex-col gap-0.5">
            <span
              className="text-xs font-bold text-foreground truncate max-w-[10rem]"
              title={actor.name}
            >
              {bySupport ? "Support team" : actor.name}
            </span>
            <span className="text-[10px] text-muted-foreground uppercase tracking-wide">
              {actionVerb}
              {bySupport && onBehalf ? ` · for ${onBehalf}` : ""}
            </span>
            {bySupport ? (
              <span
                className="text-[10px] text-muted-foreground/70 truncate max-w-[10rem]"
                title={actor.name}
              >
                {actor.name}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground/40">—</span>
        )}
      </td>
      <td className="px-6 py-6 align-top">
        <AdminOrderRowActions
          orderId={order.id}
          orderStatus={order.status}
          creatorId={creator.id}
          creatorName={creatorLabel}
        />
      </td>
    </tr>
  );
}
