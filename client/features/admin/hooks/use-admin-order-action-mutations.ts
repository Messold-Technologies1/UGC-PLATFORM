import { isAxiosError } from "axios";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  setAdminOrderStage,
  acceptBriefAdminOrder,
  cancelAdminOrder,
  closeDisputeAdminOrder,
  forceCancelAdminOrder,
  markAdminOrderCreatorPaid,
  refundAdminOrder,
  rejectAdminOrder,
  rejectBriefAdminOrder,
} from "../api/admin-order-actions";

function getErrorMessage(error: unknown, fallback: string) {
  if (!isAxiosError(error)) return fallback;

  const message = error.response?.data?.message;
  if (Array.isArray(message)) return message.join(", ");
  if (typeof message === "string") return message;
  return fallback;
}

export function useMarkAdminOrderCreatorPaidMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "mark-creator-paid"],
    mutationFn: markAdminOrderCreatorPaid,
    onSuccess: async () => {
      toast.success("Creator marked as paid.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(
        getErrorMessage(error, "Unable to mark the creator as paid right now."),
      );
    },
  });
}

export function useRejectAdminOrderMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "reject"],
    mutationFn: rejectAdminOrder,
    onSuccess: async () => {
      toast.success("Order marked as rejected for refund.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to reject this order."));
    },
  });
}

export function useCloseDisputeAdminOrderMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "close-dispute"],
    mutationFn: closeDisputeAdminOrder,
    onSuccess: async () => {
      toast.success("Dispute closed without a refund.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to close this dispute."));
    },
  });
}

export function useAcceptBriefAdminOrderMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "brief-accept"],
    mutationFn: acceptBriefAdminOrder,
    onSuccess: async () => {
      toast.success("Brief accepted on the creator's behalf.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to accept the brief."));
    },
  });
}

export function useRejectBriefAdminOrderMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "brief-reject"],
    mutationFn: rejectBriefAdminOrder,
    onSuccess: async () => {
      toast.success("Brief rejected on the creator's behalf.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to reject the brief."));
    },
  });
}

export function useCancelAdminOrderMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "cancel"],
    mutationFn: cancelAdminOrder,
    onSuccess: async () => {
      toast.success("Order cancelled on the brand's behalf.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to cancel this order."));
    },
  });
}

export function useRefundAdminOrderMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "refund"],
    mutationFn: refundAdminOrder,
    onSuccess: async () => {
      toast.success("Order marked as refunded and the brand has been notified.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to trigger the refund."));
    },
  });
}

/**
 * Force-cancel at any open stage. Separate from useCancelAdminOrderMutation,
 * which drives the narrower pre-acceptance cancel on the order detail page.
 */
export function useForceCancelAdminOrderMutation(options?: {
  onSuccess?: () => void;
}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "force-cancel"],
    mutationFn: forceCancelAdminOrder,
    onSuccess: async () => {
      toast.success(
        "Order cancelled. The brand has been credited and both sides notified.",
      );
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      options?.onSuccess?.();
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to cancel this order."));
    },
  });
}

/**
 * Move an order's stage by hand.
 *
 * The toast reports what actually happened rather than what was asked for:
 * the server refuses to claim mail went out on a rollback, so a silent change
 * says so, and anything the move cleared (a receipt, a delivery deadline) is
 * named — those are facts the rest of the product was reading as live.
 */
export function useSetAdminOrderStageMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["admin", "orders", "set-stage"],
    mutationFn: setAdminOrderStage,
    onSuccess: async (result) => {
      const cleared = result.cleared?.length
        ? ` Cleared: ${result.cleared.join(", ")}.`
        : "";
      toast.success(`Stage set to ${result.status.replace(/_/g, " ")}`, {
        description: result.notified
          ? `Brand and creator notified.${cleared}`
          : `No notification sent.${cleared}`,
      });
      await queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Unable to change this order's stage."));
    },
  });
}
