"use client";

import { useState } from "react";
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
import { useAdminAttributionSummaryQuery } from "@/features/admin/hooks/use-admin-attribution-summary-query";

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

/** paise → "₹1,234" (whole rupees; attribution is a scale read, not accounting). */
function formatPaise(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format((paise || 0) / 100);
}

/**
 * The medium tells you the channel the click came through. Our notification
 * links tag email / whatsapp / push; anything else is a value a brand arrived
 * with on the landing page. A small icon makes the channel scannable.
 */
function MediumBadge({ medium }: { medium: string }) {
  const label = medium || "—";
  const icon =
    medium === "email" ? (
      <Mail className="size-3.5" />
    ) : medium === "whatsapp" ? (
      <MessageCircle className="size-3.5" />
    ) : medium === "push" ? (
      <Bell className="size-3.5" />
    ) : (
      <Link2 className="size-3.5" />
    );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
      {icon}
      {label}
    </span>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: React.ReactNode;
}) {
  return (
    <Card className="h-full p-4">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-2 text-3xl font-bold tabular-nums">{value}</div>
      {hint ? (
        <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
      ) : null}
    </Card>
  );
}

export default function AttributionPage() {
  const [range, setRange] = useState<string>("30");
  const { data, isLoading, isError, error } = useAdminAttributionSummaryQuery(
    Number(range),
  );

  const attributedShare =
    data && data.totalOrders > 0
      ? Math.round((data.attributedOrders / data.totalOrders) * 100)
      : 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Megaphone className="size-6" />
            Attribution
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Orders that arrived carrying a UTM tag &mdash; the links in our
            notification emails and WhatsApp messages, plus any campaign a brand
            landed with. One row per source / medium / campaign the order was
            placed under.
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
          Could not load attribution
          {error instanceof Error ? `: ${error.message}` : "."}
        </Card>
      ) : isLoading ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-96" />
        </div>
      ) : !data ? null : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Attributed orders"
              value={data.attributedOrders.toLocaleString("en-IN")}
              hint={`${attributedShare}% of ${data.totalOrders.toLocaleString(
                "en-IN",
              )} orders in this window`}
              icon={<Megaphone className="size-3.5" />}
            />
            <StatCard
              label="Attributed value"
              value={formatPaise(data.attributedValuePaise)}
              hint="Net value of tagged orders"
            />
            <StatCard
              label="UTM cohorts"
              value={data.rows.length.toLocaleString("en-IN")}
              hint="Distinct source / medium / campaign combinations"
            />
          </div>

          {data.rows.length === 0 ? (
            <Card className="p-8 text-center">
              <div className="text-sm font-semibold">
                No tagged orders in this window
              </div>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                Attribution is recorded from the moment an order is placed after
                clicking a tagged notification link, or landing with a campaign
                UTM. Give it a few days of real traffic, or widen the range.
              </p>
            </Card>
          ) : (
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Medium</th>
                      <th className="px-4 py-3">Campaign</th>
                      <th className="px-4 py-3 text-right">Orders</th>
                      <th className="px-4 py-3 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row, i) => (
                      <tr
                        key={`${row.source}|${row.medium}|${row.campaign}|${i}`}
                        className="border-b last:border-0 hover:bg-accent/40"
                      >
                        <td className="px-4 py-3 font-medium">
                          {row.source || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <MediumBadge medium={row.medium} />
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {row.campaign || "—"}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {row.orders.toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatPaise(row.valuePaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
