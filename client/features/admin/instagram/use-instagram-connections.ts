"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";

import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type {
  AdminInstagramConnection,
  AdminInstagramConnectionList,
  InstagramTokenHealth,
  InstagramResyncRun,
  InstagramTokenRefreshRun,
} from "./types";

export type InstagramConnectionFilters = {
  problemsOnly: boolean;
  includeNeverConnected: boolean;
  search?: string;
};

export const instagramHealthQueryKey = ["admin", "instagram-health"] as const;

export function useInstagramHealthQuery() {
  return useQuery({
    queryKey: instagramHealthQueryKey,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<InstagramTokenHealth>(
        ENDPOINTS.SOCIAL.ADMIN_INSTAGRAM_HEALTH,
        { signal },
      );
      return data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

export const instagramConnectionsQueryKey = (
  filters: InstagramConnectionFilters,
) => ["admin", "instagram-connections", filters] as const;

export function useInstagramConnectionsQuery(
  filters: InstagramConnectionFilters,
) {
  return useQuery({
    queryKey: instagramConnectionsQueryKey(filters),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<AdminInstagramConnectionList>(
        ENDPOINTS.SOCIAL.ADMIN_INSTAGRAM_CONNECTIONS,
        {
          params: {
            problemsOnly: filters.problemsOnly,
            includeNeverConnected: filters.includeNeverConnected,
            ...(filters.search ? { search: filters.search } : {}),
            limit: 200,
          },
          signal,
        },
      );
      return data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

function errorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (typeof message === "string" && message.trim()) return message;
    if (Array.isArray(message) && message.length > 0) return message.join(", ");
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Could not run the token refresh";
}

/**
 * Runs the same sweep the 03:00 UTC cron runs.
 *
 * The toast reports `due` as well as `refreshed`, because the two zeros mean
 * opposite things: nothing due is healthy, while everything due and nothing
 * refreshed means Instagram is refusing us.
 */
export function useRefreshInstagramTokensMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "instagram-refresh-tokens"],
    mutationFn: async () => {
      const { data } = await api.post<InstagramTokenRefreshRun>(
        ENDPOINTS.SOCIAL.ADMIN_INSTAGRAM_REFRESH_TOKENS,
      );
      return data;
    },
    onSuccess: (run) => {
      if (run.skippedReason) {
        toast.error(`Refresh did not run — ${run.skippedReason}`);
      } else if (run.due === 0) {
        toast.success("Refresh ran. No tokens were inside the 7-day window.");
      } else if (run.failed > 0) {
        toast.warning(
          `Refreshed ${run.refreshed} of ${run.due}. ${run.failed} failed — check the server logs.`,
        );
      } else {
        toast.success(`Refreshed ${run.refreshed} of ${run.due} token(s).`);
      }
      void queryClient.invalidateQueries({ queryKey: instagramHealthQueryKey });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "instagram-connections"],
      });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

/**
 * Queue every failing connection for an immediate re-sync.
 *
 * The honest use of this is diagnostic: a connection that recovers was never
 * the creator's fault, and one that fails again now carries a fresh error
 * rather than a days-old one nobody could date.
 */
export function useResyncFailingInstagramMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "instagram-resync-failing"],
    mutationFn: async () => {
      const { data } = await api.post<InstagramResyncRun>(
        ENDPOINTS.SOCIAL.ADMIN_INSTAGRAM_RESYNC_FAILING,
      );
      return data;
    },
    onSuccess: (run) => {
      if (run.queued === 0) {
        toast.success("Nothing to re-sync — no connection is failing.");
      } else {
        toast.success(
          `Queued ${run.queued} connection(s). They are rate limited, so ` +
            "refresh this page in a few minutes to see the results.",
        );
      }
      void queryClient.invalidateQueries({ queryKey: instagramHealthQueryKey });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "instagram-connections"],
      });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export const instagramConnectionForCreatorQueryKey = (
  creatorProfileId: string,
) => ["admin", "instagram-connection", creatorProfileId] as const;

/**
 * One creator's connection, for the review drawer.
 *
 * Separate from the public insights query the drawer already runs: that one
 * is unauthenticated and reports only `connected: true | false`, which made a
 * token killed by a password change look identical to a creator who never
 * connected. An admin deciding whether to reject someone needs the difference.
 */
export function useInstagramConnectionForCreatorQuery(
  creatorProfileId: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: instagramConnectionForCreatorQueryKey(creatorProfileId),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<AdminInstagramConnection>(
        ENDPOINTS.SOCIAL.ADMIN_INSTAGRAM_CONNECTION_FOR_CREATOR(
          creatorProfileId,
        ),
        { signal },
      );
      return data;
    },
    enabled: options?.enabled !== false && Boolean(creatorProfileId),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}
