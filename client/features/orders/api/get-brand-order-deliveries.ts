import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";

export interface OrderDeliveryAsset {
  key: string;
  kind: "video" | "image";
  url: string;
  /** True when `url` is the watermarked preview (brand, before accepting). */
  watermarked?: boolean;
  /** Preview generation status; "pending" means it isn't ready yet. */
  previewStatus?: "pending" | "ready" | "failed";
}

export interface OrderDeliveryItem {
  id: string;
  orderId: string;
  creatorId: string;
  revisionsUsed: number;
  assets: OrderDeliveryAsset[];
  note?: string | null;
  /**
   * Brand revision notes this delivery was submitted against.
   * Null for the initial delivery. A pending revision request is not
   * attached here until the creator submits the next video.
   */
  brandRevisionNote?: string | null;
  createdAt: string;
  /**
   * Watermark-preview state. Only a "ready" delivery promotes its order to
   * DELIVERED, so anything else means the brand is not seeing this video yet.
   * "dead" is terminal and needs an admin retry.
   */
  previewStatus?: "pending" | "processing" | "ready" | "failed" | "dead";
  /** ADMIN ONLY — omitted from brand and creator responses. */
  previewAttempts?: number;
  /** ADMIN ONLY — operator copy of the last failure. */
  previewError?: string | null;
  /** ADMIN ONLY — when previewStatus last changed. */
  previewUpdatedAt?: string | null;
}

export interface BrandOrderDeliveriesResponse {
  items: OrderDeliveryItem[];
}

export function brandOrderDeliveriesQueryKey(orderId: string) {
  return ["orders", "brand", orderId, "deliveries"] as const;
}

export async function getBrandOrderDeliveries(orderId: string) {
  const { data } = await api.get<BrandOrderDeliveriesResponse>(
    ENDPOINTS.ORDERS.BRAND_DELIVERIES(orderId),
  );
  return data;
}

export function brandOrderDeliveriesQueryOptions(orderId: string) {
  return {
    queryKey: brandOrderDeliveriesQueryKey(orderId),
    queryFn: () => getBrandOrderDeliveries(orderId),
  };
}
