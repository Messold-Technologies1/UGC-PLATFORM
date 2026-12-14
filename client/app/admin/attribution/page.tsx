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
import { useAdminAttributionSummaryQuery } from "@/features/admin/hooks/use-admin-attribution-summary-query";
import { useAdminCreatorAttributionSummaryQuery } from "@/features/admin/hooks/use-admin-creator-attribution-summary-query";
import { useAdminBrandAttributionSummaryQuery } from "@/features/admin/hooks/use-admin-brand-attribution-summary-query";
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

type Tab = "orders" | "creators" | "brands";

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
 * links tag email / whatsapp / push; anything else is a value someone arrived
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

function LoadingState() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-96" />
    </div>
  );
}

function EmptyState({
  what,
  conversion,
}: {
  what: string;
  conversion: string;
}) {
  return (
    <Card className="p-8 text-center">
      <div className="text-sm font-semibold">No tagged {what} in this window</div>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        Attribution is recorded when a {conversion} after clicking a tagged
        notification link, or landing with a campaign UTM. Give it a few days of
        real traffic, or widen the range.
      </p>
    </Card>
  );
}

/** Orders view: cohorts carry a count and a value. */
function OrdersView({ windowDays }: { windowDays: number }) {
  const { data, isLoading, isError, error } = useAdminAttributionSummaryQuery(
    windowDays,
  );

  if (isError) {
    return (
      <Card className="p-6 text-sm text-destructive">
        Could not load attribution
        {error instanceof Error ? `: ${error.message}` : "."}
      </Card>
    );
  }
  if (isLoading) return <LoadingState />;
  if (!data) return null;

  const share =
    data.totalOrders > 0
      ? Math.round((data.attributedOrders / data.totalOrders) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Attributed orders"
          value={data.attributedOrders.toLocaleString("en-IN")}
          hint={`${share}% of ${data.totalOrders.toLocaleString("en-IN")} orders in this window`}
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
        <EmptyState what="orders" conversion="order is placed" />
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
                    <td className="px-4 py-3 font-medium">{row.source || "—"}</td>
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

      <OrderClicksSection windowDays={windowDays} />
    </div>
  );
}

/** Creators view: a completed profile is the conversion, so count only (no value). */
function CreatorsView({ windowDays }: { windowDays: number }) {
  const { data, isLoading, isError, error } =
    useAdminCreatorAttributionSummaryQuery(windowDays);

  if (isError) {
    return (
      <Card className="p-6 text-sm text-destructive">
        Could not load attribution
        {error instanceof Error ? `: ${error.message}` : "."}
      </Card>
    );
  }
  if (isLoading) return <LoadingState />;
  if (!data) return null;

  const share =
    data.totalCompletions > 0
      ? Math.round((data.attributedCompletions / data.totalCompletions) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Attributed completions"
          value={data.attributedCompletions.toLocaleString("en-IN")}
          hint={`${share}% of ${data.totalCompletions.toLocaleString("en-IN")} profile completions in this window`}
          icon={<Megaphone className="size-3.5" />}
        />
        <StatCard
          label="UTM cohorts"
          value={data.rows.length.toLocaleString("en-IN")}
          hint="Distinct source / medium / campaign combinations"
        />
      </div>

      {data.rows.length === 0 ? (
        <EmptyState what="completions" conversion="creator finishes their profile" />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Medium</th>
                  <th className="px-4 py-3">Campaign</th>
                  <th className="px-4 py-3 text-right">Completions</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, i) => (
                  <tr
                    key={`${row.source}|${row.medium}|${row.campaign}|${i}`}
                    className="border-b last:border-0 hover:bg-accent/40"
                  >
                    <td className="px-4 py-3 font-medium">{row.source || "—"}</td>
                    <td className="px-4 py-3">
                      <MediumBadge medium={row.medium} />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {row.campaign || "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {row.completions.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

/** Brands view: a registration is the conversion, so count only (no value). */
function BrandsView({ windowDays }: { windowDays: number }) {
  const { data, isLoading, isError, error } =
    useAdminBrandAttributionSummaryQuery(windowDays);

  if (isError) {
    return (
      <Card className="p-6 text-sm text-destructive">
        Could not load attribution
        {error instanceof Error ? `: ${error.message}` : "."}
      </Card>
    );
  }
  if (isLoading) return <LoadingState />;
  if (!data) return null;

  const share =
    data.totalRegistrations > 0
      ? Math.round((data.attributedRegistrations / data.totalRegistrations) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Attributed registrations"
          value={data.attributedRegistrations.toLocaleString("en-IN")}
          hint={`${share}% of ${data.totalRegistrations.toLocaleString("en-IN")} brand registrations in this window`}
          icon={<Megaphone className="size-3.5" />}
        />
        <StatCard
          label="UTM cohorts"
          value={data.rows.length.toLocaleString("en-IN")}
          hint="Distinct source / medium / campaign combinations"
        />
      </div>

      {data.rows.length === 0 ? (
        <EmptyState what="registrations" conversion="brand registers" />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Medium</th>
                  <th className="px-4 py-3">Campaign</th>
                  <th className="px-4 py-3 text-right">Registrations</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, i) => (
                  <tr
                    key={`${row.source}|${row.medium}|${row.campaign}|${i}`}
                    className="border-b last:border-0 hover:bg-accent/40"
                  >
                    <td className="px-4 py-3 font-medium">{row.source || "—"}</td>
                    <td className="px-4 py-3">
                      <MediumBadge medium={row.medium} />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {row.campaign || "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {row.registrations.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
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
  const [tab, setTab] = useState<Tab>("orders");
  const windowDays = Number(range);

  const tabs: { id: Tab; label: string }[] = [
    { id: "orders", label: "Orders" },
    { id: "creators", label: "Creator profiles" },
    { id: "brands", label: "Brand registrations" },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Megaphone className="size-6" />
            Attribution
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Conversions that arrived carrying a UTM tag &mdash; the links in our
            notification emails and WhatsApp messages, plus any campaign someone
            landed with. <strong>Orders</strong> tracks placed orders (and, below
            that, which orders were opened from a notification click);{" "}
            <strong>Creator profiles</strong> tracks creators who finished their
            profile; <strong>Brand registrations</strong> tracks brands that
            signed up.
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

      <div className="mb-6 inline-flex rounded-lg border bg-muted/30 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.id
                ? "bg-background shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "orders" ? (
        <OrdersView windowDays={windowDays} />
      ) : tab === "creators" ? (
        <CreatorsView windowDays={windowDays} />
      ) : (
        <BrandsView windowDays={windowDays} />
      )}
    </div>
  );
}
