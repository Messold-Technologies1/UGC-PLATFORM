"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  ChevronDown,
  Mail,
  MessageCircle,
  MonitorSmartphone,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrderNotificationLog } from "../hooks/use-order-notification-log";
import { describeGapReason } from "../lib/gap-reasons";
import { isFailure, LogErrorMessage, LogStatusBadge, SkipReason } from "./log-status";
import { formatOffset } from "../types";
import type {
  NotificationChannel,
  OrderNotificationGap,
  OrderNotificationLogRow,
  OrderNotificationStage,
  OrderNotificationStageCounts,
  OrderNotificationStageGroup,
} from "../types";

const CHANNEL_ICON: Record<NotificationChannel, typeof Mail> = {
  EMAIL: Mail,
  WHATSAPP: MessageCircle,
  PUSH: MonitorSmartphone,
};

const CHANNEL_LABEL: Record<NotificationChannel, string> = {
  EMAIL: "Email",
  WHATSAPP: "WhatsApp",
  PUSH: "Browser push",
};

function time(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "—";
}

/**
 * Where it was addressed, in something an admin can act on.
 *
 * Push has no address — the engine stores a synthetic `push:<userId>` so one
 * row still means one person per event, with the fan-out across their browsers
 * happening below the log. Printing that uuid would be noise, so push says
 * what it actually means and keeps the stored value on hover. A skip decided
 * before an address was resolved leaves the column empty, which says so rather
 * than rendering a blank.
 */
function destination(row: OrderNotificationLogRow): {
  text: string;
  title?: string;
  mono: boolean;
} {
  if (row.channel === "PUSH") {
    return {
      text: "all registered browsers",
      title: row.toAddress || undefined,
      mono: false,
    };
  }
  if (!row.toAddress) return { text: "no address on file", mono: false };
  return { text: row.toAddress, mono: true };
}

/**
 * Which recipient this went to, in the words an admin uses.
 *
 * The profile type is the truth of where it was addressed; the event's
 * declared audience is the fallback for a staff send, which has no profile
 * row behind it.
 */
function recipientLabel(row: OrderNotificationLogRow): string {
  if (row.recipientProfileType) {
    const t = row.recipientProfileType;
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  if (row.recipientRole === "USER") return "Admin";
  if (row.recipientRole) {
    return row.recipientRole.charAt(0) + row.recipientRole.slice(1).toLowerCase();
  }
  return "Unknown";
}

/**
 * One order's notifications, in the order they were meant to happen.
 *
 * The question this answers is not "what was sent" — the global delivery log
 * does that — but "at this point in this order, was anybody actually told?".
 * Hence the grouping by stage and the failure reason sitting in the row rather
 * than behind a click: a message that never arrived is the only reason anyone
 * opens this.
 *
 * Admin surface only. These rows carry both parties' email addresses and phone
 * numbers, so nothing here may be reused on a brand or creator page without a
 * sanitised endpoint behind it.
 */
export function OrderNotificationLogCard({ orderId }: { orderId: string }) {
  const { data, isLoading, isError, live } = useOrderNotificationLog(orderId);
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  /**
   * Which stages start open: the one the order is in, and any with something
   * wrong — a send that failed, or one that was never made at all.
   *
   * A reader coming to this card has one of two reasons — seeing where the
   * order is now, or finding what went wrong — so both are open on arrival
   * and everything else is folded out of the way.
   */
  const defaultOpen = useMemo(() => {
    const open: Record<string, boolean> = {};
    for (const stage of data?.stages ?? []) {
      open[stage.stage] =
        stage.isCurrent || stage.counts.failed > 0 || stage.neverQueued > 0;
    }
    return open;
  }, [data]);

  const isOpen = (stage: OrderNotificationStage) =>
    opened[stage] ?? defaultOpen[stage] ?? false;

  return (
    // Styled to sit beside the admin order page's other cards rather than
    // against the default Card chrome, which would read as a stray panel.
    <Card className="overflow-hidden rounded-3xl border-border/50 shadow-sm dark:border-border/10 dark:bg-black/60">
      <CardHeader className="border-b border-border/50 bg-muted/30 px-6 py-5 dark:border-border/10 dark:bg-card/20">
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 font-headline text-lg font-bold text-foreground">
          <span className="flex items-center gap-2">
            <BellRing className="h-5 w-5 text-primary" />
            Notification delivery
          </span>
          <span
            className="text-muted-foreground flex items-center gap-2 text-xs font-normal"
            title={
              live
                ? "Updates as sends are made and as providers confirm them."
                : "Not connected — reload to see new rows."
            }
          >
            <span
              className={`h-2 w-2 rounded-full ${
                live ? "animate-pulse bg-green-500" : "bg-neutral-300"
              }`}
            />
            {live ? "Live" : "Offline"}
          </span>
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-3 p-6">
        {isLoading && (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        )}

        {isError && (
          <p className="text-muted-foreground text-sm">
            Could not load this order&apos;s notifications.
          </p>
        )}

        {data && data.stages.length === 0 && (
          <p className="text-muted-foreground text-sm">
            {data.predatesLog
              ? "This order ran before the delivery log began, so its notifications are not recorded here. They were sent by the system this replaced."
              : "Nothing has been sent for this order yet."}
          </p>
        )}

        {data && data.stages.length > 0 && (
          <>
            <TotalsLine counts={data.totals} neverQueued={data.neverQueued} />

            {data.predatesLog && (
              // Without this an order that straddles the cutover reads as
              // though its early stages went unannounced, when in truth they
              // were announced by the notifiers this engine replaced.
              <p className="text-muted-foreground text-xs">
                Part of this order happened before the delivery log began
                {data.logStartedAt ? ` on ${time(data.logStartedAt)}` : ""}.
                Those notifications were sent by the system this replaced and
                are not recorded here.
              </p>
            )}

            <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/50">
              {data.stages.map((stage) => (
                <StageSection
                  key={stage.stage}
                  stage={stage}
                  open={isOpen(stage.stage)}
                  onToggle={() =>
                    setOpened((prev) => ({
                      ...prev,
                      [stage.stage]: !isOpen(stage.stage),
                    }))
                  }
                />
              ))}
            </div>

            {data.truncated && (
              <p className="text-amber-700 text-xs">
                This order has more notifications than this view shows. The
                oldest are listed; the rest are in the full delivery log.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** The one-line answer, before anyone expands anything. */
function TotalsLine({
  counts,
  neverQueued,
}: {
  counts: OrderNotificationStageCounts;
  neverQueued: number;
}) {
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="text-foreground font-medium">
        {counts.total} notification{counts.total === 1 ? "" : "s"}
      </span>
      <span>· {counts.delivered} delivered</span>
      {counts.sent > 0 && <span>· {counts.sent} sent, unconfirmed</span>}
      {counts.queued > 0 && <span>· {counts.queued} queued</span>}
      {counts.skipped > 0 && <span>· {counts.skipped} skipped</span>}
      {counts.failed > 0 && (
        <span className="flex items-center gap-1 font-medium text-red-600">
          <AlertTriangle className="h-3.5 w-3.5" />
          {counts.failed} failed
        </span>
      )}
      {neverQueued > 0 && (
        // Counted apart from the statuses on purpose: these are not rows that
        // went wrong, they are sends this order called for and never got, and
        // nothing in the log above would hint that they are missing.
        <span className="flex items-center gap-1 font-medium text-red-600">
          <AlertTriangle className="h-3.5 w-3.5" />
          {neverQueued} never sent
        </span>
      )}
    </p>
  );
}

function StageSection({
  stage,
  open,
  onToggle,
}: {
  stage: OrderNotificationStageGroup;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="hover:bg-muted/40 flex w-full items-center justify-between gap-3 p-3 text-left"
      >
        <span className="flex flex-wrap items-center gap-2">
          <ChevronDown
            className={`h-4 w-4 shrink-0 transition-transform ${
              open ? "" : "-rotate-90"
            }`}
          />
          <span className="font-medium">{stage.label}</span>
          {stage.isCurrent && (
            <Badge variant="secondary" className="text-xs">
              current stage
            </Badge>
          )}
        </span>
        <span className="text-muted-foreground flex shrink-0 items-center gap-2 text-xs">
          {stage.neverQueued > 0 && (
            <span className="font-medium text-red-600">
              {stage.neverQueued} never sent
            </span>
          )}
          {stage.counts.failed > 0 && (
            <span className="font-medium text-red-600">
              {stage.counts.failed} failed
            </span>
          )}
          {stage.counts.skipped > 0 && <span>{stage.counts.skipped} skipped</span>}
          {stage.counts.total > 0 && (
            <span>
              {stage.counts.total} message{stage.counts.total === 1 ? "" : "s"}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="border-t">
          <ul className="divide-y divide-border/50">
            {stage.rows.map((row) => (
              <LogRow key={row.id} row={row} />
            ))}
          </ul>
          {stage.gaps.length > 0 && <GapList gaps={stage.gaps} />}
        </div>
      )}
    </div>
  );
}

/**
 * What this stage called for and did not get.
 *
 * Kept below the rows and visibly apart from them, because these are not log
 * entries: nothing was written, so there is no status, no timestamp and
 * nothing a provider can be asked about. The log above says what happened;
 * this says what should have.
 */
function GapList({ gaps }: { gaps: OrderNotificationGap[] }) {
  return (
    <div className="bg-muted/30 border-t border-dashed p-3">
      <p className="text-muted-foreground mb-2 text-xs font-medium uppercase tracking-wide">
        Expected at this stage, not in the log
      </p>
      <ul className="space-y-2">
        {gaps.map((gap) => (
          <GapRow
            key={`${gap.eventKey}|${gap.channel ?? "-"}|${gap.offsetMinutes ?? "-"}`}
            gap={gap}
          />
        ))}
      </ul>
    </div>
  );
}

function GapRow({ gap }: { gap: OrderNotificationGap }) {
  const { label, detail, tone } = describeGapReason(gap.reason);
  const Icon = gap.channel ? CHANNEL_ICON[gap.channel] : AlertTriangle;

  return (
    <li className="text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex items-center gap-2">
          <Icon
            className={`h-4 w-4 shrink-0 ${
              tone === "fault" ? "text-red-600" : "text-muted-foreground"
            }`}
          />
          <span className="truncate">{gap.eventLabel ?? gap.eventKey}</span>
          {gap.channel && (
            <span className="text-muted-foreground text-xs">
              · {CHANNEL_LABEL[gap.channel]}
              {gap.offsetMinutes ? ` · ${formatOffset(gap.offsetMinutes)}` : ""}
            </span>
          )}
        </p>
        <Badge
          variant={tone === "fault" ? "outline" : "muted"}
          className={
            tone === "fault"
              ? "border-transparent bg-red-100 text-red-800"
              : tone === "attention"
                ? "border-transparent bg-amber-100 text-amber-800"
                : undefined
          }
        >
          {label}
        </Badge>
      </div>
      <p className="text-muted-foreground mt-1 text-xs">
        {gap.reason === "not_due_yet" && gap.dueAt
          ? `Due ${time(gap.dueAt)}.`
          : `The order reached this moment on ${time(gap.momentAt)}.`}{" "}
        {detail}
      </p>
    </li>
  );
}

function LogRow({ row }: { row: OrderNotificationLogRow }) {
  const Icon = CHANNEL_ICON[row.channel];
  const failed = isFailure(row.status);
  const to = destination(row);

  return (
    <li className={`p-3 text-sm ${failed ? "bg-red-50/50" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium">
            <Icon
              className="text-muted-foreground h-4 w-4 shrink-0"
              aria-label={CHANNEL_LABEL[row.channel]}
            />
            <span className="truncate">{row.eventLabel ?? row.eventKey}</span>
          </p>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {CHANNEL_LABEL[row.channel]} to {recipientLabel(row)} ·{" "}
            <span className={to.mono ? "font-mono" : undefined} title={to.title}>
              {to.text}
            </span>
            {row.offsetMinutes > 0 && ` · ${formatOffset(row.offsetMinutes)}`}
          </p>
        </div>
        <LogStatusBadge status={row.status} />
      </div>

      <p className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <span>Queued {time(row.queuedAt)}</span>
        {row.sentAt && <span>Sent {time(row.sentAt)}</span>}
        {row.deliveredAt && <span>Delivered {time(row.deliveredAt)}</span>}
        {row.failedAt && (
          <span className="font-medium text-red-600">
            Failed {time(row.failedAt)}
          </span>
        )}
        {row.clickCount > 0 && (
          <span>
            Opened {row.clickCount} time{row.clickCount === 1 ? "" : "s"}
          </span>
        )}
      </p>

      {row.errorMessage && (
        <div className="mt-2 text-xs">
          <LogErrorMessage message={row.errorMessage} />
        </div>
      )}

      {row.skippedReason && (
        <div className="mt-2 text-xs">
          <SkipReason reason={row.skippedReason} />
        </div>
      )}

      {row.renderedSubject && (
        <p className="text-muted-foreground mt-2 truncate text-xs italic">
          {row.renderedSubject}
        </p>
      )}
    </li>
  );
}
