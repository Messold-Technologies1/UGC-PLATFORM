"use client";

import { useEffect } from "react";
import { captureUtmFromLocation } from "@/lib/attribution";

/**
 * Captures UTM params from the landing URL into a cookie, once, on mount. Renders
 * nothing. Mounted once at the app root so any entry page's `utm_*` is recorded
 * before the buyer navigates on and (maybe) checks out.
 */
export function AttributionCapture(): null {
  useEffect(() => {
    captureUtmFromLocation();
  }, []);
  return null;
}
