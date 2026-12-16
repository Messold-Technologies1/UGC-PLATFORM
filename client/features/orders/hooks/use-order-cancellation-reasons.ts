import { useQuery } from "@tanstack/react-query";
import { fetchOrderCancellationReasons } from "../api/cancel-order";

/**
 * The cancel dialog's options.
 *
 * A fixed list that changes only on deploy, so it is cached for the session
 * rather than refetched every time someone opens the dialog.
 */
export function useOrderCancellationReasonsQuery(enabled: boolean) {
  return useQuery({
    queryKey: ["orders", "cancellation-reasons"],
    queryFn: fetchOrderCancellationReasons,
    enabled,
    staleTime: Infinity,
  });
}
