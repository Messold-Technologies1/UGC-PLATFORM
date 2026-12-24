import { ENDPOINTS } from "@/lib/endpoints";
import type { GenerateBriefScriptPayload } from "./types";

/** A frame from the script stream. Mirrors ScriptStreamEvent on the server. */
export type ScriptStreamEvent =
  | { type: "delta"; index: number; delta: string }
  | { type: "done"; scripts: string[] }
  | { type: "error"; message: string; reason?: string };

/**
 * Streams three scripts, calling `onEvent` as each frame arrives.
 *
 * `fetch` rather than `EventSource`, which can only issue GETs — the brief is
 * far too big for a query string. Same cookie auth as the rest of the client
 * (`credentials: "include"`, matching axios's `withCredentials`).
 *
 * The caller should treat the final `done` frame as the truth: deltas are the
 * model's raw text as it writes, while `done` carries the parsed, sanitised
 * scripts that the non-streaming endpoint would have returned.
 *
 * Pass `signal` to stop early; an abort resolves quietly rather than throwing,
 * because the usual cause is the brand navigating away mid-generation.
 */
export async function streamBriefScript(
  payload: GenerateBriefScriptPayload,
  onEvent: (event: ScriptStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(ENDPOINTS.BRIEFS.GENERATE_SCRIPT_STREAM, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") return;
    throw err;
  }

  // A failure before the stream opened is an ordinary JSON error response.
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string | string[];
      reason?: string;
    } | null;
    const message = Array.isArray(body?.message)
      ? body?.message[0]
      : body?.message;
    onEvent({
      type: "error",
      message: message ?? "Could not generate scripts right now",
      reason: body?.reason,
    });
    return;
  }

  if (!response.body) {
    onEvent({ type: "error", message: "The script stream could not be read" });
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE frames are separated by a blank line. Anything after the last one
      // is a partial frame and waits for the next chunk.
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice("data:".length).trim())
          .join("\n");
        if (!data) continue;

        try {
          onEvent(JSON.parse(data) as ScriptStreamEvent);
        } catch {
          // A frame we cannot read is not worth failing the whole generation
          // over; the `done` frame is what actually matters.
        }
      }
    }
  } catch (err) {
    if ((err as Error)?.name === "AbortError") return;
    throw err;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
