"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mail, MessageCircle, Bell, MousePointerClick } from "lucide-react";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useNotificationClickSummaryQuery,
  useNotificationClickRecipientsQuery,
} from "@/features/notifications/hooks/use-notification-clicks";
import type {
  NotificationChannelName,
  NotificationClickSummaryRow,
} from "@/features/notifications/types";

const RANGE_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "0", label: "All time" },
] as const;

function ChannelBadge({ channel }: { channel: NotificationChannelName }) {
  const map = {
    EMAIL: { icon: <Mail className="size-3.5" />, label: "email" },
    WHATSAPP: { icon: <MessageCircle className="size-3.5" />, label: "whatsapp" },
    PUSH: { icon: <Bell className="size-3.5" />, label: "push" },
  } as const;
  const { icon, label } = map[channel] ?? map.EMAIL;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
      {icon}
      {label}
    </span>
  );
}

function fmt(dt: string): string {
  try {
    return new Date(dt).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return dt;
  }
}

/** Drill-down: who clicked a given event. */
function RecipientsDialog({
  row,
  windowDays,
  onClose,
}: {
  row: NotificationClickSummaryRow | null;
  windowDays: number;
  onClose: () => void;
}) {
  const { data, isLoading } = useNotificationClickRecipientsQuery({
    eventKey: row?.eventKey ?? null,
    channel: row?.channel,
    windowDays,
  });

  return (
    <Dialog open={Boolean(row)} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {row?.label ?? row?.eventKey}
            {row ? <ChannelBadge channel={row.channel} /> : null}
          </DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : !data || data.recipients.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No clicks recorded for this event in the window.
          </p>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-background">
                <tr className="border-b text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-2">Recipient</th>
                  <th className="py-2 pr-2">Type</th>
                  <th className="py-2 pr-2 text-right">Clicks</th>
                  <th className="py-2 pl-2 text-right">Last clicked</th>
                </tr>
              </thead>
              <tbody>
                {data.recipients.map((r, i) => (
                  <tr key={`${r.toAddress}|${i}`} className="border-b last:border-0">
                    <td className="py-2 pr-2 font-medium">{r.toAddress}</td>
                    <td className="py-2 pr-2 text-muted-foreground">
                      {r.recipientProfileType ?? "—"}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {r.clickCount}
                    </td>
                    <td className="py-2 pl-2 text-right text-muted-foreground">
                      {fmt(r.lastClickedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function NotificationClicksPage() {
  const [range, setRange] = useState("30");
  const [selected, setSelected] = useState<NotificationClickSummaryRow | null>(
    null,
  );
  const windowDays = Number(range);
  const { data, isLoading, isError } =
    useNotificationClickSummaryQuery(windowDays);

  const rows = data?.rows ?? [];
  const totalClicks = rows.reduce((s, r) => s + r.totalClicks, 0);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <Link
        href="/admin/notifications"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Notifications
      </Link>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <MousePointerClick className="size-6" />
            Notification clicks
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Which notification events get their button clicked, by channel.
            Select a row to see which recipients clicked. Counts the button in
            every email, WhatsApp and push we send.
          </p>
        </div>

        <Select value={range} onValueChange={setRange}>
          <SelectTrigger className="w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isError ? (
        <Card className="p-6 text-sm text-destructive">
          Could not load the click report.
        </Card>
      ) : isLoading ? (
        <Skeleton className="h-96" />
      ) : rows.length === 0 ? (
        <Card className="p-8 text-center">
          <div className="text-sm font-semibold">No clicks recorded yet</div>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Clicks are recorded from the moment this ships — there is no history
            before it. Once notifications go out and recipients tap the button,
            they show up here. Try widening the range.
          </p>
        </Card>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {totalClicks.toLocaleString("en-IN")} clicks across{" "}
            {rows.length.toLocaleString("en-IN")} event/channel rows.
          </p>
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Channel</th>
                    <th className="px-4 py-3 text-right">Sent</th>
                    <th className="px-4 py-3 text-right">Clicked</th>
                    <th className="px-4 py-3 text-right">Click rate</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr
                      key={`${r.eventKey}|${r.channel}|${i}`}
                      onClick={() => setSelected(r)}
                      className="cursor-pointer border-b last:border-0 hover:bg-accent/40"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium">{r.label ?? r.eventKey}</div>
                        <div className="text-xs text-muted-foreground">
                          {r.eventKey}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <ChannelBadge channel={r.channel} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {r.sent.toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {r.clickedRecipients.toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {r.clickRate}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <RecipientsDialog
        row={selected}
        windowDays={windowDays}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
