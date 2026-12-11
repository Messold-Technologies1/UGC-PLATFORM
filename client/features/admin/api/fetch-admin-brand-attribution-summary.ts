import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type { AdminBrandAttributionSummary } from "../types";

/**
 * Fetch the brand-registration attribution report. `windowDays` counts
 * registrations in the last N days; pass 0 (or omit) for all time.
 */
export async function fetchAdminBrandAttributionSummary(
  windowDays?: number,
): Promise<AdminBrandAttributionSummary> {
  const { data } = await api.get<AdminBrandAttributionSummary>(
    ENDPOINTS.ADMIN.BRANDS.ATTRIBUTION_SUMMARY,
    { params: windowDays ? { windowDays } : undefined },
  );
  return data;
}
