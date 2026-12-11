import { useQuery } from "@tanstack/react-query";
import { fetchAdminAttributionSummary } from "../api/fetch-admin-attribution-summary";

export const adminAttributionSummaryQueryKey = (windowDays: number) => [
  "admin",
  "orders",
  "attribution-summary",
  windowDays,
];

export function useAdminAttributionSummaryQuery(
  windowDays: number,
  enabled = true,
) {
  return useQuery({
    queryKey: adminAttributionSummaryQueryKey(windowDays),
    queryFn: () => fetchAdminAttributionSummary(windowDays),
    enabled,
    staleTime: 30_000,
  });
}
