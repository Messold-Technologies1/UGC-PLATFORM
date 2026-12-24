"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { streamBriefScript } from "../api/stream-brief-script";
import type { GenerateBriefScriptPayload } from "../api/types";

type StreamState = {
  /** What to show now: filling in while streaming, final after `done`. */
  scripts: string[];
  isStreaming: boolean;
  /** True once the final frame landed, so the cards are safe to pick from. */
  isComplete: boolean;
};

const IDLE: StreamState = { scripts: [], isStreaming: false, isComplete: false };

/**
 * Runs a streamed generation and exposes the scripts as they are written.
 *
 * Not a react-query mutation: there is no single result to cache, the value
 * changes many times during one call, and nothing here is ever refetched.
 *
 * A second Generate aborts the first. Without that, two streams would
 * interleave their deltas into the same three cards and produce text neither
 * of them wrote.
 */
export function useStreamBriefScript() {
  const [state, setState] = useState<StreamState>(IDLE);
  const abortRef = useRef<AbortController | null>(null);

  // A stream outlives the step if the brand switches away mid-generation.
  useEffect(() => () => abortRef.current?.abort(), []);

  const generate = useCallback(async (payload: GenerateBriefScriptPayload) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setState({ scripts: [], isStreaming: true, isComplete: false });

    let failed = false;
    try {
      await streamBriefScript(
        payload,
        (event) => {
          if (event.type === "delta") {
            setState((prev) => {
              const scripts = [...prev.scripts];
              scripts[event.index] = (scripts[event.index] ?? "") + event.delta;
              return { ...prev, scripts };
            });
            return;
          }
          if (event.type === "done") {
            // The parsed, sanitised scripts replace the raw streamed text, so
            // what the brand picks is exactly what the server stands behind.
            setState({
              scripts: event.scripts,
              isStreaming: false,
              isComplete: true,
            });
            return;
          }
          failed = true;
          toast.error(event.message);
          setState(IDLE);
        },
        controller.signal,
      );
    } catch {
      failed = true;
      toast.error("Could not generate scripts right now");
      setState(IDLE);
    }

    // The stream can end without a `done` frame if the connection drops
    // mid-generation. Half-written cards are not worth offering.
    if (!failed && !controller.signal.aborted) {
      setState((prev) =>
        prev.isComplete ? prev : { ...prev, isStreaming: false },
      );
    }
  }, []);

  return { ...state, generate };
}
