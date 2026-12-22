"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { NotificationLogEvent } from "@/lib/realtime-events";
import { fetchOrderNotificationLog } from "../api/notifications-api";
import { useNotificationLogSocket } from "./use-notification-log-socket";

export const orderNotificationLogKey = (orderId: string) =>
  ["admin", "notifications", "order-logs", orderId] as const;

/**
 * One order's notification history, kept current while it is on screen.
 *
 * The states worth watching for arrive long after anyone would sit waiting: a
 * send goes QUEUED → SENT at once, but DELIVERED, BOUNCED and FAILED come back
 * from the provider minutes later, by which time nobody is refreshing. So the
 * card listens to the same feed the global delivery log does, filtered to this
 * order.
 *
 * A row that arrives refetches rather than being merged into the cache. The
 * payload carries the log row, but not the two things this view is made of:
 * which stage the row belongs to and how each stage's outcomes tally. Both are
 * decided server-side, and reproducing them here would put a second copy of
 * the stage map in the browser, free to disagree with the one that drew the
 * page. One order's sends are rare — a few dozen across its whole life — so
 * the refetch is cheap and is always right.
 */
export function useOrderNotificationLog(orderId: string, enabled = true) {
  const queryClient = useQueryClient();
  const key = orderNotificationLogKey(orderId);

  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchOrderNotificationLog(orderId),
    enabled: enabled && Boolean(orderId),
  });

  const onRow = useCallback(
    (row: NotificationLogEvent) => {
      if (row.entityId !== orderId) return;
      // No-op until something has been fetched: with no cached log there is
      // nothing to bring up to date, and the query itself is already on its
      // way with the full picture.
      if (!queryClient.getQueryData(key)) return;
      void queryClient.invalidateQueries({ queryKey: key });
    },
    [orderId, queryClient, key],
  );

  const { live } = useNotificationLogSocket(onRow);

  return { ...query, live };
}
