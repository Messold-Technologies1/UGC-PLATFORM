"use client";

import type { InstagramConnectionReason } from "./types";

const SEVERITY_CLASS: Record<InstagramConnectionReason["severity"], string> = {
  ok: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20",
  warning: "bg-amber-500/10 text-amber-700 ring-amber-500/20",
  critical: "bg-rose-500/10 text-rose-700 ring-rose-500/20",
};

export function InstagramStatusBadge({
  reason,
}: {
  reason: InstagramConnectionReason;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${SEVERITY_CLASS[reason.severity]}`}
    >
      {reason.title}
    </span>
  );
}
