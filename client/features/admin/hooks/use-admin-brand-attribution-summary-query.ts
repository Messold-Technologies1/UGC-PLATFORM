import { useQuery } from "@tanstack/react-query";
import { fetchAdminBrandAttributionSummary } from "../api/fetch-admin-brand-attribution-summary";

export const adminBrandAttributionSummaryQueryKey = (windowDays: number) => [
  "admin",
  "brands",
  "attribution-summary",
  windowDays,
];

export function useAdminBrandAttributionSummaryQuery(
  windowDays: number,
  enabled = true,
) {
  return useQuery({
    queryKey: adminBrandAttributionSummaryQueryKey(windowDays),
    queryFn: () => fetchAdminBrandAttributionSummary(windowDays),
    enabled,
    staleTime: 30_000,
  });
}
