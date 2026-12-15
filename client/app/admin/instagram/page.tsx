"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Instagram,
  RefreshCw,
  RotateCw,
  Search,
  TriangleAlert,
} from "lucide-react";

import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { InstagramStatusBadge } from "@/features/admin/instagram/instagram-status-badge";
import {
  useInstagramConnectionsQuery,
  useInstagramHealthQuery,
  useRefreshInstagramTokensMutation,
  useResyncFailingInstagramMutation,
} from "@/features/admin/instagram/use-instagram-connections";
import type { AdminInstagramConnection } from "@/features/admin/instagram/types";

function formatDate(value?: string): string {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * The nightly sync runs once a day, so a row untouched for appreciably longer
 * than that has not actually been retried — whatever reason it is showing was
 * written by an earlier run and may no longer be true.
 */
const STALE_AFTER_MS = 26 * 60 * 60 * 1000;

function hoursSince(value: string): number {
  return (Date.now() - new Date(value).getTime()) / 3_600_000;
}

function describeAge(hours: number): string {
  if (hours < 48) return `${Math.round(hours)}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/**
 * Says when this connection was last actually attempted, and calls out a
 * reason that predates the last sync run. Without this, a problem row that the
 * batch never got to looks exactly like one diagnosed minutes ago — which is
 * how 103 connections sat showing a two-day-old error that nobody could tell
 * was two days old.
 */
function AttemptCell({ row }: { row: AdminInstagramConnection }) {
  if (!row.lastAttemptedAt) return <span>—</span>;
  const hours = hoursSince(row.lastAttemptedAt);
  const stale = hours > STALE_AFTER_MS / 3_600_000;
  return (
    <span className={stale ? "text-amber-600 dark:text-amber-500" : undefined}>
      {describeAge(hours)}
    </span>
  );
}

function StaleReasonNote({ row }: { row: AdminInstagramConnection }) {
  if (row.reason.severity === "ok") return null;
  if (!row.lastAttemptedAt) return null;
  if (hoursSince(row.lastAttemptedAt) <= STALE_AFTER_MS / 3_600_000) {
    return null;
  }
  return (
    <p className="mt-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] leading-relaxed text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
      Last attempted {describeAge(hoursSince(row.lastAttemptedAt))} — this
      reason was written by an earlier run and may be out of date.
    </p>
  );
}

function StatTile({
  label,
  value,
  hint,
  tone = "default",
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "warning" | "critical" | "ok";
  icon?: React.ReactNode;
}) {
  const toneClass =
    tone === "critical"
      ? "text-rose-600"
      : tone === "warning"
        ? "text-amber-600"
        : tone === "ok"
          ? "text-emerald-600"
          : "text-foreground";
  return (
    <Card className="h-full p-4">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className={`mt-2 text-3xl font-bold tabular-nums ${toneClass}`}>
        {value}
      </div>
      {hint ? (
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </Card>
  );
}

/**
 * Expiry, in the terms that matter: a token inside the refresh window is
 * routine, one already past it is a creator who has to reconnect by hand.
 */
function ExpiryCell({ row }: { row: AdminInstagramConnection }) {
  if (row.daysUntilExpiry === undefined) {
    return (
      <span className="text-muted-foreground">
        {row.status ? "Unknown" : "—"}
      </span>
    );
  }
  if (row.daysUntilExpiry < 0) {
    return (
      <span className="font-medium text-rose-600">
        {Math.abs(row.daysUntilExpiry)}d ago
      </span>
    );
  }
  return (
    <span
      className={
        row.daysUntilExpiry <= 7 ? "font-medium text-amber-600" : undefined
      }
    >
      in {row.daysUntilExpiry}d
    </span>
  );
}

function ConnectionRow({ row }: { row: AdminInstagramConnection }) {
  return (
    <div className="grid grid-cols-1 gap-3 border-b border-border/40 px-4 py-4 last:border-b-0 md:grid-cols-12 md:items-start">
      <div className="md:col-span-3">
        <Link
          href={`/admin/creators/${row.creatorProfileId}`}
          className="font-semibold text-foreground hover:underline"
        >
          {row.displayName}
        </Link>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">
          {row.email ?? "no email"}
        </div>
        {row.phone ? (
          <div className="text-xs text-muted-foreground">{row.phone}</div>
        ) : null}
        <div className="mt-1 flex flex-wrap gap-1">
          {row.isListed ? (
            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
              Listed
            </span>
          ) : null}
          {row.completeProfile && !row.isListed ? (
            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-700">
              Complete
            </span>
          ) : null}
          {row.approvalStatus ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
              {row.approvalStatus.replace(/_/g, " ").toLowerCase()}
            </span>
          ) : null}
        </div>
      </div>

      <div className="md:col-span-2">
        <div className="text-sm">
          {row.username ? (
            <a
              href={`https://instagram.com/${row.username}`}
              target="_blank"
              rel="noreferrer noopener"
              className="text-foreground hover:underline"
            >
              @{row.username}
            </a>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </div>
        {row.followersCount !== undefined ? (
          <div className="text-xs text-muted-foreground">
            {row.followersCount.toLocaleString()} followers
          </div>
        ) : null}
      </div>

      <div className="md:col-span-5">
        <InstagramStatusBadge reason={row.reason} />
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {row.reason.detail}
        </p>
        {row.lastSyncError ? (
          <details className="mt-1.5">
            <summary className="cursor-pointer text-[11px] font-semibold text-muted-foreground hover:text-foreground">
              Instagram&apos;s raw message
            </summary>
            <p className="mt-1 break-words rounded bg-muted/60 p-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
              {row.lastSyncErrorCode !== undefined ? (
                // Meta's own number. Worth showing verbatim: it is what you
                // search their docs for, and it is what the reason above was
                // classified from.
                <span className="font-semibold">
                  code {row.lastSyncErrorCode} ·{" "}
                </span>
              ) : null}
              {row.lastSyncError}
            </p>
          </details>
        ) : null}
        <StaleReasonNote row={row} />
      </div>

      <div className="space-y-0.5 text-xs text-muted-foreground md:col-span-2">
        <div>
          <span className="font-semibold">Connected</span>{" "}
          {formatDate(row.connectedAt)}
        </div>
        <div>
          <span className="font-semibold">Expires</span>{" "}
          <ExpiryCell row={row} />
        </div>
        <div>
          <span className="font-semibold">Last sync</span>{" "}
          {formatDate(row.lastSyncedAt)}
        </div>
        <div>
          <span className="font-semibold">Last tried</span>{" "}
          <AttemptCell row={row} />
        </div>
      </div>
    </div>
  );
}

export default function AdminInstagramPage() {
  const [search, setSearch] = useState("");
  const [problemsOnly, setProblemsOnly] = useState(true);
  const [includeNeverConnected, setIncludeNeverConnected] = useState(false);

  const health = useInstagramHealthQuery();
  const connections = useInstagramConnectionsQuery({
    problemsOnly,
    includeNeverConnected,
    search: search.trim() || undefined,
  });
  const refresh = useRefreshInstagramTokensMutation();
  const resync = useResyncFailingInstagramMutation();

  const statusCounts = useMemo(() => {
    const map = new Map(
      (health.data?.byStatus ?? []).map((row) => [row.status, row.count]),
    );
    return {
      active: map.get("ACTIVE") ?? 0,
      expired: map.get("EXPIRED") ?? 0,
      revoked: map.get("REVOKED") ?? 0,
      error: map.get("ERROR") ?? 0,
    };
  }, [health.data]);

  const misconfigured =
    health.data && (!health.data.refreshConfigured || !health.data.cronEnabled);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white">
              <Instagram className="h-5 w-5" />
            </span>
            Instagram connections
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Token health across every creator. An Instagram token dies 60 days
            after it is issued, and the nightly cron rotates it 7 days before
            that — but a token can also be killed early by a password change,
            which no refresh can recover. Those creators have to reconnect
            themselves.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => resync.mutate()}
            disabled={resync.isPending || statusCounts.error === 0}
            className="gap-2"
            title={
              statusCounts.error === 0
                ? "No connection is currently failing"
                : "Queue every failing connection for an immediate re-sync"
            }
          >
            <RotateCw
              className={`h-4 w-4 ${resync.isPending ? "animate-spin" : ""}`}
            />
            {resync.isPending
              ? "Queueing…"
              : `Re-sync ${statusCounts.error} failing`}
          </Button>
          <Button
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            className="gap-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${refresh.isPending ? "animate-spin" : ""}`}
            />
            {refresh.isPending ? "Running…" : "Run token refresh"}
          </Button>
        </div>
      </header>

      {misconfigured ? (
        <Card className="border-rose-500/40 bg-rose-500/5 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="text-sm">
              <p className="font-semibold text-rose-700">
                Token refresh is not running
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                {!health.data?.refreshConfigured ? (
                  <li>
                    Instagram app credentials or{" "}
                    <code className="font-mono text-xs">
                      SOCIAL_TOKEN_ENC_KEY
                    </code>{" "}
                    are missing, so no token can be refreshed.
                  </li>
                ) : null}
                {!health.data?.cronEnabled ? (
                  <li>
                    <code className="font-mono text-xs">
                      SOCIAL_METRICS_SYNC_ENABLED=false
                    </code>{" "}
                    disables the sync and the token-refresh cron.
                  </li>
                ) : null}
              </ul>
              <p className="mt-1.5 text-muted-foreground">
                Every connection below is on a 60-day fuse until this is fixed.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {health.isLoading ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : health.data ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <StatTile
            label="Connected"
            value={statusCounts.active}
            tone="ok"
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            hint={`of ${health.data.total} connections on file`}
          />
          <StatTile
            label="Needs reconnect"
            value={statusCounts.expired + statusCounts.revoked}
            tone={
              statusCounts.expired + statusCounts.revoked > 0
                ? "critical"
                : "default"
            }
            icon={<TriangleAlert className="h-3.5 w-3.5" />}
            hint="Expired or revoked — only the creator can fix these"
          />
          <StatTile
            label="Sync failing"
            value={statusCounts.error}
            tone={statusCounts.error > 0 ? "warning" : "default"}
            hint="Token is fine; retried automatically"
          />
          <StatTile
            label="Due for refresh"
            value={health.data.dueForRefresh}
            tone={health.data.alreadyLapsed > 0 ? "critical" : "default"}
            icon={<Clock className="h-3.5 w-3.5" />}
            hint={
              health.data.alreadyLapsed > 0
                ? `${health.data.alreadyLapsed} already past expiry — the cron is not keeping up`
                : `Inside the 7-day window${health.data.unknownExpiry > 0 ? `, plus ${health.data.unknownExpiry} with unknown expiry` : ""}`
            }
          />
          <StatTile
            label="Listed or complete"
            value={health.data.affectedListedOrComplete}
            tone={
              health.data.affectedListedOrComplete > 0 ? "critical" : "default"
            }
            hint="Creators brands can see, or queued for review, with no live Instagram"
          />
        </div>
      ) : null}

      {health.data?.lastRun ? (
        <p className="text-xs text-muted-foreground">
          Last refresh sweep in this process:{" "}
          <span className="font-medium text-foreground">
            {formatDate(health.data.lastRun.at)}
          </span>{" "}
          ({health.data.lastRun.trigger}) — {health.data.lastRun.due} due,{" "}
          {health.data.lastRun.refreshed} refreshed,{" "}
          {health.data.lastRun.failed} failed.
          {health.data.lastRun.skippedReason
            ? ` Skipped: ${health.data.lastRun.skippedReason}`
            : ""}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          No refresh sweep has run since this server process started. That is
          not by itself a fault — the record is in-memory and a deploy clears
          it. The container logs have the full history.
        </p>
      )}

      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-4 border-b border-border/40 px-4 py-3">
          <div className="relative min-w-56 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, email or Instagram handle"
              className="pl-9"
            />
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="problems-only"
              checked={problemsOnly}
              onCheckedChange={setProblemsOnly}
            />
            <Label htmlFor="problems-only" className="text-sm">
              Problems only
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="never-connected"
              checked={includeNeverConnected}
              onCheckedChange={setIncludeNeverConnected}
            />
            <Label htmlFor="never-connected" className="text-sm">
              Include never connected
            </Label>
          </div>
        </div>

        {connections.isLoading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-lg" />
            ))}
          </div>
        ) : connections.isError ? (
          <p className="p-6 text-sm text-rose-600">
            Could not load connections. Reload to try again.
          </p>
        ) : connections.data && connections.data.connections.length > 0 ? (
          <>
            <div className="hidden grid-cols-12 gap-3 border-b border-border/40 bg-muted/30 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground md:grid">
              <div className="col-span-3">Creator</div>
              <div className="col-span-2">Instagram</div>
              <div className="col-span-5">Status &amp; reason</div>
              <div className="col-span-2">Timeline</div>
            </div>
            {connections.data.connections.map((row) => (
              <ConnectionRow key={row.creatorProfileId} row={row} />
            ))}
            {connections.data.total > connections.data.connections.length ? (
              <p className="border-t border-border/40 px-4 py-3 text-xs text-muted-foreground">
                Showing {connections.data.connections.length} of{" "}
                {connections.data.total}. Narrow with search to see the rest.
              </p>
            ) : null}
          </>
        ) : (
          <div className="p-10 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
            <p className="mt-2 text-sm font-semibold">
              {problemsOnly
                ? "Every Instagram connection is healthy"
                : "No connections match"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {problemsOnly
                ? "Nothing is expired, revoked or failing to sync."
                : "Try a different search."}
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
