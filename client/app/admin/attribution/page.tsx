"use client";

import { useState } from "react";
import Link from "next/link";
import { Megaphone, Mail, MessageCircle, Bell, Link2 } from "lucide-react";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useNotificationOrderClicksQuery } from "@/features/notifications/hooks/use-notification-clicks";
import type { NotificationChannelName } from "@/features/notifications/types";

/**
 * Window options. The value is the `windowDays` the API takes; 0 means all
 * time (the API treats 0/omitted the same).
 */
const RANGE_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "0", label: "All time" },
] as const;


/**
 * Orders view: which orders were opened from a notification click — which
 * event opened them and the medium. (No "order placed after a click"
 * conversion view; that is not tracked here.)
 */
function OrdersView({ windowDays }: { windowDays: number }) {
  return <OrderClicksSection windowDays={windowDays} />;
}

/** Channel badge for the clicks tab (clicks carry an uppercase channel, not a UTM medium). */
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

function fmtDateTime(dt: string): string {
  try {
    return new Date(dt).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return dt;
  }
}

/**
 * Orders opened from a notification click — which order, which event opened it,
 * and the medium. Shown inside the Orders tab. One row per clicked
 * (order, event, channel).
 */
function OrderClicksSection({ windowDays }: { windowDays: number }) {
  const { data, isLoading, isError } =
    useNotificationOrderClicksQuery(windowDays);

  const rows = data?.rows ?? [];

  return (
    <Card className="p-5">
      <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
        Opened from a notification
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Which order a recipient opened by clicking the button, which event's
        message it was, and the channel. Independent of whether a new order
        followed.
      </p>

      {isError ? (
        <p className="mt-4 text-sm text-destructive">
          Could not load notification opens.
        </p>
      ) : isLoading ? (
        <div className="mt-4 space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No order notifications have been clicked in this window yet.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3">Opened via event</th>
                <th className="py-2 pr-3">Medium</th>
                <th className="py-2 pr-3">Who</th>
                <th className="py-2 pl-3 text-right">Opened at</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={`${r.orderId}|${r.eventKey}|${r.channel}|${i}`}
                  className="border-b last:border-0 hover:bg-accent/40"
                >
                  <td className="py-2 pr-3">
                    <Link
                      href={`/admin/orderManagement/${r.orderId}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {r.orderId.slice(0, 8)}
                    </Link>
                  </td>
                  <td className="py-2 pr-3">
                    <div className="font-medium">{r.label ?? r.eventKey}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.eventKey}
                    </div>
                  </td>
                  <td className="py-2 pr-3">
                    <ChannelBadge channel={r.channel} />
                  </td>
                  <td className="py-2 pr-3 text-muted-foreground">
                    {r.recipientProfileType ?? "—"}
                  </td>
                  <td className="py-2 pl-3 text-right text-muted-foreground">
                    {fmtDateTime(r.lastClickedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function AttributionPage() {
  const [range, setRange] = useState<string>("30");
  const windowDays = Number(range);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Megaphone className="size-6" />
            Attribution
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Which orders were opened from a notification click — which event
            opened each one and the medium. (Creator, brand and agency sign-up
            sources now show on the Creators and Brands lists.)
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

      <OrdersView windowDays={windowDays} />
    </div>
  );
}
