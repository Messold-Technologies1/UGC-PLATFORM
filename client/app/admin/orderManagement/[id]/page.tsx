"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  //Calendar,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  ChevronRight,
  History,
  Loader2,
  MessageSquareWarning,
  Package,
  PackageCheck,
  ShieldCheck,
  Truck,
  User,
  ClipboardCheck,
  BadgeDollarSign,
  RotateCcw,
  CircleSlash,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  useAcceptBriefAdminOrderMutation,
  useCancelAdminOrderMutation,
  useCloseDisputeAdminOrderMutation,
  useMarkAdminOrderCreatorPaidMutation,
  useRefundAdminOrderMutation,
  useRejectAdminOrderMutation,
  useRejectBriefAdminOrderMutation,
} from "@/features/admin/hooks/use-admin-order-action-mutations";
import { OrderStageControl } from "@/features/admin/components/order-stage-control";
import { AdminOrderChat } from "@/features/admin/components/admin-order-chat";
import { AdminOrderBriefAccordion } from "@/features/admin/components/admin-order-brief-accordion";
import { AdminOrderReviewCard } from "@/features/admin/components/admin-order-review-card";
import { AdminOrderVideosCard } from "@/features/admin/components/admin-order-videos-card";
import { OrderNotificationLogCard } from "@/features/notifications/components/order-notification-log-card";
import { CreatorBankingDetailsCard } from "@/features/admin/components/creator-banking-details-card";
import TrackingTimeline, {
  TimelineItem,
} from "@/components/ui/tracking-timeline";
import { useAdminOrderDetailsQuery } from "@/features/admin/hooks/use-admin-order-details-query";

/**
 * Which Order Journey step an order is sitting on, by status.
 *
 * Matched against the start of a step's label, so a counted one
 * ("Revision Requested (x2)") still resolves. Statuses absent from this map
 * fall back to the last active step in flow order.
 */
const CURRENT_TIMELINE_STEP: Record<string, string> = {
  PENDING_PAYMENT: "Order Created",
  BRIEF_SUBMISSION_PENDING: "Payment Received",
  BRIEF_SUBMITTED: "Brief Submitted",
  BRIEF_ACCEPTED: "Brief Accepted",
  PRODUCT_SHIPPED: "Product Shipped",
  PRODUCT_RECEIVED: "Product Received",
  DELIVERED: "Content Delivered",
  // The creator has re-delivered against the open revision; the ball is back
  // with the brand, at the delivery step.
  REVISION_SUBMITTED: "Content Delivered",
  REVISION_REQUESTED: "Revision Requested",
  DISPUTED: "Dispute Raised",
  ACCEPTED: "Order Accepted",
  CREATOR_PAYMENT_DONE: "Creator Paid",
  REFUNDED: "Refunded",
};

function initials(value?: string | null) {
  if (!value?.trim()) return "";
  return value
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function cancelledByHeadline(cancelledBy?: string | null, wasPaid?: boolean) {
  if (cancelledBy === "BRAND") return "Cancelled by brand";
  if (cancelledBy === "CREATOR") return "Rejected by creator";
  // No actor and no payment: a checkout draft closed by the system — the brand
  // replaced it with a newer checkout, or the gateway payment failed. Nobody
  // rejected it, so "Order rejected" overstates what happened and puts it in
  // the refund queue in the reader's mind. Which of the two it was is spelled
  // out in the cancellation reason shown beneath this headline.
  if (wasPaid === false) return "Closed automatically — never paid";
  return "Order rejected";
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatCurrency(amount: number | string, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
  }).format(Number(amount) || 0);
}

function CopyableId({ id, label }: { id?: string | null; label: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!id) return;
    await navigator.clipboard.writeText(id);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="group">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">
        {label}
      </p>
      <button
        type="button"
        onClick={() => void handleCopy()}
        disabled={!id}
        className="flex w-full items-center justify-between rounded-lg border border-transparent bg-secondary/40 p-2.5 text-left transition-all duration-200 hover:border-border/50 hover:bg-secondary/80 disabled:cursor-default disabled:hover:border-transparent disabled:hover:bg-secondary/40"
      >
        <span className="truncate font-mono text-sm">
          {id || "Not generated yet"}
        </span>
        {id ? (
          copied ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : (
            <Copy className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
          )
        ) : null}
      </button>
    </div>
  );
}

function AdminOrderDetailsSkeleton() {
  return (
    <div className="p-12 max-w-[1400px] mx-auto space-y-8">
      <section className="mb-8">
        <Skeleton className="h-9 w-72" />
      </section>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-3">
        <div className="flex flex-col gap-8 xl:col-span-2">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
            <Skeleton className="h-44 rounded-3xl" />
            <Skeleton className="h-44 rounded-3xl" />
          </div>
          <Skeleton className="h-136 rounded-3xl" />
        </div>
        <div className="flex flex-col gap-8">
          <Skeleton className="h-80 rounded-3xl" />
          <Skeleton className="h-[600px] rounded-3xl" />
        </div>
      </div>
    </div>
  );
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.35 } },
};

/** Query keys the list understands. Anything else in `back` is dropped. */
const LIST_PARAM_KEYS = ["stage", "page", "limit", "q"] as const;

/**
 * Where "Back to orders" should go.
 *
 * The row that opened this page puts the list's query in `back`, so the three
 * ways out of here return to the stage, page and search the admin was working
 * through rather than resetting them to All Orders. Rebuilt key by key rather
 * than pasted through: the value comes from the URL, so only keys the list
 * actually reads are carried over.
 */
function resolveBackHref(back: string | null): string {
  const list = "/admin/orderManagement";
  if (!back) return list;
  const source = new URLSearchParams(back);
  const safe = new URLSearchParams();
  for (const key of LIST_PARAM_KEYS) {
    const value = source.get(key);
    if (value) safe.set(key, value);
  }
  const query = safe.toString();
  return query ? `${list}?${query}` : list;
}

export default function AdminOrderDetailsPage() {
  const backHref = resolveBackHref(useSearchParams().get("back"));
  const params = useParams();
  const idParam = params.id;
  const orderId = Array.isArray(idParam) ? idParam[0] : idParam;
  const [confirmAction, setConfirmAction] = useState<
    "mark-creator-paid" | "refund" | "brief-accept" | null
  >(null);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectNotes, setRejectNotes] = useState("");
  const [closeDisputeDialogOpen, setCloseDisputeDialogOpen] = useState(false);
  const [disputeNotes, setDisputeNotes] = useState("");
  const [briefRejectDialogOpen, setBriefRejectDialogOpen] = useState(false);
  const [briefRejectNotes, setBriefRejectNotes] = useState("");
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelNotes, setCancelNotes] = useState("");
  const { data, isLoading, isError, error } = useAdminOrderDetailsQuery(
    orderId ?? "",
  );
  const markCreatorPaidMutation = useMarkAdminOrderCreatorPaidMutation();
  const rejectOrderMutation = useRejectAdminOrderMutation();
  const refundOrderMutation = useRefundAdminOrderMutation();
  const closeDisputeMutation = useCloseDisputeAdminOrderMutation();
  const acceptBriefMutation = useAcceptBriefAdminOrderMutation();
  const rejectBriefMutation = useRejectBriefAdminOrderMutation();
  const cancelOrderMutation = useCancelAdminOrderMutation();

  if (isLoading) {
    return <AdminOrderDetailsSkeleton />;
  }

  if (isError || !data) {
    return (
      <div className="p-12 max-w-[1400px] mx-auto">
        <div className="rounded-3xl border border-destructive/20 bg-destructive/5 p-8">
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-destructive/10 p-3 text-destructive">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div className="space-y-3">
              <h1 className="text-2xl font-bold text-foreground">
                Unable to load this order
              </h1>
              <p className="max-w-xl text-sm text-muted-foreground">
                {error?.message ||
                  "The admin order details request did not return usable data."}
              </p>
              <Button asChild variant="outline" className="rounded-xl">
                <Link href={backHref}>
                  <ArrowLeft className="h-4 w-4" />
                  Back to orders
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { order, creator, brand } = data;
  const canMarkCreatorPaid =
    order.status === "ACCEPTED" && !order.creatorPaidAt;
  const canRejectOrder = order.status === "DISPUTED";
  // Real money the brand can get back. An unpaid draft settled nothing, and a
  // credit-funded order was never charged a rupee — refunding either through
  // Razorpay would pay out money that was never collected.
  const cashPaidPaise = order.pricingLedger?.cashPaidPaise ?? 0;
  const wasCharged = Boolean(order.paidAt) && cashPaidPaise > 0;
  const canRefundOrder =
    order.status === "REJECTED" && !order.refundedAt && wasCharged;
  // Pre-acceptance brief actions the admin can take on a party's behalf.
  const canAcceptBrief = order.status === "BRIEF_SUBMITTED";
  const canRejectBrief = order.status === "BRIEF_SUBMITTED";
  const canCancelOrder =
    order.status === "BRIEF_SUBMISSION_PENDING" ||
    order.status === "BRIEF_SUBMITTED";
  const refundComplete =
    order.status === "REFUNDED" ||
    Boolean(order.refundedAt) ||
    Boolean(order.razorpayRefundId);
  const isRejectedOrRefunded =
    order.status === "REJECTED" ||
    order.status === "REFUNDED" ||
    order.status === "CANCELLED_CREDITED";
  const canResolveDispute = order.status === "DISPUTED";
  const isActionPending =
    markCreatorPaidMutation.isPending ||
    rejectOrderMutation.isPending ||
    refundOrderMutation.isPending ||
    closeDisputeMutation.isPending ||
    acceptBriefMutation.isPending ||
    rejectBriefMutation.isPending ||
    cancelOrderMutation.isPending;

  const handleConfirmAction = () => {
    if (!confirmAction) return;

    if (confirmAction === "mark-creator-paid") {
      markCreatorPaidMutation.mutate(
        { orderId: order.id },
        { onSuccess: () => setConfirmAction(null) },
      );
      return;
    }

    if (confirmAction === "brief-accept") {
      acceptBriefMutation.mutate(
        { orderId: order.id },
        { onSuccess: () => setConfirmAction(null) },
      );
      return;
    }

    refundOrderMutation.mutate(
      { orderId: order.id },
      { onSuccess: () => setConfirmAction(null) },
    );
  };

  const handleRejectBrief = () => {
    const note = briefRejectNotes.trim();
    if (note.length < 3) return;
    rejectBriefMutation.mutate(
      { orderId: order.id, note },
      {
        onSuccess: () => {
          setBriefRejectDialogOpen(false);
          setBriefRejectNotes("");
        },
      },
    );
  };

  const handleCancelOrder = () => {
    const note = cancelNotes.trim();
    if (note.length < 3) return;
    cancelOrderMutation.mutate(
      { orderId: order.id, note },
      {
        onSuccess: () => {
          setCancelDialogOpen(false);
          setCancelNotes("");
        },
      },
    );
  };

  const handleRejectOrder = () => {
    const resolutionNotes = rejectNotes.trim();

    rejectOrderMutation.mutate(
      {
        orderId: order.id,
        resolutionNotes: resolutionNotes || undefined,
      },
      {
        onSuccess: () => {
          setRejectDialogOpen(false);
          setRejectNotes("");
        },
      },
    );
  };

  const handleCloseDispute = () => {
    const resolutionNotes = disputeNotes.trim() || undefined;

    closeDisputeMutation.mutate(
      { orderId: order.id, resolutionNotes },
      {
        onSuccess: () => {
          setCloseDisputeDialogOpen(false);
          setDisputeNotes("");
        },
      },
    );
  };

  const confirmActionCopy =
    confirmAction === "mark-creator-paid"
      ? {
          title: "Mark Creator Paid",
          description:
            "Use this only after the creator has been paid manually from the company bank account.",
          action: "Mark Paid",
          icon: BadgeDollarSign,
        }
      : confirmAction === "brief-accept"
        ? {
            title: "Accept brief on the creator's behalf",
            description:
              "Accepts the submitted brief for this creator and starts the delivery clock, exactly as if the creator accepted it. Use this only when you've confirmed the creator wants to proceed.",
            action: "Accept brief",
            icon: CheckCircle2,
          }
        : {
            title: "Refund to brand",
            description: `Marks the order REFUNDED and emails the brand. Issue the actual refund manually (Razorpay dashboard / bank transfer) — this does not call Razorpay. Refund ${formatCurrency(
              cashPaidPaise / 100,
              order.currency,
            )}: that is what was charged through Razorpay, which may be less than the order total if the brand used store credit.`,
            action: "Refund to brand",
            icon: RotateCcw,
          };
  const ConfirmIcon = confirmActionCopy.icon;

  const timelineConfig = [
    {
      label: "Order Created",
      date: order.createdAt,
      active: true,
      icon: ClipboardCheck,
    },
    {
      label: "Payment Received",
      date: order.paidAt,
      active: Boolean(order.paidAt),
      icon: BadgeDollarSign,
    },
    {
      label: "Brief Submitted",
      date: order.briefSubmittedAt,
      active: Boolean(order.briefSubmittedAt),
      icon: FileText,
    },
    {
      label: "Brief Accepted",
      date: order.briefAcceptedAt,
      active: Boolean(order.briefAcceptedAt),
      icon: CheckCircle2,
    },
    // Shipping steps only exist on an order that carries a physical product.
    // Gated on the flag the brand and creator timelines use, plus the
    // timestamps and statuses themselves, so an order that reached a shipping
    // stage still shows it even if the flag were ever out of step.
    ...(order.requiresPhysicalProductShipment ||
    order.dispatchedAt ||
    order.productReceivedAt ||
    order.status === "PRODUCT_SHIPPED" ||
    order.status === "PRODUCT_RECEIVED"
      ? [
          {
            label: "Product Shipped",
            date: order.dispatchedAt,
            active: Boolean(order.dispatchedAt),
            icon: Truck,
          },
          {
            label: "Product Received",
            date: order.productReceivedAt,
            active: Boolean(order.productReceivedAt),
            icon: PackageCheck,
          },
        ]
      : []),
    ...(isRejectedOrRefunded || order.cancelledAt
      ? [
          {
            label: cancelledByHeadline(
              order.cancelledBy,
              Boolean(order.paidAt),
            ),
            date: order.cancelledAt ?? order.updatedAt,
            active: true,
            icon: Ban,
          },
        ]
      : []),
    {
      label: "Promised Due Date",
      date: order.deliveryDueAt,
      active: Boolean(order.deliveryDueAt),
      icon: Clock,
    },
    {
      label: "Grace Deadline",
      date: order.deliveryGraceDeadlineAt,
      active: Boolean(order.deliveryGraceDeadlineAt),
      icon: Clock,
    },
    {
      label: "Content Delivered",
      date: order.deliveredAt,
      active: Boolean(order.deliveredAt),
      icon: Package,
    },
    // A revision and a dispute both sit between the delivery and the
    // acceptance, and both were missing entirely: an order parked in
    // REVISION_REQUESTED or DISPUTED showed "Content Delivered" as its last
    // active step, which read as though nothing had happened since.
    ...((order.revisionCount ?? 0) > 0
      ? [
          {
            label:
              (order.revisionCount ?? 0) > 1
                ? `Revision Requested (x${order.revisionCount})`
                : "Revision Requested",
            // Only carried while a revision is actually in flight; a past
            // revision on a closed order has no date to show.
            date: order.currentRevision?.requestedAt ?? null,
            active: true,
            icon: History,
          },
        ]
      : []),
    ...(order.dispute
      ? [
          {
            label: "Dispute Raised",
            date: order.dispute.openedAt,
            active: true,
            icon: MessageSquareWarning,
          },
          {
            label: "Dispute Resolved",
            date: order.dispute.resolvedAt ?? null,
            active: Boolean(order.dispute.resolvedAt),
            icon: ShieldCheck,
          },
        ]
      : []),
    {
      label: "Order Accepted",
      date: order.acceptedAt,
      active: Boolean(order.acceptedAt),
      icon: CheckCircle2,
    },
    {
      label: "Creator Paid",
      date: order.creatorPaidAt,
      active: Boolean(order.creatorPaidAt),
      icon: BadgeDollarSign,
    },
    {
      label: "Refunded",
      date: order.refundedAt,
      active: Boolean(order.refundedAt),
      icon: RotateCcw,
    },
  ];

  // The steps are in flow order, not chronological order, so "the last active
  // one" is the wrong answer whenever an order doubles back — a resolved
  // dispute that returned the order to revision would light up "Dispute
  // Resolved" while the order actually sits with the creator. Ask the status
  // which step the order is on, and keep the positional guess as the fallback
  // for states that have no step of their own.
  const currentStepLabel = CURRENT_TIMELINE_STEP[order.status] ?? null;
  const currentStepIndex = currentStepLabel
    ? timelineConfig.findIndex(
        (step) => step.active && step.label.startsWith(currentStepLabel),
      )
    : -1;
  const lastActiveIndex = timelineConfig.map((s) => s.active).lastIndexOf(true);
  const inProgressIndex =
    currentStepIndex >= 0 ? currentStepIndex : lastActiveIndex;

  const timelineItems: TimelineItem[] = timelineConfig.map((step, index) => {
    let status: TimelineItem["status"] = "pending";
    if (step.active) {
      status =
        index === inProgressIndex && index !== timelineConfig.length - 1
          ? "in-progress"
          : "completed";
    }

    const iconColor =
      status === "completed"
        ? "text-primary-foreground"
        : status === "in-progress"
          ? "text-primary"
          : "text-muted-foreground";

    const IconComponent = step.icon;

    return {
      id: step.label,
      title: step.label,
      date: formatDate(step.date),
      status,
      icon: <IconComponent className={`h-4 w-4 ${iconColor}`} />,
    };
  });

  return (
    <div className="p-12 max-w-[1400px] mx-auto space-y-8 group selection-active">
      <motion.section
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="mb-8"
      >
        <div className="flex flex-wrap items-center gap-3">
          <Button
            asChild
            variant="outline"
            size="icon"
            className="size-9 shrink-0 rounded-full"
          >
            <Link href={backHref} aria-label="Back to orders">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-1.5 text-sm"
          >
            <Link
              href={backHref}
              className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
            >
              Orders
            </Link>
            <ChevronRight
              className="h-4 w-4 shrink-0 text-muted-foreground/50"
              aria-hidden
            />
            <span className="truncate font-semibold text-foreground">
              {order.packageNameSnapshot?.trim() || "Order"}
            </span>
          </nav>
        </div>
      </motion.section>

      {(order.status === "REJECTED" ||
        order.status === "REFUNDED" ||
        order.status === "CANCELLED_CREDITED") && (
        <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 px-6 py-5 dark:border-amber-500/20 dark:bg-amber-500/10">
          <p className="text-[15px] font-bold text-foreground">
            {order.status === "CANCELLED_CREDITED"
              ? "Order cancelled — amount credited to the brand"
              : order.status === "REFUNDED"
                ? "Order refunded"
                : cancelledByHeadline(order.cancelledBy, Boolean(order.paidAt))}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {order.cancelledBy === "CREATOR"
              ? "The creator rejected this order"
              : order.cancelledBy === "BRAND"
                ? "The brand cancelled this order"
                : "This order was cancelled"}
            {order.cancellationReason
              ? ` — reason: “${order.cancellationReason}”`
              : ""}
            .
            {order.status === "CANCELLED_CREDITED"
              ? ` ₹${Math.round(
                  (order.expectedAmountPaise ?? 0) / 100,
                ).toLocaleString(
                  "en-IN",
                )} was added to the brand's GoCollab credits.`
              : ""}
          </p>
        </div>
      )}

      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-1 gap-8 xl:grid-cols-3"
      >
        <div className="flex flex-col gap-8 xl:col-span-2">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
            <motion.div variants={itemVariants}>
              <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
                <CardHeader className="border-b border-border/50 bg-muted/30 px-6 py-5 dark:border-border/10 dark:bg-card/20">
                  <CardTitle className="flex items-center justify-between font-headline text-lg font-bold text-foreground">
                    Brand
                    <Badge className="border-indigo-500/20 bg-indigo-500/10 text-[10px] font-bold uppercase tracking-wider text-indigo-600 hover:bg-indigo-500/20">
                      Client
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                  <div className="flex items-center gap-5">
                    <Avatar className="h-16 w-16 border-2 border-background shadow-md">
                      <AvatarImage
                        src={brand.logoUrl || undefined}
                        alt={brand.brandName ?? "Brand"}
                        className="object-cover"
                      />
                      <AvatarFallback className="bg-primary/5 text-lg">
                        <Building2 className="h-7 w-7 text-primary" />
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <h4 className="truncate text-xl font-bold leading-tight">
                        {brand.brandName?.trim() || "Unnamed Brand"}
                      </h4>
                      {brand.contactFullName?.trim() ? (
                        <p className="mt-1 truncate text-sm text-muted-foreground">
                          {brand.contactFullName.trim()}
                        </p>
                      ) : null}
                      {brand.contactEmail?.trim() ? (
                        <p className="truncate text-sm text-muted-foreground">
                          {brand.contactEmail.trim()}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>

            <motion.div variants={itemVariants}>
              <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
                <CardHeader className="border-b border-border/50 bg-muted/30 px-6 py-5 dark:border-border/10 dark:bg-card/20">
                  <CardTitle className="flex items-center justify-between font-headline text-lg font-bold text-foreground">
                    Creator
                    <Badge className="border-pink-500/20 bg-pink-500/10 text-[10px] font-bold uppercase tracking-wider text-pink-600 hover:bg-pink-500/20">
                      Talent
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5 p-6">
                  <div className="flex items-center gap-5">
                    <Avatar className="h-16 w-16 border-2 border-background shadow-md">
                      <AvatarImage
                        src={creator.profileImageUrl || undefined}
                        alt={creator.displayName}
                        className="object-cover"
                      />
                      <AvatarFallback className="bg-primary/5 text-lg">
                        {initials(creator.displayName) || (
                          <User className="h-7 w-7 text-primary" />
                        )}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <h4 className="truncate text-xl font-bold leading-tight">
                        {creator.displayName}
                      </h4>
                      <p className="mt-1.5 truncate text-sm text-muted-foreground">
                        {creator.city ?? "Remote"}
                      </p>
                    </div>
                  </div>
                  <CreatorBankingDetailsCard creatorId={creator.id} />
                </CardContent>
              </Card>
            </motion.div>
          </div>

          <motion.div variants={itemVariants}>
            {order.pricingLedger ? (
              <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
                <CardHeader className="border-b border-border/50 bg-muted/30 px-8 py-6 dark:border-border/10 dark:bg-card/20">
                  <CardTitle className="flex items-center gap-2 font-headline text-xl font-bold text-foreground">
                    <BadgeDollarSign className="h-5 w-5 text-primary" />
                    Pricing ledger
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-8">
                  {order.isFreeOrder ? (
                    <div className="mb-6 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-900/20 dark:text-emerald-400">
                      🎁 Free order — the creator&apos;s first order for this
                      brand. Brand paid ₹0 and the creator is paid ₹0.
                    </div>
                  ) : null}
                  {(() => {
                    const led = order.pricingLedger!;
                    const inr = (paise: number) =>
                      formatCurrency((paise ?? 0) / 100, order.currency);
                    // Snapshot prices are rupee strings ("1500.00"); the ledger
                    // is integer paise, so round once on the way in.
                    const toPaise = (amount?: string | null) =>
                      Math.round(Number(amount ?? 0) * 100) || 0;
                    const addOns = order.addOnsSnapshot ?? [];
                    const addOnsTotalPaise = addOns.reduce(
                      (sum, a) => sum + toPaise(a.priceAmount),
                      0,
                    );
                    const basePackagePaise = toPaise(order.priceAmountSnapshot);
                    // What the "Base package + add-ons" row above shows: the
                    // pre-coupon gross when a coupon was applied, otherwise the
                    // ledger's own base.
                    const baseRowPaise = order.coupon
                      ? order.coupon.grossAmountPaise
                      : led.basePlusAddOnsPaise;
                    // Free orders (and any legacy row) can carry listing prices
                    // that don't add up to what was actually charged — say so
                    // instead of letting the sub-lines look like a mismatch.
                    const breakdownTallies =
                      basePackagePaise + addOnsTotalPaise === baseRowPaise;
                    const addOnBreakdown =
                      addOns.length > 0 ? (
                        <div className="space-y-1.5 rounded-xl bg-muted/40 px-3 py-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="truncate pr-2 text-muted-foreground">
                              {order.packageNameSnapshot || "Package"}
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums text-muted-foreground">
                              {inr(basePackagePaise)}
                            </span>
                          </div>
                          {addOns.map((a) => (
                            <div
                              key={a.id}
                              className="flex items-center justify-between text-xs"
                            >
                              <span className="truncate pr-2 text-muted-foreground">
                                + {a.name}
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums text-muted-foreground">
                                {inr(toPaise(a.priceAmount))}
                              </span>
                            </div>
                          ))}
                          <div className="flex items-center justify-between border-t border-border/50 pt-1.5 text-xs">
                            <span className="font-semibold text-muted-foreground">
                              Add-ons ({addOns.length})
                            </span>
                            <span className="font-bold tabular-nums text-muted-foreground">
                              {inr(addOnsTotalPaise)}
                            </span>
                          </div>
                          {!breakdownTallies ? (
                            <p className="pt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                              Listed prices at checkout — the amount above is
                              what this order was actually placed for.
                            </p>
                          ) : null}
                        </div>
                      ) : null;
                    return (
                      <div className="grid gap-8 lg:grid-cols-2">
                        <div className="space-y-2.5">
                          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                            Collected from brand
                          </p>
                          {order.coupon ? (
                            <>
                              <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">
                                  Base package + add-ons
                                </span>
                                <span className="font-semibold">
                                  {inr(order.coupon.grossAmountPaise)}
                                </span>
                              </div>
                              {addOnBreakdown}
                              <div className="flex items-center justify-between text-sm">
                                <span className="text-primary">
                                  Coupon · {order.coupon.code}
                                </span>
                                <span className="font-semibold text-primary">
                                  −{inr(order.coupon.discountAmountPaise)}
                                </span>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">
                                  Base package + add-ons
                                </span>
                                <span className="font-semibold">
                                  {inr(led.basePlusAddOnsPaise)}
                                </span>
                              </div>
                              {addOnBreakdown}
                            </>
                          )}
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">
                              Extra revisions ({led.extraRevisionsPurchased})
                            </span>
                            <span className="font-semibold">
                              {inr(led.extraPaidPaise)}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between border-t border-border/50 pt-2.5 text-sm">
                            <span className="font-bold">Brand paid</span>
                            <span className="font-bold">
                              {inr(led.brandPaidPaise)}
                            </span>
                          </div>
                          {led.creditPaidPaise > 0 ? (
                            <>
                              <div className="flex items-center justify-between pl-3 text-sm">
                                <span className="text-muted-foreground">
                                  ↳ Paid via Razorpay
                                </span>
                                <span className="font-semibold">
                                  {inr(led.cashPaidPaise)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between pl-3 text-sm">
                                <span className="text-violet-600 dark:text-violet-400">
                                  ↳ Paid with credits
                                </span>
                                <span className="font-semibold text-violet-600 dark:text-violet-400">
                                  {inr(led.creditPaidPaise)}
                                </span>
                              </div>
                            </>
                          ) : null}
                          {!order.paidAt ? (
                            <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                              Never paid — “Brand paid” is ₹0. The package price
                              above is the quote this order was created with,
                              not money collected, so nothing is owed to the
                              brand or the creator.
                            </p>
                          ) : null}
                          <p className="pt-1 text-xs text-muted-foreground">
                            Extra revisions used {led.extraRevisionsUsed} /{" "}
                            {led.extraRevisionsPurchased} · unused{" "}
                            {led.extraRevisionsUnused}
                          </p>
                        </div>

                        <div className="space-y-2.5">
                          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                            Settlement
                          </p>
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">
                              Platform fee (20% of{" "}
                              {inr(led.platformFeeBasePaise)})
                            </span>
                            <span className="font-semibold">
                              {inr(led.platformFeePaise)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-sm dark:bg-emerald-900/20">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              Pay to creator
                            </span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              {inr(led.payToCreatorPaise)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-sm dark:bg-amber-900/20">
                            <span className="font-semibold text-amber-700 dark:text-amber-500">
                              Refund to brand
                            </span>
                            <span className="font-bold text-amber-700 dark:text-amber-500">
                              {inr(led.refundToBrandPaise)}
                            </span>
                          </div>
                          {led.refundToBrandCreditPaise > 0 ? (
                            <>
                              <div className="flex items-center justify-between pl-3 text-sm">
                                <span className="text-muted-foreground">
                                  ↳ Refund via Razorpay
                                </span>
                                <span className="font-semibold">
                                  {inr(led.refundToBrandCashPaise)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between pl-3 text-sm">
                                <span className="text-violet-600 dark:text-violet-400">
                                  ↳ Return to credits
                                </span>
                                <span className="font-semibold text-violet-600 dark:text-violet-400">
                                  {inr(led.refundToBrandCreditPaise)}
                                </span>
                              </div>
                            </>
                          ) : null}
                          {order.completionCredit ? (
                            <div className="flex items-center justify-between rounded-lg bg-violet-50 px-3 py-2 text-sm dark:bg-violet-900/20">
                              <span
                                className="font-semibold text-violet-700 dark:text-violet-400"
                                title={`Credited ${formatDate(
                                  order.completionCredit.creditedAt,
                                )}. Spendable at checkout, never refundable.`}
                              >
                                Completion reward credited to brand
                              </span>
                              <span className="font-bold text-violet-700 dark:text-violet-400">
                                {inr(order.completionCredit.amountPaise)}
                              </span>
                            </div>
                          ) : null}
                          {order.completionCredit ? (
                            <p className="text-xs text-muted-foreground">
                              Reward for completing this order, added to the
                              brand&rsquo;s credits on{" "}
                              {formatDate(order.completionCredit.creditedAt)}.
                              Not refundable — it can only be spent on a new
                              order, so it is never owed back as money.
                            </p>
                          ) : null}
                          <p className="pt-1 text-xs text-muted-foreground">
                            {!order.paidAt
                              ? "Never paid — nothing to settle. The creator is owed ₹0 and the brand is owed ₹0."
                              : led.refundToBrandCreditPaise > 0
                                ? "Rejected order — refund each part to the source that funded it. Only the Razorpay portion is real money; the rest returns to the brand's credit balance."
                                : isRejectedOrRefunded
                                  ? "Rejected order — the full amount paid is refunded to the brand. Creator payout is ₹0."
                                  : "Refund = unused extra revisions (at full price). Amounts are provisional until the order closes."}
                          </p>
                        </div>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            ) : (
              <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
                <CardHeader className="border-b border-border/50 bg-muted/30 px-8 py-6 dark:border-border/10 dark:bg-card/20">
                  <CardTitle className="flex items-center gap-2 font-headline text-xl font-bold text-foreground">
                    <BadgeDollarSign className="h-5 w-5 text-primary" />
                    Pricing ledger
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-8">
                  <p className="text-sm text-muted-foreground">
                    No pricing ledger is available for this order yet.
                  </p>
                </CardContent>
              </Card>
            )}
          </motion.div>

          {order.usageRightsPurchases &&
          order.usageRightsPurchases.length > 0 ? (
            <motion.div variants={itemVariants}>
              <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
                <CardHeader className="border-b border-border/50 bg-muted/30 px-8 py-6 dark:border-border/10 dark:bg-card/20">
                  <CardTitle className="flex items-center gap-2 font-headline text-xl font-bold text-foreground">
                    <BadgeDollarSign className="h-5 w-5 text-primary" />
                    Usage rights purchases
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-8">
                  {(() => {
                    const purchases = order.usageRightsPurchases!;
                    const settle = order.usageRightsSettlement;
                    const inr = (paise: number) =>
                      formatCurrency((paise ?? 0) / 100, order.currency);
                    const fmtDate = (value?: string | null) =>
                      value
                        ? new Date(value).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })
                        : "—";
                    return (
                      <div className="grid gap-8 lg:grid-cols-2">
                        <div className="space-y-2.5">
                          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                            Extensions purchased
                          </p>
                          {purchases.map((p, i) => (
                            <div
                              key={i}
                              className="flex items-center justify-between text-sm"
                            >
                              <span className="text-muted-foreground">
                                {fmtDate(p.paidAt)} · {p.daysAdded} days
                              </span>
                              <span className="font-semibold">
                                {inr(p.expectedAmountPaise)}
                              </span>
                            </div>
                          ))}
                          {settle ? (
                            <div className="mt-1 flex items-center justify-between border-t border-border/50 pt-2.5 text-sm">
                              <span className="font-bold">
                                Brand paid · {settle.daysPurchased} days
                              </span>
                              <span className="font-bold">
                                {inr(settle.brandPaidPaise)}
                              </span>
                            </div>
                          ) : null}
                        </div>

                        {settle ? (
                          <div className="space-y-2.5">
                            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                              Settlement
                            </p>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-muted-foreground">
                                Platform fee (20%)
                              </span>
                              <span className="font-semibold">
                                {inr(settle.platformFeePaise)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-sm dark:bg-emerald-900/20">
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                Pay to creator
                              </span>
                              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                {inr(settle.payToCreatorPaise)}
                              </span>
                            </div>
                            <p className="pt-1 text-xs text-muted-foreground">
                              Usage-rights extensions are non-refundable — the
                              full amount is settled (80% creator / 20%
                              platform).
                            </p>
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            </motion.div>
          ) : null}

          <motion.div variants={itemVariants}>
            <AdminOrderBriefAccordion orderId={order.id} order={order} />
          </motion.div>

          <motion.div variants={itemVariants}>
            <AdminOrderVideosCard
              orderId={order.id}
              acceptedAt={order.acceptedAt}
            />
          </motion.div>

          <motion.div variants={itemVariants}>
            <AdminOrderReviewCard orderId={order.id} />
          </motion.div>

          <motion.div variants={itemVariants}>
            <AdminOrderChat
              orderId={order.id}
              brand={brand}
              creator={creator}
              orderStatus={order.status}
            />
          </motion.div>
        </div>

        <div className="flex flex-col gap-8">
          <motion.div variants={itemVariants}>
            <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
              <CardHeader className="border-b border-border/50 bg-muted/30 px-6 py-5 dark:border-border/10 dark:bg-card/20">
                <CardTitle className="flex items-center gap-2 font-headline text-lg font-bold text-foreground">
                  <BadgeDollarSign className="h-5 w-5 text-primary" />
                  Admin Actions
                </CardTitle>
              </CardHeader>
              <CardContent className="relative space-y-3 p-6">
                {isRejectedOrRefunded ? (
                  <div className="mb-1 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 dark:bg-rose-500/5">
                    <div className="flex items-center gap-2">
                      <Ban className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                      <p className="text-sm font-bold text-rose-800 dark:text-rose-300">
                        {cancelledByHeadline(
                          order.cancelledBy,
                          Boolean(order.paidAt),
                        )}
                      </p>
                    </div>
                    {order.cancellationReason ||
                    order.dispute?.resolutionNotes ? (
                      <p className="mt-2 text-sm italic leading-relaxed text-foreground/80">
                        &ldquo;
                        {order.cancellationReason ??
                          order.dispute?.resolutionNotes}
                        &rdquo;
                      </p>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        No reason note was provided.
                      </p>
                    )}
                    {order.cancelledAt ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {formatDate(order.cancelledAt)}
                      </p>
                    ) : null}
                    {order.cancelledByActor ? (
                      <p className="mt-1 text-xs font-semibold text-rose-700/90 dark:text-rose-300/80">
                        {order.cancelledByActor.role === "ADMIN"
                          ? `Actioned by the support team (${order.cancelledByActor.name})`
                          : `Actioned by ${order.cancelledByActor.name}`}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {order.dispute && order.status === "DISPUTED" ? (
                  <div className="mb-1 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 dark:bg-amber-500/5">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
                        Dispute raised by{" "}
                        {order.dispute.openedBy === "BRAND"
                          ? "Brand"
                          : "Creator"}
                      </p>
                    </div>
                    {order.dispute.reason ? (
                      <p className="mt-2 text-sm italic leading-relaxed text-foreground/80">
                        &ldquo;{order.dispute.reason}&rdquo;
                      </p>
                    ) : null}
                    {order.dispute.openedAt ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Raised on {formatDate(order.dispute.openedAt)}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {order.dispute &&
                order.status !== "DISPUTED" &&
                order.dispute.status !== "OPEN" ? (
                  <div className="mb-1 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 dark:bg-emerald-500/5">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                        Dispute resolved (raised by{" "}
                        {order.dispute.openedBy === "BRAND"
                          ? "Brand"
                          : "Creator"}
                        )
                      </p>
                    </div>
                    {order.dispute.resolutionNotes ? (
                      <p className="mt-2 text-sm italic leading-relaxed text-foreground/80">
                        &ldquo;{order.dispute.resolutionNotes}&rdquo;
                      </p>
                    ) : null}
                    {order.dispute.openedAt || order.dispute.resolvedAt ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {order.dispute.openedAt
                          ? `Raised on ${formatDate(order.dispute.openedAt)}`
                          : ""}
                        {order.dispute.openedAt && order.dispute.resolvedAt
                          ? " · "
                          : ""}
                        {order.dispute.resolvedAt
                          ? `Resolved on ${formatDate(order.dispute.resolvedAt)}`
                          : ""}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {/* The shipping stretch, forwards and back. Sits above the
                    act-on-behalf buttons because it is the common case: a
                    parcel the normal flow got wrong, not a brief to decide. */}
                <OrderStageControl
                  orderId={order.id}
                  status={order.status}
                  requiresPhysicalProductShipment={
                    order.requiresPhysicalProductShipment
                  }
                  history={order.stageHistory}
                />
                {(canAcceptBrief || canRejectBrief || canCancelOrder) && (
                  <div className="space-y-3 rounded-2xl border border-border/50 bg-muted/20 p-3 dark:border-border/10">
                    <p className="text-[11px] font-black uppercase tracking-[0.12em] text-muted-foreground">
                      Brief stage · act on behalf
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 w-full justify-start rounded-xl border-emerald-500/20 bg-emerald-500/10 text-emerald-700 shadow-none hover:bg-emerald-500/20 hover:text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-300"
                      disabled={!canAcceptBrief || isActionPending}
                      onClick={() => setConfirmAction("brief-accept")}
                    >
                      {acceptBriefMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Accept brief (as creator)
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 w-full justify-start rounded-xl border-rose-500/20 bg-rose-500/10 text-rose-700 shadow-none hover:bg-rose-500/20 hover:text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                      disabled={!canRejectBrief || isActionPending}
                      onClick={() => setBriefRejectDialogOpen(true)}
                    >
                      {rejectBriefMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Ban className="h-4 w-4" />
                      )}
                      Reject brief (as creator)
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 w-full justify-start rounded-xl border-amber-500/20 bg-amber-500/10 text-amber-700 shadow-none hover:bg-amber-500/20 hover:text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/20 dark:hover:text-amber-300"
                      disabled={!canCancelOrder || isActionPending}
                      onClick={() => setCancelDialogOpen(true)}
                    >
                      {cancelOrderMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CircleSlash className="h-4 w-4" />
                      )}
                      Cancel order (as brand)
                    </Button>
                  </div>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-full justify-start rounded-xl border-emerald-500/20 bg-emerald-500/10 text-emerald-700 shadow-none hover:bg-emerald-500/20 hover:text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-300"
                  disabled={!canMarkCreatorPaid || isActionPending}
                  onClick={() => setConfirmAction("mark-creator-paid")}
                >
                  {markCreatorPaidMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BadgeDollarSign className="h-4 w-4" />
                  )}
                  Mark creator paid
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-full justify-start rounded-xl border-rose-500/20 bg-rose-500/10 text-rose-700 shadow-none hover:bg-rose-500/20 hover:text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                  disabled={!canRejectOrder || isActionPending}
                  onClick={() => setRejectDialogOpen(true)}
                >
                  {rejectOrderMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Ban className="h-4 w-4" />
                  )}
                  Reject
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-full justify-start rounded-xl border-slate-500/20 bg-slate-500/10 text-slate-700 shadow-none hover:bg-slate-500/20 hover:text-slate-800 dark:border-slate-500/20 dark:bg-slate-500/10 dark:text-slate-300 dark:hover:bg-slate-500/20 dark:hover:text-slate-200"
                  disabled={!canResolveDispute || isActionPending}
                  onClick={() => setCloseDisputeDialogOpen(true)}
                >
                  {closeDisputeMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CircleSlash className="h-4 w-4" />
                  )}
                  Close dispute (no refund)
                </Button>
                {refundComplete ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-full justify-start rounded-xl border-emerald-500/20 bg-emerald-500/10 text-emerald-700 shadow-none dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400"
                    disabled
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Refund done to the brand
                  </Button>
                ) : isRejectedOrRefunded && !wasCharged ? (
                  // Nothing was ever collected through Razorpay, so there is no
                  // refund to issue. A greyed-out button alone would leave the
                  // admin wondering what they are missing — say why.
                  <div className="rounded-xl border border-border/60 bg-muted/40 p-4">
                    <p className="text-sm font-semibold text-foreground">
                      Nothing to refund
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {order.paidAt
                        ? "This order was settled entirely with store credit — no money was charged through Razorpay. Any amount due goes back to the brand's credit balance, not to their card."
                        : "The brand was never charged for this order. No refund or credit is due."}
                    </p>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-full justify-start rounded-xl border-amber-500/20 bg-amber-500/10 text-amber-700 shadow-none hover:bg-amber-500/20 hover:text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/20 dark:hover:text-amber-300"
                    disabled={!canRefundOrder || isActionPending}
                    onClick={() => setConfirmAction("refund")}
                  >
                    {refundOrderMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    Refund to brand
                  </Button>
                )}
                {/* <p className="pt-2 text-xs leading-relaxed text-muted-foreground">
                  Available actions are based on the current order status. Paid
                  creator requires Accepted, reject requires Disputed, and
                  refund requires Rejected.
                </p> */}
              </CardContent>
            </Card>
          </motion.div>

          <motion.div variants={itemVariants}>
            <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
              <CardHeader className="border-b border-border/50 bg-muted/30 px-6 py-5 dark:border-border/10 dark:bg-card/20">
                <CardTitle className="flex items-center gap-2 font-headline text-lg font-bold text-foreground">
                  <Clock className="h-5 w-5 text-primary" />
                  Order Journey
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6">
                <TrackingTimeline items={timelineItems} />
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* Full width: the rows carry an event name, a recipient and three
            timestamps, which the narrow sidebar column would wrap to shreds. */}
        <motion.div variants={itemVariants} className="xl:col-span-3">
          <OrderNotificationLogCard orderId={order.id} />
        </motion.div>

        <motion.div variants={itemVariants} className="xl:col-span-3">
          <Card className="overflow-hidden rounded-3xl border-border/50 bg-linear-to-b from-card to-secondary/10 shadow-sm dark:border-border/10 dark:from-black/80 dark:to-black/50">
            <CardHeader className="border-b border-border/50 px-8 py-6 dark:border-border/10">
              <CardTitle className="flex items-center gap-2 font-headline text-xl font-bold text-foreground">
                <FileText className="h-5 w-5 text-muted-foreground" />
                System Details
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6 p-8">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-2xl border border-border/50 bg-background/80 p-4 shadow-sm backdrop-blur">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    <History className="h-3 w-3" />
                    Revisions
                  </p>
                  <p className="text-xl font-extrabold">
                    {order.revisionCount}{" "}
                    <span className="text-sm font-medium text-muted-foreground">
                      / {order.maxRevisionsSnapshot}
                    </span>
                  </p>
                </div>
                <div className="rounded-2xl border border-border/50 bg-background/80 p-4 shadow-sm backdrop-blur">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    <FileText className="h-3 w-3" />
                    Brief
                  </p>
                  {order.hasBrief ? (
                    <Badge className="border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 font-bold text-emerald-600 shadow-none hover:bg-emerald-500/20">
                      Submitted
                    </Badge>
                  ) : (
                    <Badge
                      variant="secondary"
                      className="px-2.5 py-0.5 font-bold shadow-none"
                    >
                      Pending
                    </Badge>
                  )}
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-3">
                <CopyableId
                  label="Razorpay Order ID"
                  id={order.razorpayOrderId}
                />
                <CopyableId
                  label="Razorpay Payment ID"
                  id={order.razorpayPaymentId}
                />
                <CopyableId
                  label="Razorpay Refund ID"
                  id={order.razorpayRefundId}
                />
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </motion.div>

      <Dialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open && !isActionPending) setConfirmAction(null);
        }}
      >
        <DialogContent showCloseButton={!isActionPending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ConfirmIcon className="h-4 w-4 text-primary" />
              {confirmActionCopy.title}
            </DialogTitle>
            <DialogDescription>
              {confirmActionCopy.description}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isActionPending}
              onClick={() => setConfirmAction(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isActionPending}
              onClick={handleConfirmAction}
            >
              {isActionPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              {confirmActionCopy.action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={rejectDialogOpen}
        onOpenChange={(open) => {
          if (!open && !rejectOrderMutation.isPending)
            setRejectDialogOpen(false);
        }}
      >
        <DialogContent showCloseButton={!rejectOrderMutation.isPending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Ban className="h-4 w-4 text-destructive" />
              Reject Order
            </DialogTitle>
            <DialogDescription>
              This marks the order rejected and resolves open disputes as
              refunded. Add internal resolution notes if helpful.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Resolution notes
            </p>
            <Textarea
              value={rejectNotes}
              onChange={(event) => setRejectNotes(event.target.value)}
              disabled={rejectOrderMutation.isPending}
              maxLength={2000}
              placeholder="Optional admin notes"
              className="min-h-28"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={rejectOrderMutation.isPending}
              onClick={() => setRejectDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={rejectOrderMutation.isPending}
              onClick={handleRejectOrder}
            >
              {rejectOrderMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Reject Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={closeDisputeDialogOpen}
        onOpenChange={(open) => {
          if (!open && !isActionPending) {
            setCloseDisputeDialogOpen(false);
            setDisputeNotes("");
          }
        }}
      >
        <DialogContent showCloseButton={!isActionPending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CircleSlash className="h-4 w-4 text-primary" />
              Close Dispute
            </DialogTitle>
            <DialogDescription>
              This closes the dispute without a refund and returns the order to
              the state it was in before the dispute, so it can continue.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Resolution notes
            </p>
            <Textarea
              value={disputeNotes}
              onChange={(event) => setDisputeNotes(event.target.value)}
              disabled={isActionPending}
              maxLength={2000}
              placeholder="Optional admin notes"
              className="min-h-28"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isActionPending}
              onClick={() => {
                setCloseDisputeDialogOpen(false);
                setDisputeNotes("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isActionPending}
              onClick={handleCloseDispute}
            >
              {isActionPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Close Dispute
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={briefRejectDialogOpen}
        onOpenChange={(open) => {
          if (!open && !rejectBriefMutation.isPending) {
            setBriefRejectDialogOpen(false);
            setBriefRejectNotes("");
          }
        }}
      >
        <DialogContent showCloseButton={!rejectBriefMutation.isPending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Ban className="h-4 w-4 text-destructive" />
              Reject brief on the creator&rsquo;s behalf
            </DialogTitle>
            <DialogDescription>
              Ends the order before acceptance, exactly as if the creator
              declined the brief. Both parties are emailed that the support team
              ended the order, with the reason below. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Reason (required, shared with both parties)
            </p>
            <Textarea
              value={briefRejectNotes}
              onChange={(event) => setBriefRejectNotes(event.target.value)}
              disabled={rejectBriefMutation.isPending}
              maxLength={2000}
              placeholder="Why is support rejecting this brief?"
              className="min-h-28"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={rejectBriefMutation.isPending}
              onClick={() => {
                setBriefRejectDialogOpen(false);
                setBriefRejectNotes("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                rejectBriefMutation.isPending ||
                briefRejectNotes.trim().length < 3
              }
              onClick={handleRejectBrief}
            >
              {rejectBriefMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Reject brief
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={cancelDialogOpen}
        onOpenChange={(open) => {
          if (!open && !cancelOrderMutation.isPending) {
            setCancelDialogOpen(false);
            setCancelNotes("");
          }
        }}
      >
        <DialogContent showCloseButton={!cancelOrderMutation.isPending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CircleSlash className="h-4 w-4 text-destructive" />
              Cancel order on the brand&rsquo;s behalf
            </DialogTitle>
            <DialogDescription>
              Ends the order before the creator accepts, exactly as if the brand
              cancelled. Both parties are emailed that the support team ended
              the order, with the reason below. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Reason (required, shared with both parties)
            </p>
            <Textarea
              value={cancelNotes}
              onChange={(event) => setCancelNotes(event.target.value)}
              disabled={cancelOrderMutation.isPending}
              maxLength={2000}
              placeholder="Why is support cancelling this order?"
              className="min-h-28"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={cancelOrderMutation.isPending}
              onClick={() => {
                setCancelDialogOpen(false);
                setCancelNotes("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                cancelOrderMutation.isPending || cancelNotes.trim().length < 3
              }
              onClick={handleCancelOrder}
            >
              {cancelOrderMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Cancel order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
