import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type { OrderDeliveryItem } from "@/features/orders/api/get-brand-order-deliveries";

export interface AdminOrderDeliveriesResponse {
  items: OrderDeliveryItem[];
}

export function adminOrderDeliveriesQueryKey(orderId: string) {
  return ["admin", "orders", orderId, "deliveries"] as const;
}

/**
 * True while the watermark pipeline still owes this order an answer.
 *
 * Only `pending`/`processing` count. `failed` and `dead` are both states where
 * a HUMAN decides what happens next, so there is nothing to wait for — polling
 * them would just spin until the hourly reconcile happened to come round.
 */
export function hasPreviewInFlight(
  items: OrderDeliveryItem[] | undefined,
): boolean {
  return (items ?? []).some(
    (d) => d.previewStatus === "pending" || d.previewStatus === "processing",
  );
}

export async function getAdminOrderDeliveries(orderId: string) {
  const { data } = await api.get<AdminOrderDeliveriesResponse>(
    ENDPOINTS.ADMIN.ORDERS.DELIVERIES(orderId),
  );
  return data;
}

export function useAdminOrderDeliveriesQuery(orderId: string) {
  return useQuery({
    queryKey: adminOrderDeliveriesQueryKey(orderId),
    queryFn: () => getAdminOrderDeliveries(orderId),
    enabled: Boolean(orderId),
    staleTime: 60_000,
    // An encode finishing is the one thing on this page that happens without
    // anybody clicking, and nothing else would show it: the realtime provider
    // refreshes the brand and creator order keys but not the admin ones, so an
    // admin who hit "Retry preview" sat looking at a stale card with no way to
    // tell a finished encode from a running one short of reloading the page.
    //
    // Scoped to exactly that wait — it starts when a preview is in flight and
    // stops the moment every delivery has settled, so an ordinary order never
    // polls at all. React Query pauses this while the tab is hidden.
    refetchInterval: (query) =>
      hasPreviewInFlight(query.state.data?.items) ? 5_000 : false,
  });
}
