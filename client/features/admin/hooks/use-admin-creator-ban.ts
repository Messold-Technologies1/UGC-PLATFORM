import { isAxiosError } from "axios";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  banCreator,
  fetchCreatorBanStatus,
  unbanCreator,
} from "../api/admin-creator-ban";
import type { CreatorBanStatusDto } from "../types";

function getErrorMessage(error: unknown, fallback: string) {
  if (!isAxiosError(error)) return fallback;
  const message = error.response?.data?.message;
  if (Array.isArray(message)) return message.join(", ");
  if (typeof message === "string") return message;
  return fallback;
}

export const creatorBanStatusQueryKey = (creatorId: string) =>
  ["admin", "creators", creatorId, "ban-status"] as const;

/**
 * Only fetched while `enabled` — the ban dialog opens it. Nothing is cached
 * ahead of time because the answer (which orders are still open) goes stale
 * the moment an order moves, and a stale "can ban" would be the one answer
 * worth getting right.
 */
export function useCreatorBanStatusQuery(
  creatorId: string | null | undefined,
  enabled: boolean,
) {
  return useQuery<CreatorBanStatusDto>({
    queryKey: creatorBanStatusQueryKey(creatorId ?? ""),
    queryFn: () => fetchCreatorBanStatus(creatorId as string),
    enabled: Boolean(creatorId) && enabled,
    staleTime: 0,
  });
}

/** Everything a ban changes: creator lists, their counts and the order lists. */
async function invalidateAfterBanChange(
  queryClient: ReturnType<typeof useQueryClient>,
  creatorId: string,
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["admin", "creators"] }),
    queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
    queryClient.invalidateQueries({
      queryKey: creatorBanStatusQueryKey(creatorId),
    }),
  ]);
}

export function useBanCreatorMutation(options?: { onSuccess?: () => void }) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "creators", "ban"],
    mutationFn: banCreator,
    onSuccess: async (status, variables) => {
      const until = status.bannedUntil
        ? new Date(status.bannedUntil).toLocaleDateString()
        : null;
      toast.success(
        until
          ? `Creator banned for ${variables.days} days, until ${until}.`
          : "Creator banned.",
      );
      await invalidateAfterBanChange(queryClient, variables.creatorId);
      options?.onSuccess?.();
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to ban this creator."));
    },
  });
}

export function useUnbanCreatorMutation(options?: { onSuccess?: () => void }) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "creators", "unban"],
    mutationFn: unbanCreator,
    onSuccess: async (_status, creatorId) => {
      toast.success("Ban lifted — the creator is back in their own stage.");
      await invalidateAfterBanChange(queryClient, creatorId);
      options?.onSuccess?.();
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to lift this ban."));
    },
  });
}
