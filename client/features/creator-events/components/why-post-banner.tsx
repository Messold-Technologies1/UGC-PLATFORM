import { Megaphone, MapPin, Zap } from "lucide-react";

/**
 * Why a creator should bother posting at all.
 *
 * The page opened straight onto an empty composer. The rail says what makes a
 * good post and the composer header says a post goes live immediately, but
 * nothing said what a creator gets out of it — so the screen read as another
 * form to fill in. This banner answers that before the composer asks for
 * anything.
 *
 * Not dismissible on purpose: it is three lines, it sits above the fold only
 * once per visit, and hiding it would need somewhere to remember that.
 */
const BENEFITS = [
  {
    icon: Megaphone,
    title: "Every brand sees it",
    body: "Your post lands in the feed brands read when they are deciding who to brief.",
  },
  {
    icon: MapPin,
    title: "Work where you already are",
    body: "Say where you will be and what you can shoot there, and the brief comes to you.",
  },
  {
    icon: Zap,
    title: "No waiting to be found",
    body: "You do not need an order or a search ranking first — posting puts you in front of brands today.",
  },
] as const;

export function WhyPostBanner() {
  return (
    <section
      className="overflow-hidden rounded-gc-lg border border-border bg-gradient-to-br from-gc-brand/10 via-gc-brand/5 to-gc-brand/[0.02] p-5 shadow-pop sm:p-6"
      aria-labelledby="why-post-heading"
    >
      <span className="inline-flex items-center gap-1.5 rounded-full bg-gc-brand px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white">
        <Megaphone className="size-3" aria-hidden="true" />
        Why post here
      </span>

      <h2
        id="why-post-heading"
        className="mt-2.5 text-lg font-extrabold tracking-tight text-gc-ink sm:text-xl"
      >
        Brands check this feed before they go looking for creators.
      </h2>
      <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-gc-muted">
        A post is the fastest way to tell every brand on GoCollab what you are
        shooting next — and the quickest route to a brief that was never
        advertised.
      </p>

      <ul className="mt-4 grid gap-3 sm:grid-cols-3 sm:gap-4">
        {BENEFITS.map(({ icon: Icon, title, body }) => (
          <li
            key={title}
            className="flex items-start gap-2.5 rounded-gc-md border border-border/60 bg-card/70 p-3.5"
          >
            <span
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gc-brand-soft text-gc-tint-rose-ink"
              aria-hidden="true"
            >
              <Icon className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-bold text-gc-ink">
                {title}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-gc-muted">
                {body}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
