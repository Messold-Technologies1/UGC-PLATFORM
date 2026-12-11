import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type { AdminCreatorAttributionSummary } from "../types";

/**
 * Fetch the creator profile-completion attribution report. `windowDays` counts
 * completions in the last N days; pass 0 (or omit) for all time.
 */
export async function fetchAdminCreatorAttributionSummary(
  windowDays?: number,
): Promise<AdminCreatorAttributionSummary> {
  const { data } = await api.get<AdminCreatorAttributionSummary>(
    ENDPOINTS.ADMIN.CREATORS.ATTRIBUTION_SUMMARY,
    { params: windowDays ? { windowDays } : undefined },
  );
  return data;
}
