"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackPixelPageView } from "@/lib/meta-pixel";

/**
 * Reports a Meta `PageView` on every client-side navigation.
 *
 * The base loader in `app/layout.tsx` fires `PageView` once, from an inline
 * script, when the document loads. Next.js then routes without a document
 * load: `<Link>`, `router.push` and the back button all swap the tree in place,
 * the loader never runs again, and Meta sees a visitor who read one page and
 * stopped. Every page after the entry page went uncounted.
 *
 * Renders nothing. No-op when no pixel is configured, so clearing the env vars
 * stays a complete kill switch.
 */
export function MetaPixelPageViews(): null {
  const pathname = usePathname();
  // The loader already reported the page we arrived on. Without this guard
  // that first page is counted twice — once by the inline script, once by this
  // effect on mount.
  const skippedInitial = useRef(false);

  useEffect(() => {
    if (!skippedInitial.current) {
      skippedInitial.current = true;
      return;
    }
    trackPixelPageView();
  }, [pathname]);

  return null;
}
