import Link from "next/link";
import { ArrowRight, Send, TrendingUp } from "lucide-react";

/**
 * Growth offer shown above the creator's orders.
 *
 * Copy is fixed and supplied by the team — the offer is a standing one, not
 * per-creator, so none of it is derived from the order list.
 *
 * Sits where the content-policy note used to, above the sticky tab strip, so
 * it scrolls away once the creator starts working through their orders rather
 * than holding the top of the viewport.
 */

/**
 * The team's WhatsApp number in international format, digits only, no `+`,
 * no spaces — e.g. a Delhi mobile reads `9198XXXXXXXX`.
 *
 * Empty is the kill switch: the banner renders nothing at all, which is
 * deliberate. A "Connect with the GoCollab Team" button that opens WhatsApp
 * with no recipient is worse than no banner, and this way the feature cannot
 * ship half-wired.
 */
export const GOCOLLAB_TEAM_WHATSAPP_NUMBER = "";

/** Prefilled so the team can see which surface the creator came from. */
const WHATSAPP_MESSAGE =
  "Hi GoCollab team, I'm not getting orders yet and would like help with a video script and ads.";

function whatsappHref(number: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`;
}

/** Inline marker for the phrases the source artwork highlights. */
function Mark({
  children,
  tone = "lime",
}: {
  children: React.ReactNode;
  tone?: "lime" | "brand";
}) {
  return (
    <span
      className={
        tone === "lime"
          ? "rounded bg-lime/70 px-1.5 py-0.5 font-semibold text-gc-ink"
          : "font-semibold text-gc-brand"
      }
    >
      {children}
    </span>
  );
}

export function CreatorGrowthBanner({ className }: { className?: string }) {
  if (!GOCOLLAB_TEAM_WHATSAPP_NUMBER) return null;

  return (
    <section
      aria-labelledby="creator-growth-banner-heading"
      className={`overflow-hidden rounded-gc-lg border border-border bg-card ${className ?? ""}`}
    >
      <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.35fr_0.65fr] lg:gap-8">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-gc-brand-soft px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.1em] text-gc-brand">
            GoCollab · Creators
          </span>

          <h2
            id="creator-growth-banner-heading"
            className="mt-3 text-[clamp(1.25rem,2.2vw,1.6rem)] font-extrabold leading-[1.15] tracking-[-0.02em] text-gc-ink text-pretty"
          >
            Not getting any orders yet?{" "}
            <span className="whitespace-nowrap text-gc-brand">
              Let&rsquo;s change that!
            </span>
          </h2>

          <p className="mt-2.5 max-w-[46ch] text-[13.5px] leading-[1.6] text-gc-ink-soft text-pretty">
            Connect with the GoCollab team. We&rsquo;ll help you with a{" "}
            <Mark>video script</Mark> and <Mark>run ads</Mark> to get more
            visibility and orders.
          </p>

          <Link
            href={whatsappHref(GOCOLLAB_TEAM_WHATSAPP_NUMBER)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-gc-brand px-5 py-2.5 text-[13.5px] font-bold text-white transition-colors hover:bg-gc-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gc-brand"
          >
            <Send className="size-4 shrink-0" aria-hidden />
            Connect with the GoCollab Team
            <ArrowRight className="size-4 shrink-0" aria-hidden />
          </Link>
        </div>

        <div className="grid content-start gap-3">
          <p className="rounded-gc-md bg-lime/25 px-4 py-3 text-[13px] font-semibold leading-[1.5] text-gc-ink">
            This opportunity is completely{" "}
            <span className="underline decoration-gc-brand decoration-2 underline-offset-2">
              unpaid
            </span>
            .
          </p>

          <div className="flex items-start gap-3 rounded-gc-md bg-gc-brand-soft/60 px-4 py-3">
            <TrendingUp
              className="mt-0.5 size-4 shrink-0 text-gc-brand"
              aria-hidden
            />
            <p className="text-[13px] leading-[1.5] text-gc-ink-soft">
              Many creators are already getting{" "}
              <strong className="font-bold text-gc-ink">back-to-back</strong>{" "}
              orders!
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
