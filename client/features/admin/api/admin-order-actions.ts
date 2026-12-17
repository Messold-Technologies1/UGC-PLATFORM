import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type {
  AdminBriefActionPayload,
  AdminForceCancelOrderPayload,
  AdminOrderActionPayload,
  AdminOrderRefundResponseDto,
  AdminOrderStageResponseDto,
  AdminRejectOrderPayload,
  AdminResolveDisputePayload,
  AdminSetOrderStagePayload,
  OrderChatMessageDto,
  SendAdminOrderChatMessagePayload,
} from "../types";

export async function retryAdminDeliveryPreview({
  orderId,
  deliveryId,
}: {
  orderId: string;
  deliveryId: string;
}): Promise<void> {
  await api.post(
    ENDPOINTS.ADMIN.ORDERS.RETRY_DELIVERY_PREVIEW(orderId, deliveryId),
  );
}

export async function markAdminOrderCreatorPaid({
  orderId,
}: AdminOrderActionPayload): Promise<void> {
  await api.post(ENDPOINTS.ADMIN.ORDERS.MARK_CREATOR_PAID(orderId));
}

export async function rejectAdminOrder({
  orderId,
  resolutionNotes,
}: AdminRejectOrderPayload): Promise<void> {
  await api.post(ENDPOINTS.ADMIN.ORDERS.REJECT(orderId), {
    resolutionNotes,
  });
}

export async function acceptBriefAdminOrder({
  orderId,
}: AdminOrderActionPayload): Promise<void> {
  await api.post(ENDPOINTS.ADMIN.ORDERS.BRIEF_ACCEPT(orderId));
}

export async function rejectBriefAdminOrder({
  orderId,
  note,
}: AdminBriefActionPayload): Promise<void> {
  await api.post(ENDPOINTS.ADMIN.ORDERS.BRIEF_REJECT(orderId), { note });
}

export async function cancelAdminOrder({
  orderId,
  note,
}: AdminBriefActionPayload): Promise<void> {
  await api.post(ENDPOINTS.ADMIN.ORDERS.CANCEL(orderId), { note });
}

export async function refundAdminOrder({
  orderId,
}: AdminOrderActionPayload): Promise<AdminOrderRefundResponseDto> {
  const { data } = await api.post<AdminOrderRefundResponseDto>(
    ENDPOINTS.ADMIN.ORDERS.REFUND(orderId),
  );
  return data;
}

export async function closeDisputeAdminOrder({
  orderId,
  resolutionNotes,
}: AdminResolveDisputePayload): Promise<void> {
  await api.post(ENDPOINTS.ADMIN.ORDERS.CLOSE_DISPUTE(orderId), {
    resolutionNotes,
  });
}

export async function sendAdminOrderChatMessage({
  orderId,
  text,
  clientMessageId,
}: SendAdminOrderChatMessagePayload): Promise<OrderChatMessageDto> {
  const { data } = await api.post<OrderChatMessageDto>(
    ENDPOINTS.ADMIN.ORDERS.CHAT_MESSAGES(orderId),
    { text, clientMessageId },
  );
  return data;
}

/**
 * Cancel an order at ANY open stage. Distinct from `cancelAdminOrder`, which
 * only reaches orders the creator has not accepted the brief on yet: this one
 * credits the brand's wallet in full and lands the order on
 * CANCELLED_CREDITED, and the server refuses it once the creator was paid.
 */
export async function forceCancelAdminOrder({
  orderId,
  reason,
}: AdminForceCancelOrderPayload): Promise<void> {
  await api.post(ENDPOINTS.ADMIN.ORDERS.FORCE_CANCEL(orderId), { reason });
}

/**
 * Move an order's stage by hand: Brief Accepted / Product Shipped / Product
 * Received, forwards or back. The server rewrites the stamps the stage is
 * defined by — a rollback clears the receipt and the delivery clock with it —
 * and sends the same mail / WhatsApp the real transition sends unless
 * `notify` is false.
 */
export async function setAdminOrderStage({
  orderId,
  ...body
}: AdminSetOrderStagePayload): Promise<AdminOrderStageResponseDto> {
  const { data } = await api.post<AdminOrderStageResponseDto>(
    ENDPOINTS.ADMIN.ORDERS.SET_STAGE(orderId),
    body,
  );
  return data;
}
