import { useQuery } from "@tanstack/react-query";
import { fetchAdminCreatorAttributionSummary } from "../api/fetch-admin-creator-attribution-summary";

export const adminCreatorAttributionSummaryQueryKey = (windowDays: number) => [
  "admin",
  "creators",
  "attribution-summary",
  windowDays,
];

export function useAdminCreatorAttributionSummaryQuery(
  windowDays: number,
  enabled = true,
) {
  return useQuery({
    queryKey: adminCreatorAttributionSummaryQueryKey(windowDays),
    queryFn: () => fetchAdminCreatorAttributionSummary(windowDays),
    enabled,
    staleTime: 30_000,
  });
}
