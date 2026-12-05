"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Film,
  Play,
  RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import {
  adminOrderDeliveriesQueryKey,
  hasPreviewInFlight,
  useAdminOrderDeliveriesQuery,
} from "../api/get-admin-order-deliveries";
import { retryAdminDeliveryPreview } from "../api/admin-order-actions";
import { adminOrderDetailsQueryKey } from "../hooks/use-admin-order-details-query";
import type { OrderDeliveryItem } from "@/features/orders/api/get-brand-order-deliveries";

/**
 * A delivery only moves its order to DELIVERED once the watermarked,
 * brand-facing preview copies exist. Until then the brand sees nothing — but
 * this card lists the ORIGINAL files with no watermark gating, so it happily
 * renders a finished-looking video for an order still sitting in
 * BRIEF_ACCEPTED, drifting past its due date while the creator is marked late
 * for work she actually submitted.
 *
 * So every reel carries the preview state it was built from, and anything that
 * is not "ready" is shown as what it is: submitted, not delivered.
 */
type PreviewStatus = NonNullable<OrderDeliveryItem["previewStatus"]>;

function isDelivered(status: PreviewStatus | undefined): boolean {
  // Historical rows predate the column and default to "ready" server-side;
  // treat a missing value the same way rather than flagging every old order.
  return status === undefined || status === "ready";
}

/** Retryable here means "no automatic path will pick this up again". */
function isRetryable(status: PreviewStatus | undefined): boolean {
  return status === "dead" || status === "failed";
}

function previewStateCopy(status: PreviewStatus): {
  badge: string;
  headline: string;
  detail: string;
  tone: "warn" | "danger";
} {
  switch (status) {
    case "pending":
    case "processing":
      return {
        badge: "Processing",
        headline: "Preview still being generated",
        detail:
          "The creator has submitted this file. The order moves to Content Delivered on its own once the watermarked copy is ready.",
        tone: "warn",
      };
    case "failed":
      return {
        badge: "Not delivered",
        headline: "Preview generation failed",
        detail:
          "An automatic retry is still owed, so this may clear on its own. Retry now to re-drive it immediately.",
        tone: "warn",
      };
    case "dead":
    default:
      return {
        badge: "Not delivered",
        headline: "Preview generation gave up",
        detail:
          "Every retry was spent, and nothing will pick this up again on its own. The brand cannot see this video and the order has not reached Content Delivered.",
        tone: "danger",
      };
  }
}

interface ReelItem {
  key: string;
  deliveryId: string;
  url: string;
  kind: "video" | "image";
  label: string;
  approved: boolean;
  previewStatus?: PreviewStatus;
}

function deliveryLabel(item: OrderDeliveryItem, isLatest: boolean): string {
  if (item.revisionsUsed <= 0) {
    return isLatest ? "Delivery" : "Initial delivery";
  }
  return `Revision ${item.revisionsUsed}`;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function ReelCard({ item }: { item: ReelItem }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const delivered = isDelivered(item.previewStatus);
  const state = delivered ? null : previewStateCopy(item.previewStatus!);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  };

  return (
    <div
      className={cn(
        "relative aspect-[9/16] w-[200px] shrink-0 snap-start overflow-hidden rounded-2xl border bg-black sm:w-[220px]",
        state?.tone === "danger"
          ? "border-destructive/60"
          : state
            ? "border-amber-500/60"
            : "border-border",
      )}
    >
      {item.kind === "video" ? (
        <video
          ref={videoRef}
          // Load just the first frame so the card shows a still, not a blank
          // box; playback starts on click.
          src={`${item.url}#t=0.1`}
          className={cn(
            "size-full object-cover",
            // Desaturated so an undelivered file never reads, at a glance, as
            // finished work sitting alongside the delivered ones. Still fully
            // playable — this is the only surface that can review the file and
            // decide whether it is worth another run.
            !delivered && "opacity-60 grayscale",
          )}
          playsInline
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onLoadedMetadata={(e) =>
            setDuration((e.currentTarget.duration as number) || null)
          }
        />
      ) : (
        <Image
          src={item.url}
          alt={item.label}
          fill
          sizes="220px"
          className={cn("object-cover", !delivered && "opacity-60 grayscale")}
          unoptimized
        />
      )}

      {item.kind === "video" ? (
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Pause video" : "Play video"}
          className={cn(
            "absolute inset-0 z-10 flex items-center justify-center transition",
            playing ? "bg-transparent hover:bg-black/10" : "bg-black/20",
          )}
        >
          {!playing ? (
            <span className="flex size-12 items-center justify-center rounded-full bg-white/95 text-neutral-900 shadow-lg">
              <Play className="size-5 fill-neutral-900" strokeWidth={0} />
            </span>
          ) : null}
        </button>
      ) : null}

      {/* Duration badge (top-left) */}
      {item.kind === "video" && duration != null ? (
        <span className="pointer-events-none absolute left-2 top-2 z-20 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
          <Play className="size-2.5 fill-white" strokeWidth={0} />
          {formatDuration(duration)}
        </span>
      ) : null}

      {/* Delivery state badge (top-right) */}
      {state ? (
        <span
          className={cn(
            "absolute right-2 top-2 z-20 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white shadow",
            state.tone === "danger" ? "bg-destructive" : "bg-amber-500",
          )}
        >
          <AlertTriangle className="size-3" />
          {state.badge}
        </span>
      ) : item.approved ? (
        <span className="absolute right-2 top-2 z-20 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-white shadow">
          <CheckCircle2 className="size-3" />
          Approved
        </span>
      ) : null}

      {/* Delivery label (bottom) */}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/75 to-transparent px-3 pb-2 pt-6 text-[11px] font-semibold text-white">
        {item.label}
        {state ? (
          <span className="block text-[10px] font-medium text-white/80">
            Submitted, not delivered
          </span>
        ) : null}
      </span>
    </div>
  );
}

/**
 * The operator panel for a delivery the brand cannot see. Carries the reason
 * the pipeline recorded, because the decision it supports — retry, or ask the
 * creator to re-upload — turns entirely on whether the file was at fault.
 */
function StuckDeliveryNotice({
  orderId,
  delivery,
}: {
  orderId: string;
  delivery: OrderDeliveryItem;
}) {
  const status = delivery.previewStatus as PreviewStatus;
  const state = previewStateCopy(status);
  const queryClient = useQueryClient();

  const retry = useMutation({
    mutationFn: () =>
      retryAdminDeliveryPreview({ orderId, deliveryId: delivery.id }),
    onSuccess: async () => {
      toast.success(
        "Queued. This card tracks it from here — you do not need to reload.",
      );
      // Pick the new `pending` up straight away, which is also what starts the
      // query polling; it reports the outcome when the encode settles.
      await queryClient.invalidateQueries({
        queryKey: adminOrderDeliveriesQueryKey(orderId),
      });
    },
    onError: (err: unknown) => {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message ?? "Could not queue this delivery for another attempt.";
      toast.error(message);
    },
  });

  return (
    <div
      className={cn(
        "mb-5 rounded-xl border p-4",
        state.tone === "danger"
          ? "border-destructive/40 bg-destructive/5"
          : "border-amber-500/40 bg-amber-500/5",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle
              className={cn(
                "size-4 shrink-0",
                state.tone === "danger" ? "text-destructive" : "text-amber-600",
              )}
            />
            {state.headline}
            {delivery.revisionsUsed > 0
              ? ` — revision ${delivery.revisionsUsed}`
              : ""}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{state.detail}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Submitted {new Date(delivery.createdAt).toLocaleString()}
            {typeof delivery.previewAttempts === "number"
              ? ` · ${delivery.previewAttempts} attempt${
                  delivery.previewAttempts === 1 ? "" : "s"
                }`
              : ""}
            {delivery.previewUpdatedAt
              ? ` · last tried ${new Date(
                  delivery.previewUpdatedAt,
                ).toLocaleString()}`
              : ""}
          </p>
          {delivery.previewError ? (
            <p className="mt-2 break-words rounded-md bg-background/60 p-2 font-mono text-[11px] text-muted-foreground">
              {delivery.previewError}
            </p>
          ) : null}
        </div>

        {isRetryable(status) ? (
          <button
            type="button"
            onClick={() => retry.mutate()}
            disabled={retry.isPending}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold transition hover:bg-muted disabled:opacity-60"
          >
            {retry.isPending ? (
              <Spinner className="size-4" />
            ) : (
              <RotateCcw className="size-4" />
            )}
            Retry preview
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Admin-only reel gallery of every video/asset delivered for an order (initial
 * + revisions), shown as a horizontal carousel of portrait cards. Videos from
 * the accepted delivery (the latest one, once `acceptedAt` is set) carry an
 * "Approved" badge; anything whose watermark preview never completed is
 * greyed, badged and called out above the carousel.
 */
export function AdminOrderVideosCard({
  orderId,
  acceptedAt,
}: {
  orderId: string;
  acceptedAt?: string | null;
}) {
  const { data, isLoading, isError } = useAdminOrderDeliveriesQuery(orderId);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const stuck = useMemo(
    () => (data?.items ?? []).filter((d) => !isDelivered(d.previewStatus)),
    [data],
  );

  // Announce the end of a wait this page is the only place to see.
  //
  // While an encode is in flight the query above polls; the moment it settles
  // the polling stops and the card quietly changes shape. That is easy to miss
  // and says nothing about WHICH way it went, so say it out loud — and refresh
  // the order details, because a successful encode is exactly what moves the
  // order to DELIVERED and the Order Journey beside this card is still showing
  // the stage it had before.
  const wasInFlight = useRef(false);
  useEffect(() => {
    const inFlight = hasPreviewInFlight(data?.items);
    if (wasInFlight.current && !inFlight) {
      const stillStuck = (data?.items ?? []).some(
        (d) => !isDelivered(d.previewStatus),
      );
      if (stillStuck) {
        toast.error(
          "Preview generation failed again. The reason below is from the latest attempt.",
        );
      } else {
        toast.success(
          "Preview ready — this order has moved to Content Delivered.",
        );
      }
      void queryClient.invalidateQueries({
        queryKey: adminOrderDetailsQueryKey(orderId),
      });
    }
    wasInFlight.current = inFlight;
  }, [data, orderId, queryClient]);

  const reels = useMemo<ReelItem[]>(() => {
    const items = [...(data?.items ?? [])].reverse(); // newest first
    const latestId = items[0]?.id;
    const approvedOrder = Boolean(acceptedAt);
    return items.flatMap((delivery) => {
      const isLatest = delivery.id === latestId;
      const label = deliveryLabel(delivery, isLatest);
      const approved = isLatest && approvedOrder;
      return delivery.assets
        .filter((a) => a.url && (a.kind === "video" || a.kind === "image"))
        .map((a) => ({
          key: a.key,
          deliveryId: delivery.id,
          url: a.url,
          kind: a.kind,
          label,
          approved,
          previewStatus: delivery.previewStatus,
        }));
    });
  }, [data, acceptedAt]);

  const scrollByOne = (direction: 1 | -1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const firstCard = el.firstElementChild as HTMLElement | null;
    const amount = firstCard
      ? firstCard.offsetWidth + 16
      : el.clientWidth * 0.9;
    el.scrollBy({ left: direction * amount, behavior: "smooth" });
  };

  return (
    <div className="glass-panel rounded-2xl p-6">
      <div className="mb-5 flex items-center gap-2">
        <Film className="size-5 text-primary" />
        <h2 className="font-headline text-xl font-bold">Order Videos</h2>
        {data ? (
          <span className="text-sm text-muted-foreground">
            ({reels.length})
          </span>
        ) : null}
      </div>

      {stuck.map((delivery) => (
        <StuckDeliveryNotice
          key={delivery.id}
          orderId={orderId}
          delivery={delivery}
        />
      ))}

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Spinner className="size-6 text-muted-foreground" />
        </div>
      ) : isError ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          We could not load this order&apos;s videos right now.
        </p>
      ) : reels.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No videos have been delivered for this order yet.
        </p>
      ) : (
        <div className="relative">
          <div
            ref={scrollerRef}
            className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]"
          >
            {reels.map((reel) => (
              <ReelCard key={reel.key} item={reel} />
            ))}
          </div>

          {reels.length > 1 ? (
            <>
              <button
                type="button"
                aria-label="Scroll left"
                onClick={() => scrollByOne(-1)}
                className="absolute left-1 top-1/2 z-30 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/90 text-foreground shadow-md transition hover:bg-background"
              >
                <ChevronLeft className="size-5" />
              </button>
              <button
                type="button"
                aria-label="Scroll right"
                onClick={() => scrollByOne(1)}
                className="absolute right-1 top-1/2 z-30 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/90 text-foreground shadow-md transition hover:bg-background"
              >
                <ChevronRight className="size-5" />
              </button>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
