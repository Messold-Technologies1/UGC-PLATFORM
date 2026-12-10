import Link from "next/link";
import { ArrowRight, Send, Sparkles, TrendingUp } from "lucide-react";

/**
 * What a creator with no orders sees in place of the order list.
 *
 * Shown instead of the list rather than above it: a creator with nothing to
 * work through has an empty screen anyway, and the offer is the only useful
 * thing to put on it. Creators who already have orders never see this — the
 * copy asks whether they are getting any, which reads as an insult to someone
 * with seven delivered.
 *
 * Copy is fixed and supplied by the team — the offer is a standing one, not
 * per-creator, so none of it is derived from the order list.
 */

/** Prefilled so the team can see which surface the creator came from. */
const WHATSAPP_MESSAGE =
  "Hi GoCollab team, I'm not getting orders yet and would like help with a video script and ads.";

function whatsappHref(number: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`;
}

/** Inline marker for the phrases the source artwork highlights. */
function Mark({ children }: { children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap rounded bg-lime/70 px-1.5 py-0.5 font-semibold text-gc-ink">
      {children}
    </span>
  );
}

export function CreatorGrowthEmptyState({
  whatsappNumber,
  className,
}: {
  /**
   * Digits only, already normalized by `env.gocollabTeamWhatsappNumber`. Comes
   * down as a prop rather than being read here because this is a client
   * component: reading it on the server is what makes the number changeable
   * without a rebuild.
   *
   * Empty renders nothing at all, which is deliberate — this whole panel is an
   * invitation to message the team, and one with no number behind it is worse
   * than the plain empty state the caller falls back to.
   */
  whatsappNumber: string;
  className?: string;
}) {
  if (!whatsappNumber) return null;

  return (
    <section
      aria-labelledby="creator-growth-heading"
      className={`mx-auto w-full max-w-[620px] overflow-hidden rounded-gc-lg border border-border bg-card px-6 py-10 text-center sm:px-10 sm:py-12 ${className ?? ""}`}
    >
      <span
        className="mx-auto flex size-14 items-center justify-center rounded-full bg-lime/40"
        aria-hidden
      >
        <Sparkles className="size-7 text-gc-ink" />
      </span>

      <h2
        id="creator-growth-heading"
        className="mt-5 text-[clamp(1.3rem,3vw,1.7rem)] font-extrabold leading-[1.15] tracking-[-0.02em] text-gc-ink"
      >
        <span className="block">Not getting any orders yet?</span>
        <span className="block text-gc-brand">Let&rsquo;s change that!</span>
      </h2>

      <p className="mx-auto mt-3 max-w-[42ch] text-sm leading-[1.65] text-gc-ink-soft text-pretty">
        Connect with the GoCollab team. We&rsquo;ll help you with a{" "}
        <Mark>video script</Mark> and <Mark>run ads</Mark> to get more
        visibility and orders.
      </p>

      <Link
        href={whatsappHref(whatsappNumber)}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-7 inline-flex items-center gap-2 rounded-full bg-gc-brand px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-gc-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gc-brand"
      >
        <Send className="size-4 shrink-0" aria-hidden />
        Connect with the GoCollab Team
        <ArrowRight className="size-4 shrink-0" aria-hidden />
      </Link>

      <div className="mt-8 grid gap-3 text-left sm:grid-cols-2">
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
    </section>
  );
}
