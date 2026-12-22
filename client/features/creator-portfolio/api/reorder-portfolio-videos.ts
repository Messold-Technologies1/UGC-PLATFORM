import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type { PortfolioApiRequestOptions, PortfolioVideoApi } from "./types";

/**
 * PUT `/api/creator-portfolio/videos/reorder` — write the creator's own
 * arrangement.
 *
 * Send the ids in the order they should appear, first tile first; the server
 * numbers them 0..n-1 and returns the whole portfolio in its new order. Only
 * the run the drag actually touched needs sending — anything left out keeps its
 * relative place behind the ids sent.
 */
export async function reorderPortfolioVideos(
  videoIds: string[],
  options?: PortfolioApiRequestOptions,
): Promise<PortfolioVideoApi[]> {
  const payload = options?.adminCreatorId
    ? { videoIds, creatorId: options.adminCreatorId }
    : { videoIds };

  const { data } = await api.put<PortfolioVideoApi[]>(
    ENDPOINTS.CREATOR_PORTFOLIO.VIDEOS_REORDER,
    payload,
  );
  return data;
}
