import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type {
  GenerateBriefScriptPayload,
  GenerateBriefScriptResponse,
} from "./types";

/**
 * Ask for three script options from the brief as it currently stands.
 *
 * Nothing is saved by this call: the brief does not have to exist yet, and
 * the scripts that come back live in component state until the brand picks
 * one and saves the brief.
 */
export async function generateBriefScript(
  payload: GenerateBriefScriptPayload,
) {
  const { data } = await api.post<GenerateBriefScriptResponse>(
    ENDPOINTS.BRIEFS.GENERATE_SCRIPT,
    payload,
  );
  return data;
}
