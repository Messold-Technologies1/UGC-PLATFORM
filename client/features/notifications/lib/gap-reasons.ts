import type { OrderNotificationGapReason } from "../types";

/**
 * Why a notification an order called for is not in its log, in words.
 *
 * Written the same way as the skip reasons, and for the same reason: the slug
 * alone cannot tell an admin whether they are looking at a fault or at the
 * system doing what it was told. "Never queued" and "support turned
 * notifications off for this stage" both mean nobody was told — only one of
 * them is a problem.
 */
export type GapReasonInfo = {
  label: string;
  detail: string;
  /**
   * - `fault`     — something is wrong; this is what the card exists for.
   * - `attention` — configuration that guarantees silence here.
   * - `normal`    — expected, or deliberate.
   */
  tone: "fault" | "attention" | "normal";
};

export const GAP_REASONS: Record<OrderNotificationGapReason, GapReasonInfo> = {
  never_queued: {
    label: "Never queued",
    detail:
      "Nothing was written for it at all — not even a skip — so the send was never attempted. Check that the event was emitted and that the queue was running.",
    tone: "fault",
  },
  not_due_yet: {
    label: "Not due yet",
    detail: "A delayed send whose time has not come. Nothing to do.",
    tone: "normal",
  },
  event_inactive: {
    label: "Event switched off",
    detail:
      "The event is deactivated in admin, deprecated, or no longer in the catalog, so nothing was ever going to send for this moment.",
    tone: "attention",
  },
  no_schedule: {
    label: "No timing row",
    detail:
      "The event is active but has no active schedule row with a channel on it, so there is nothing for it to send. Almost always a misconfiguration.",
    tone: "attention",
  },
  stage_set_without_notifying: {
    label: "Stage set without notifying",
    detail:
      "Support moved the order to this stage with notifications switched off, so the silence was asked for. Worth knowing anyway: the recipient was genuinely never told.",
    tone: "normal",
  },
};

export function describeGapReason(
  reason: OrderNotificationGapReason,
): GapReasonInfo {
  return (
    GAP_REASONS[reason] ?? {
      label: String(reason).replace(/_/g, " "),
      detail: "",
      tone: "normal",
    }
  );
}
