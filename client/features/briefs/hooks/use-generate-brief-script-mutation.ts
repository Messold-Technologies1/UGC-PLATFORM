import { isAxiosError } from "axios";
import { useMutation, type UseMutationOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import { generateBriefScript } from "../api/generate-brief-script";
import type {
  GenerateBriefScriptPayload,
  GenerateBriefScriptResponse,
} from "../api/types";

type UseGenerateBriefScriptMutationOptions = UseMutationOptions<
  GenerateBriefScriptResponse,
  Error,
  GenerateBriefScriptPayload,
  unknown
>;

/**
 * Generates three script options from the brief on screen.
 *
 * No cache to invalidate and no success toast: nothing is saved, and the
 * three cards appearing is its own confirmation. Errors do speak up — the
 * server's message carries the useful cases (AI switched off, nothing to
 * write about yet, rate limited).
 */
export function useGenerateBriefScriptMutation(
  options?: UseGenerateBriefScriptMutationOptions,
) {
  return useMutation({
    ...options,
    mutationKey: ["briefs", "generate-script"],
    mutationFn: generateBriefScript,
    onError: (error, variables, onMutateResult, context) => {
      if (isAxiosError(error) && error.response?.data?.message) {
        const message = error.response.data.message;
        toast.error(Array.isArray(message) ? message[0] : String(message));
      } else {
        toast.error("Could not generate scripts right now");
      }

      options?.onError?.(error, variables, onMutateResult, context);
    },
  });
}
