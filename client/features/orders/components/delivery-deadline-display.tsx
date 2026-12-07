"use client";

import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  getOrderWorkTimeline,
  type DeliveryTimelineInput,
} from "../lib/delivery-timeline";

function formatDate(value?: string | null) {
  if (!value) return null;
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export const formatDeliveryDate = formatDate;

interface DeliveryDeadlineDisplayProps {
  order: DeliveryTimelineInput;
  className?: string;
  showBadge?: boolean;
  dateClassName?: string;
}

export function DeliveryDeadlineDisplay({
  order,
  className,
  showBadge = true,
  dateClassName,
}: DeliveryDeadlineDisplayProps) {
  const timeline = useMemo(() => getOrderWorkTimeline(order), [order]);

  if (timeline.phase === "not_started") {
    return <span className={className}>{timeline.displayDateLabel}</span>;
  }

  if (timeline.phase === "delivered") {
    return (
      <span className={className}>
        {formatDate(timeline.displayDate) ?? "Delivered"}
      </span>
    );
  }

  const remaining = timeline.daysRemaining;
  const dateLabel = formatDate(timeline.displayDate);

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className={dateClassName}>
        {timeline.isInGrace ? (
          <>
            <span className="text-muted-foreground">Grace ends </span>
            {dateLabel}
          </>
        ) : timeline.phase === "overdue" ? (
          "Overdue"
        ) : (
          dateLabel
        )}
      </span>
      {showBadge && timeline.remainingLabel && timeline.phase !== "overdue" && (
        <Badge
          variant="secondary"
          className={cn(
            "text-[10px] font-bold px-2 py-0.5 rounded-full border-0",
            timeline.isInGrace
              ? "bg-amber-500/10 text-amber-600"
              : (remaining ?? 0) <= 3
                ? "bg-red-500/10 text-red-600"
                : (remaining ?? 0) <= 7
                  ? "bg-amber-500/10 text-amber-600"
                  : "bg-emerald-500/10 text-emerald-600",
          )}
        >
          {timeline.remainingLabel}
        </Badge>
      )}
    </div>
  );
}

/**
 * Row label that stays truthful next to what <DeliveryDeadlineDisplay /> renders.
 *
 * A hardcoded "Due date" next to the component's output produces "Due date —
 * Overdue" once the grace period has lapsed, and "Due date — Grace ends 5 Oct"
 * during grace. Derive the label from the same timeline the value comes from.
 */
export function getDeliveryDeadlineFieldLabel(
  order: DeliveryTimelineInput,
): string {
  const timeline = getOrderWorkTimeline(order);
  if (timeline.phase === "overdue") return "Past grace period";
  if (timeline.phase === "promised") return "Due date";
  // grace renders "Grace ends <date>" and not_started/delivered render their own
  // wording, so a neutral label is the only one that is correct in all three.
  return "Delivery deadline";
}

export function getDeliveryDeadlineLabel(order: DeliveryTimelineInput): string {
  const timeline = getOrderWorkTimeline(order);
  if (timeline.phase === "not_started") return timeline.displayDateLabel;
  if (timeline.phase === "overdue") return "Overdue";
  if (timeline.phase === "delivered") {
    return formatDate(timeline.displayDate) ?? "Delivered";
  }
  const date = formatDate(timeline.displayDate);
  if (timeline.isInGrace) return `Grace ends ${date ?? ""}`.trim();
  return date ?? "TBD";
}

/** Compact value + label for order list cards (avoids long single-line grace text). */
export function getDeliveryDeadlineCardMeta(
  order: DeliveryTimelineInput & {
    status?: string;
    acceptedAt?: string | null;
    updatedAt?: string | null;
    refundedAt?: string | null;
    cancelledAt?: string | null;
    cancelledBy?: string | null;
    disputeOpenedAt?: string | null;
    disputeResolvedAt?: string | null;
    dispute?: { openedAt?: string | null; resolvedAt?: string | null } | null;
  },
): { value: string; label: string; showBadge: boolean } {
  const timeline = getOrderWorkTimeline(order);
  const date = formatDate(timeline.displayDate);

  if (
    order.status === "COMPLETED" ||
    order.status === "ACCEPTED" ||
    order.status === "CREATOR_PAYMENT_DONE"
  ) {
    return {
      value:
        formatDate(order.acceptedAt) ??
        formatDate(order.deliveredAt) ??
        formatDate(order.updatedAt) ??
        "—",
      label: "Completed on",
      showBadge: false,
    };
  }

  if (order.status === "DISPUTED") {
    return {
      value:
        formatDate(order.dispute?.openedAt) ??
        formatDate(order.disputeOpenedAt) ??
        "—",
      label: "Disputed on",
      showBadge: false,
    };
  }

  if (order.status === "REJECTED") {
    return {
      value:
        formatDate(order.cancelledAt) ??
        formatDate(order.dispute?.resolvedAt) ??
        formatDate(order.disputeResolvedAt) ??
        formatDate(order.updatedAt) ??
        "—",
      label: order.cancelledBy === "BRAND" ? "Cancelled on" : "Rejected on",
      showBadge: false,
    };
  }

  if (order.status === "REFUNDED") {
    return {
      value: formatDate(order.refundedAt) ?? "—",
      label: "Refunded on",
      showBadge: false,
    };
  }

  if (order.status === "CANCELLED_CREDITED") {
    return {
      value:
        formatDate(order.cancelledAt) ?? formatDate(order.updatedAt) ?? "—",
      label: "Credited on",
      showBadge: false,
    };
  }

  if (order.status === "CANCELLED" || order.status === "ADMIN_CANCELLED") {
    return {
      value: formatDate(order.updatedAt) ?? "—",
      label: "Cancelled on",
      showBadge: false,
    };
  }

  if (order.status === "DELIVERED" || order.status === "REVISION_SUBMITTED") {
    return {
      value:
        formatDate(order.deliveredAt) ?? formatDate(order.updatedAt) ?? "—",
      label: "Delivered on",
      showBadge: false,
    };
  }

  if (timeline.phase === "not_started") {
    // Not a date, and not a countdown: the delivery clock has not started yet.
    // Both halves say so, because "3 days" alone was being read as "arriving
    // in 3 days" when it means "3 days to deliver, once the clock starts".
    const days = order.deliveryDaysSnapshot;
    return {
      value: `${days} day${days === 1 ? "" : "s"} to deliver`,
      label: order.requiresPhysicalProductShipment
        ? "Starts on product delivery"
        : "Starts on brief acceptance",
      showBadge: false,
    };
  }
  if (timeline.phase === "overdue") {
    return { value: "Overdue", label: "Past grace", showBadge: true };
  }
  if (timeline.isInGrace) {
    return { value: date ?? "—", label: "Grace ends", showBadge: true };
  }
  return { value: date ?? "TBD", label: "Due date", showBadge: true };
}
