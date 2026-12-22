import { isAxiosError } from "axios";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type { PortfolioVideoApi } from "../api/types";
import { reorderPortfolioVideos } from "../api/reorder-portfolio-videos";
import { portfolioMyVideosQueryKey } from "../api/list-my-portfolio-videos";
import { portfolioAdminVideosQueryKey } from "../api/list-admin-portfolio-videos";

type ReorderPortfolioVideosVariables = {
  /** Video ids in their new order, first tile first. */
  videoIds: string[];
  adminCreatorId?: string;
};

type ReorderPortfolioVideosContext = {
  previousVideos?: PortfolioVideoApi[];
};

function reorderErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (typeof message === "string" && message.trim()) return message;
    if (Array.isArray(message) && message.length > 0) return message.join(", ");
    if (error.message.trim()) return error.message;
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Something went wrong";
}

function queryKeyFor(adminCreatorId?: string) {
  return adminCreatorId
    ? portfolioAdminVideosQueryKey(adminCreatorId)
    : portfolioMyVideosQueryKey;
}

/**
 * Save the order a creator dragged their portfolio into.
 *
 * The grid is already showing the new arrangement by the time this fires, so
 * the cache is rewritten to match rather than waiting on the round trip: a
 * tile that snapped back for a moment would read as the drag having failed.
 * The server's answer is the whole portfolio in its new order, which replaces
 * the cache outright — that is also how a tile the client had not seen (one
 * added in another tab) arrives in the right place.
 */
export function useReorderPortfolioVideosMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["creator-portfolio", "reorder-videos"],
    mutationFn: ({ videoIds, adminCreatorId }: ReorderPortfolioVideosVariables) =>
      reorderPortfolioVideos(videoIds, { adminCreatorId }),
    onMutate: async ({
      videoIds,
      adminCreatorId,
    }): Promise<ReorderPortfolioVideosContext> => {
      const queryKey = queryKeyFor(adminCreatorId);
      await queryClient.cancelQueries({ queryKey });

      const previousVideos =
        queryClient.getQueryData<PortfolioVideoApi[]>(queryKey);

      queryClient.setQueryData<PortfolioVideoApi[]>(queryKey, (current) => {
        if (!current) return current;
        const rank = new Map(videoIds.map((id, index) => [id, index]));
        // Anything the drag did not touch keeps its relative place behind the
        // ids sent — the same rule the server applies, so the optimistic order
        // and the saved one agree.
        return [...current].sort(
          (a, b) =>
            (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
            (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
        );
      });

      return { previousVideos };
    },
    onSuccess: (videos, { adminCreatorId }) => {
      queryClient.setQueryData(queryKeyFor(adminCreatorId), videos);
    },
    onError: (error, { adminCreatorId }, context) => {
      if (context?.previousVideos) {
        queryClient.setQueryData(
          queryKeyFor(adminCreatorId),
          context.previousVideos,
        );
      }
      toast.error("Could not save the new order", {
        description: reorderErrorMessage(error),
      });
    },
    onSettled: (_data, _error, { adminCreatorId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeyFor(adminCreatorId),
      });
    },
  });
}
