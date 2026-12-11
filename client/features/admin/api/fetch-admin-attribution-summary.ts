import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type { AdminAttributionSummary } from "../types";

/**
 * Fetch the UTM attribution report. `windowDays` counts orders placed in the
 * last N days; pass 0 (or omit) for all time.
 */
export async function fetchAdminAttributionSummary(
  windowDays?: number,
): Promise<AdminAttributionSummary> {
  const { data } = await api.get<AdminAttributionSummary>(
    ENDPOINTS.ADMIN.ORDERS.ATTRIBUTION_SUMMARY,
    { params: windowDays ? { windowDays } : undefined },
  );
  return data;
}
