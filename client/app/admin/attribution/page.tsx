"use client";

import { useState } from "react";
import {
  Megaphone,
  Mail,
  MessageCircle,
  Bell,
  Link2,
  MousePointerClick,
} from "lucide-react";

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
import { useAdminAttributionSummaryQuery } from "@/features/admin/hooks/use-admin-attribution-summary-query";
import { useAdminCreatorAttributionSummaryQuery } from "@/features/admin/hooks/use-admin-creator-attribution-summary-query";
import { useAdminBrandAttributionSummaryQuery } from "@/features/admin/hooks/use-admin-brand-attribution-summary-query";
import {
  useNotificationClickSummaryQuery,
  useNotificationClickRecipientsQuery,
} from "@/features/notifications/hooks/use-notification-clicks";
import type {
  NotificationChannelName,
  NotificationClickSummaryRow,
} from "@/features/notifications/types";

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

type Tab = "orders" | "creators" | "brands" | "clicks";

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

/** Drill-down dialog: which recipients clicked a given event. */
function ClickRecipientsDialog({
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
                      {fmtDateTime(r.lastClickedAt)}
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

/** Clicks view: which notification events get their button clicked, by channel. */
function ClicksView({ windowDays }: { windowDays: number }) {
  const { data, isLoading, isError } =
    useNotificationClickSummaryQuery(windowDays);
  const [selected, setSelected] = useState<NotificationClickSummaryRow | null>(
    null,
  );

  if (isError) {
    return (
      <Card className="p-6 text-sm text-destructive">
        Could not load the click report.
      </Card>
    );
  }
  if (isLoading) return <LoadingState />;

  const rows = data?.rows ?? [];
  const totalClicks = rows.reduce((s, r) => s + r.totalClicks, 0);

  if (rows.length === 0) {
    return (
      <Card className="p-8 text-center">
        <div className="text-sm font-semibold">No clicks recorded yet</div>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          Clicks are recorded from the moment this ships — there is no history
          before it. Once notifications go out and recipients tap the button,
          they show up here. Try widening the range.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {totalClicks.toLocaleString("en-IN")} clicks across{" "}
        {rows.length.toLocaleString("en-IN")} event/channel rows. Select a row
        to see which recipients clicked.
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

      <ClickRecipientsDialog
        row={selected}
        windowDays={windowDays}
        onClose={() => setSelected(null)}
      />
    </div>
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
    { id: "clicks", label: "Notification clicks" },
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
            How our notification links and campaigns drive the business.{" "}
            <strong>Orders</strong>, <strong>Creator profiles</strong> and{" "}
            <strong>Brand registrations</strong> track conversions that arrived
            carrying a UTM tag (an order placed, a profile finished, a brand
            signed up). <strong>Notification clicks</strong> tracks who taps the
            button in our emails, WhatsApp and push — regardless of whether they
            convert.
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
      ) : tab === "brands" ? (
        <BrandsView windowDays={windowDays} />
      ) : (
        <ClicksView windowDays={windowDays} />
      )}
    </div>
  );
}
