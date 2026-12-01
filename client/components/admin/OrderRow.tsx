import Link from "next/link";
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
  getOrderWorkTimeline,
  getPromisedDeliveryDueAt,
} from "@/features/orders/lib/delivery-timeline";
import type { OrderListSummary } from "@/features/orders/api/types";

interface OrderRowProps extends AdminOrderListItemDto {
  delay?: number;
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

function formatMoney(amount: string, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
  }).format(Number.parseFloat(amount) || 0);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function resolveDueAt(order: OrderListSummary): Date | null {
  if (
    order.status === "REVISION_REQUESTED" &&
    order.currentRevision?.requestedAt
  ) {
    const start = new Date(order.currentRevision.requestedAt);
    start.setDate(start.getDate() + order.deliveryDaysSnapshot);
    return start;
  }
  return getPromisedDeliveryDueAt(order);
}

export default function OrderRow({
  order,
  creator,
  brand,
  cancelledByActor,
  briefAcceptedByActor,
  delay = 0,
}: OrderRowProps) {
  const statusClass =
    STATUS_COLORS[order.status] ??
    "bg-muted text-muted-foreground border-border";
  const statusLabel =
    STATUS_LABELS[order.status] ?? order.status.replaceAll("_", " ");
  const brandLabel = brand.brandName?.trim() || "Unnamed Brand";
  const creatorLabel = creator.displayName?.trim() || "Creator";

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
  const actionVerb = terminated
    ? order.cancelledBy === "BRAND"
      ? "Cancelled"
      : "Rejected"
    : "Accepted";
  const onBehalf = order.cancelledBy === "BRAND" ? "brand" : "creator";

  // The three milestones an admin dates an order by. Every row renders all
  // three labels even when a stage has not happened yet: a blank line is the
  // answer to "has the creator accepted this brief?", and dropping the label
  // would leave the remaining dates unidentifiable from one row to the next.
  const stageDates: Array<{ label: string; value?: string | null }> = [
    { label: "Brief submitted", value: order.briefSubmittedAt },
    { label: "Brief accepted", value: order.briefAcceptedAt },
    { label: "Delivered", value: order.deliveredAt },
  ];

  const dueAt = resolveDueAt(order);
  const workTimeline = getOrderWorkTimeline(order);
  let dueDateLabel: string | null = "Due";
  if (workTimeline.phase === "delivered") dueDateLabel = "Delivered";
  else if (workTimeline.phase === "not_started") dueDateLabel = null;
  else if (workTimeline.isInGrace) dueDateLabel = "In grace";
  else if (workTimeline.phase === "overdue") dueDateLabel = "Overdue";

  let dueDateClass = "text-foreground";
  if (workTimeline.isInGrace) {
    dueDateClass = "text-amber-600 dark:text-amber-400";
  } else if (workTimeline.phase === "overdue") {
    dueDateClass = "text-destructive";
  }

  return (
    <tr
      className="hover:bg-muted/50 hover:scale-[1.005] transition-all duration-300 ease-in-out group reveal-item"
      style={{ animationDelay: `${delay}ms` }}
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
      <td className="px-6 py-6">
        <p className="font-bold text-sm text-foreground">
          {order.packageNameSnapshot}
        </p>
        <p className="text-[10px] text-primary/60 mt-1 font-semibold uppercase">
          {formatDate(order.createdAt)}
        </p>
      </td>
      <td className="px-6 py-6">
        <div className="flex flex-col">
          <span className="text-sm font-bold text-foreground">
            {formatMoney(order.priceAmountSnapshot, order.currency)}
          </span>
          <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-tighter">
            {order.currency} / {order.deliveryDaysSnapshot} days
          </span>
        </div>
      </td>
      <td className="px-6 py-6">
        <div className="flex flex-col gap-1.5">
          {stageDates.map(({ label, value }) => (
            <div key={label} className="flex flex-col leading-tight">
              <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground/70">
                {label}
              </span>
              <span
                className={cn(
                  "text-xs font-bold whitespace-nowrap",
                  value ? "text-foreground" : "text-muted-foreground/40",
                )}
              >
                {value ? formatDate(value) : "—"}
              </span>
            </div>
          ))}
        </div>
      </td>
      <td className="px-6 py-6">
        {dueAt && dueDateLabel ? (
          <div className="flex flex-col gap-0.5">
            <span className={`text-sm font-bold ${dueDateClass}`}>
              {formatDate(dueAt.toISOString())}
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
            className={`${statusClass} px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest`}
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
              {bySupport ? ` · for ${onBehalf}` : ""}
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
      <td className="px-6 py-6 text-right">
        <div className="flex items-center justify-end gap-2">
          <Link
            href={`/admin/orderManagement/${order.id}`}
            className="p-2 hover:bg-primary/10 rounded-lg text-muted-foreground hover:text-primary transition-all bg-primary/5 shadow-sm"
            title="Quick View"
          >
            <span className="material-symbols-outlined text-[20px]">
              arrow_forward
            </span>
          </Link>
          {/* <Link
            href={`/admin/orderManagement/${order.id}`}
            className="p-2 hover:bg-primary/10 rounded-lg text-muted-foreground hover:text-primary transition-all"
            title="Edit"
          >
            <span className="material-symbols-outlined text-[20px]">edit</span>
          </Link> */}
          {/* <Link
            href={`/admin/orderManagement/${order.id}`}
            className="p-2 hover:bg-primary/10 rounded-lg text-muted-foreground hover:text-primary transition-all"
            title="Messages"
          >
            <span className="material-symbols-outlined text-[20px]">
              chat_bubble
            </span>
          </Link> */}
        </div>
      </td>
    </tr>
  );
}
