"use client";

import { Badge } from "@/components/ui/badge";
import { describeSkipReason } from "../lib/skip-reasons";
import type { NotificationLogStatus } from "../types";

/**
 * Shared presentation for a delivery-log row's outcome.
 *
 * Two screens read these rows — the global log and one order's history — and
 * an admin moving between them should not have to re-learn what a colour
 * means. Keeping the status badge, the skip explanation and the error line
 * here is what makes "bounced" look the same in both.
 */

/** Muted for the expected outcomes, outline for the ones worth looking at. */
export function statusVariant(
  status: NotificationLogStatus,
): "default" | "secondary" | "outline" | "muted" {
  if (status === "DELIVERED" || status === "READ") return "default";
  if (status === "SENT") return "secondary";
  if (status === "SKIPPED" || status === "QUEUED") return "muted";
  return "outline";
}

/** FAILED, BOUNCED and COMPLAINED: the message did not arrive. */
export function isFailure(status: NotificationLogStatus): boolean {
  return (
    status === "FAILED" || status === "BOUNCED" || status === "COMPLAINED"
  );
}

export function LogStatusBadge({ status }: { status: NotificationLogStatus }) {
  return (
    <Badge
      variant={statusVariant(status)}
      // Filled rather than outlined: an outline reads as a quieter state than
      // the filled "delivered" beside it, which is backwards on a screen whose
      // whole purpose is finding the message that never arrived.
      className={
        isFailure(status)
          ? "border-transparent bg-red-100 text-red-800"
          : undefined
      }
    >
      {status.toLowerCase()}
    </Badge>
  );
}

/**
 * A skipped row, explained.
 *
 * The reason is worth a sentence rather than a slug: most skips are the engine
 * behaving correctly (the reminder was no longer needed, the recipient opted
 * out) and look identical to the two that are not — a schedule row pulled out
 * from under a queued job, or a record the worker could not read.
 */
export function SkipReason({ reason }: { reason: string }) {
  const { label, detail, tone } = describeSkipReason(reason);
  return (
    <span className="block">
      <span
        className={
          tone === "attention"
            ? "font-medium text-amber-700"
            : tone === "contact"
              ? "font-medium text-foreground"
              : "font-medium"
        }
      >
        {label}
      </span>
      {detail && (
        <span className="text-muted-foreground mt-0.5 block">{detail}</span>
      )}
    </span>
  );
}

/**
 * Why a send failed, as the provider or the worker put it.
 *
 * Clamped, with the whole thing on hover. A provider rejection is one line,
 * but a Prisma validation error dumps the entire query — and two of those turn
 * the log into a wall of red that hides every other row.
 */
export function LogErrorMessage({ message }: { message: string }) {
  return (
    // No `block` here: line-clamp needs display:-webkit-box and `block` would
    // win, quietly undoing the clamp.
    <span className="line-clamp-3 text-red-600" title={message}>
      {message}
    </span>
  );
}
