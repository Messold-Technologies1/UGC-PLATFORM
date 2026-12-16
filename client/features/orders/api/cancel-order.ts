import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";

/**
 * The fixed options the brand picks from when cancelling. Kept as a union of
 * the server's enum values so a typo is a build error, while the wording that
 * goes with each one stays on the server — see fetchOrderCancellationReasons.
 */
export type OrderCancellationReasonCode =
  | "PLACED_BY_MISTAKE"
  | "CAMPAIGN_POSTPONED"
  | "CREATOR_SLOW_TO_ACCEPT"
  | "CREATOR_NOT_THE_RIGHT_FIT"
  | "WRONG_ADD_ONS"
  | "OTHER";

export type OrderCancellationReasonOption = {
  code: OrderCancellationReasonCode;
  label: string;
  /** True only for "Other", which is nothing without the brand's own words. */
  requiresNote: boolean;
};

export type CancelOrderPayload = {
  orderId: string;
  reasonCode: OrderCancellationReasonCode;
  note?: string;
};

/**
 * The dropdown's contents come from the server rather than a copy here: the
 * label the brand reads is the sentence stored on the order and emailed to the
 * creator, so two copies of it would eventually disagree.
 */
export async function fetchOrderCancellationReasons(): Promise<
  OrderCancellationReasonOption[]
> {
  const { data } = await api.get<{
    reasons: OrderCancellationReasonOption[];
  }>(ENDPOINTS.ORDERS.CANCELLATION_REASONS);
  return data.reasons;
}

export async function cancelOrder({
  orderId,
  reasonCode,
  note,
}: CancelOrderPayload): Promise<void> {
  await api.post(ENDPOINTS.ORDERS.CANCEL(orderId), { reasonCode, note });
}
