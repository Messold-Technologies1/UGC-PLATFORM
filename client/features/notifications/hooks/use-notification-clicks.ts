import { useQuery } from "@tanstack/react-query";
import {
  fetchClickRecipients,
  fetchClickSummary,
} from "../api/notifications-api";

export function useNotificationClickSummaryQuery(windowDays: number) {
  return useQuery({
    queryKey: ["admin", "notifications", "click-summary", windowDays],
    queryFn: () => fetchClickSummary(windowDays),
    staleTime: 30_000,
  });
}

export function useNotificationClickRecipientsQuery(params: {
  eventKey: string | null;
  channel?: string;
  windowDays: number;
}) {
  return useQuery({
    queryKey: [
      "admin",
      "notifications",
      "click-recipients",
      params.eventKey,
      params.channel ?? null,
      params.windowDays,
    ],
    queryFn: () =>
      fetchClickRecipients({
        eventKey: params.eventKey as string,
        channel: params.channel,
        windowDays: params.windowDays,
      }),
    enabled: Boolean(params.eventKey),
    staleTime: 30_000,
  });
}
