import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, ChevronRight, X } from "lucide-react";
import { BlogFaq } from "@/components/blog/blog-faq";
import { formatBlogDate, getBlogPost } from "@/components/blog/blog-posts";
import { PillButton } from "@/components/landing/marketing/pill-button";
import { Sticker } from "@/components/landing/marketing/sticker";
import { JsonLd } from "@/components/seo/json-ld";
import { SITE_URL } from "@/config/site";
import {
  blogPostingSchema,
  breadcrumbSchema,
  faqPageSchema,
} from "@/lib/seo/structured-data";
import { POST_FAQS } from "./faqs";

const SLUG = "how-to-find-ugc-creators-india";

/**
 * Long-form guide on finding creators: where to look, how to filter, what to
 * pay and how to brief.
 *
 * Same hand-written shape as the other guides — a marketing page with bespoke
 * sections rather than a CMS record — and shared metadata lives in
 * `components/blog/blog-posts` so the index card, the sitemap and this page
 * agree.
 */
const post = getBlogPost(SLUG);

export const metadata: Metadata = {
  title: post?.title,
  description: post?.description,
  alternates: { canonical: `${SITE_URL}/blog/${SLUG}` },
  openGraph: {
    type: "article",
    url: `${SITE_URL}/blog/${SLUG}`,
    publishedTime: post?.publishedAt,
    modifiedTime: post?.updatedAt,
  },
};

/** Narrow reading column shared by every prose block below the hero. */
const column = "mx-auto w-full max-w-[760px] px-6";

const h2 =
  "font-heading mt-16 mb-5 text-[clamp(1.6rem,3vw,2.15rem)] leading-[1.14] font-bold tracking-[-0.025em] text-balance";

const h3 = "font-heading mt-10 mb-3 text-[1.15rem] font-bold";

const p = "mb-5 text-[17px] leading-[1.75] text-foreground/80 text-pretty";

/** UGC creator vs influencer, as the comparison table renders it. */
const COMPARISON = [
  {
    aspect: "Main value",
    ugc: "The content they make",
    influencer: "The audience they reach",
  },
  {
    aspect: "Where it is posted",
    ugc: "Mostly your brand's pages and ads",
    influencer: "Their own page",
  },
  { aspect: "Do followers matter?", ugc: "Not much", influencer: "Very much" },
  {
    aspect: "Good for",
    ugc: "Ads, product pages, social proof",
    influencer: "Awareness, launches, trust through reach",
  },
  {
    aspect: "Usual pricing",
    ugc: "Per video or photo set",
    influencer: "Per post, reel or campaign",
  },
];

const FILTERS = [
  {
    title: "Category.",
    body: "Pick creators who already make content in your niche. Beauty and skincare creators understand ingredient talk and texture shots. Fashion creators know how to show fit and fabric. Fitness, parenting and edtech creators each bring their own tone and audience.",
  },
  {
    title: "Location.",
    body: "Does your product need a local touch? A Delhi NCR brand may want creators nearby for easy sample shipping, while a regional brand may prefer creators from Hyderabad, Jaipur or Kolkata who speak to a local audience in their own language. For most video content, language and style matter more than the city.",
  },
  {
    title: "Budget.",
    body: "Set a range before you search, and check what is included: one video, raw footage, edits or extra hooks.",
  },
  {
    title: "Followers.",
    body: "If you only need content for your own ads, follower count matters little. If you also want the creator to post, micro influencers in India — usually those with 10,000 to 100,000 followers — are popular because their audiences tend to be engaged and they cost less than big names.",
  },
  {
    title: "Delivery time.",
    body: "If you launch in two weeks, filter for creators who deliver in five days or less.",
  },
];

const COMPARE_CHECKLIST = [
  {
    title: "Portfolio:",
    body: "Do the videos look natural, well lit and clear? Is the audio clean?",
  },
  {
    title: "Fit:",
    body: "Have they made content for similar products, and do they look comfortable talking about yours?",
  },
  {
    title: "Pricing:",
    body: "What is included in the fee? Are edits, raw clips and revisions covered?",
  },
  {
    title: "Turnaround:",
    body: "How many days do they need, and do they stick to it?",
  },
  { title: "Communication:", body: "Do they reply clearly and on time?" },
];

const PRICE_FACTORS = [
  {
    title: "Type of content:",
    body: "one simple product video costs less than a multi-scene ad with several hooks.",
  },
  {
    title: "Creator experience:",
    body: "a creator with a strong portfolio usually charges more than a beginner.",
  },
  {
    title: "Usage:",
    body: "if you plan to run the video as a paid ad, many creators charge extra for it.",
  },
  {
    title: "Extras:",
    body: "raw footage, multiple edits, product demos and fast delivery can add to the price.",
  },
  {
    title: "Niche:",
    body: "content that needs skill, such as skincare tutorials or fitness demos, may cost more.",
  },
];

const BRIEF_TEMPLATE = [
  {
    title: "About the brand:",
    body: "two lines on who you are and who buys from you.",
  },
  {
    title: "Product:",
    body: "what it is, its main benefit and what makes it different.",
  },
  {
    title: "Goal:",
    body: "is the video for ads, product pages or social posts?",
  },
  { title: "Key message:", body: "the one thing viewers should remember." },
  {
    title: "Must include:",
    body: "showing the product in use, an offer or a specific claim.",
  },
  {
    title: "Must avoid:",
    body: "claims you cannot back up, competitor names or words you don't want used.",
  },
  {
    title: "Format:",
    body: "length, vertical or horizontal, subtitles and number of hooks.",
  },
  {
    title: "Deadline and revisions:",
    body: "when you need it and how many rounds of changes are included.",
  },
  {
    title: "Reference videos:",
    body: "two or three examples of the style you like.",
  },
];

const MISTAKES = [
  "Hiring on follower count when what they really need is content",
  "Sending a vague brief and then being unhappy with the result",
  "Not agreeing on revisions and usage rights upfront",
  "Choosing the cheapest creator without checking the portfolio",
  "Running everything on chat apps, so nobody can see what stage each collaboration is in",
  "Testing only one creator, instead of two or three",
];

const PROMPTS = [
  {
    label: "1. Plan the budget",
    text: "I run a D2C skincare brand in Delhi with a ₹20,000 budget for UGC videos. Suggest how many creators I should hire, what types of videos to order and how to split the budget.",
  },
  {
    label: "2. Draft the brief",
    text: "Write a one-page creator brief for a vitamin C serum. The video is for Instagram ads, 30 seconds long, vertical, and should feel natural rather than scripted.",
  },
  {
    label: "3. Compare fairly",
    text: "Give me a checklist to compare five UGC creators fairly, covering portfolio, price, delivery time and usage rights.",
  },
];

function CheckList({
  items,
}: {
  items: readonly { title: string; body: string }[];
}) {
  return (
    <ul className="my-8 grid gap-3">
      {items.map((item) => (
        <li
          key={item.title}
          className="border-foreground bg-card flex items-start gap-3.5 rounded-[18px] border-2 p-[18px_20px]"
        >
          <span className="border-foreground bg-lime mt-0.5 flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border-2">
            <Check
              className="text-lime-foreground h-3 w-3 stroke-[3.5]"
              aria-hidden
            />
          </span>
          <p className="text-foreground/80 text-[16px] leading-[1.68] text-pretty">
            <strong className="text-foreground font-bold">{item.title}</strong>{" "}
            {item.body}
          </p>
        </li>
      ))}
    </ul>
  );
}

function NumberedList({
  items,
}: {
  items: readonly { title: string; body: string }[];
}) {
  return (
    <ol className="my-8 grid gap-3">
      {items.map((item, i) => (
        <li
          key={item.title}
          className="border-foreground bg-card flex items-start gap-3.5 rounded-[18px] border-2 p-[18px_20px]"
        >
          <span className="border-foreground bg-foreground text-background font-heading mt-0.5 flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border-2 text-[12px] font-bold">
            {i + 1}
          </span>
          <p className="text-foreground/80 text-[16px] leading-[1.68] text-pretty">
            <strong className="text-foreground font-bold">{item.title}</strong>{" "}
            {item.body}
          </p>
        </li>
      ))}
    </ol>
  );
}

export default function HowToFindUgcCreatorsIndiaPage() {
  if (!post) notFound();

  return (
    <article className="bg-background relative overflow-x-hidden">
      <JsonLd id="ld-blog-post" schema={blogPostingSchema(post)} />
      <JsonLd id="ld-blog-faq" schema={faqPageSchema(POST_FAQS)} />
      <JsonLd
        id="ld-blog-breadcrumb"
        schema={breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Blog", path: "/blog" },
          { name: post.title, path: `/blog/${SLUG}` },
        ])}
      />

      {/* Hero */}
      <header className="bg-grain bg-blush-50 relative overflow-hidden pt-12 pb-[clamp(56px,7vw,88px)]">
        <div className="bg-pink/20 animate-float absolute top-[-120px] right-[-90px] h-[340px] w-[340px] rounded-full blur-[70px]" />
        <div className="bg-sky/20 animate-float-delayed absolute bottom-[-90px] left-[-70px] h-[280px] w-[280px] rounded-full blur-[70px]" />

        <div className="relative mx-auto w-full max-w-[920px] px-6">
          <nav
            aria-label="Breadcrumb"
            className="text-muted-foreground mb-7 flex flex-wrap items-center gap-1.5 text-[13px] font-semibold"
          >
            <Link href="/" className="hover:text-deep-pink transition-colors">
              Home
            </Link>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <Link
              href="/blog"
              className="hover:text-deep-pink transition-colors"
            >
              Blog
            </Link>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="text-foreground/70">Finding UGC creators</span>
          </nav>

          <Sticker tone="lime" className="mb-6">
            ✦ {post.category}
          </Sticker>

          <h1 className="font-heading mb-6 text-[clamp(2.1rem,5vw,3.4rem)] leading-[1.06] font-bold tracking-[-0.03em] text-balance">
            How to Find UGC Creators for Your Brand in India{" "}
            {/*
              `z-0` is load-bearing: it makes this span a stacking context, so
              the `-z-10` highlight below paints behind the words but still in
              front of the section background. Without it the highlight sits
              behind the hero's own background and disappears.
            */}
            <span className="relative z-0 inline-block whitespace-nowrap">
              (2027 Guide)
              <span className="bg-lime/85 absolute inset-x-0 bottom-[0.14em] -z-10 h-[0.26em] -rotate-1 rounded-sm" />
            </span>
          </h1>

          <p className="text-foreground/70 mb-7 max-w-[640px] text-[clamp(1.05rem,1.8vw,1.3rem)] leading-[1.45] font-semibold text-pretty">
            Where to look, what to pay and how to hire.
          </p>

          <div className="text-muted-foreground mb-9 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13.5px] font-semibold">
            <time dateTime={post.publishedAt}>
              {formatBlogDate(post.publishedAt)}
            </time>
            <span aria-hidden className="text-foreground/25">
              •
            </span>
            <span>{post.readingMinutes} min read</span>
            <span aria-hidden className="text-foreground/25">
              •
            </span>
            <span>By the GoCollab team</span>
          </div>

          <div className="border-foreground shadow-hard relative aspect-[16/9] overflow-hidden rounded-[1.5rem] border-2">
            <Image
              src={post.image}
              alt={post.imageAlt}
              fill
              sizes="(max-width: 920px) 100vw, 920px"
              className="object-cover"
              priority
            />
          </div>
        </div>
      </header>

      {/* Intro */}
      <div className={`${column} pt-[clamp(48px,6vw,72px)]`}>
        <p className="mb-5 text-[18.5px] leading-[1.7] font-medium text-pretty">
          If you have ever tried to find creators for your brand, you already
          know how it goes. You open Instagram, scroll through profiles for an
          hour and send ten DMs. Three replies come back, and each one asks for
          the brief again. Then the chat moves to WhatsApp, prices get
          negotiated in voice notes, and two weeks later nobody remembers who
          agreed to what.
        </p>

        <p className={p}>
          It does not have to work like this. More brands in India now hire UGC
          creators directly, compare them side by side and manage the whole job
          in one place. This guide covers where to look, how to search, what to
          pay and how to brief, so your first collaboration — or your next one —
          goes smoothly.
        </p>

        <h2 className={h2}>
          What is a UGC creator, and how is it different from an influencer?
        </h2>
        <p className={p}>
          UGC stands for user-generated content. A UGC creator makes videos,
          photos or reviews that feel like they came from a real customer, and
          the brand uses that content on its own website, social pages and ads.
          You hire the creator for the content, not for their audience.
        </p>
        <p className={p}>
          An influencer, on the other hand, posts about your product on their
          own page, and you pay for their reach. Many creators do both, but the
          goal is different.
        </p>

        <div className="border-foreground shadow-hard my-9 overflow-hidden rounded-[20px] border-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[15px]">
              <caption className="sr-only">
                UGC creator compared with an influencer
              </caption>
              <thead>
                <tr className="bg-foreground text-background">
                  <th
                    scope="col"
                    className="font-heading px-5 py-3.5 font-bold"
                  >
                    <span className="sr-only">What is being compared</span>
                  </th>
                  <th
                    scope="col"
                    className="font-heading px-5 py-3.5 font-bold"
                  >
                    UGC creator
                  </th>
                  <th
                    scope="col"
                    className="font-heading px-5 py-3.5 font-bold"
                  >
                    Influencer
                  </th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((row) => (
                  <tr
                    key={row.aspect}
                    className="border-foreground/15 bg-card border-t"
                  >
                    <th
                      scope="row"
                      className="font-heading px-5 py-3.5 font-bold"
                    >
                      {row.aspect}
                    </th>
                    <td className="text-foreground/75 px-5 py-3.5">
                      {row.ugc}
                    </td>
                    <td className="text-foreground/75 px-5 py-3.5">
                      {row.influencer}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className={p}>
          The practical takeaway: if you need fresh content for ads and product
          pages, a UGC creator is usually the better value. If you need to reach
          a specific audience, you need an influencer. Many D2C brands use both.
        </p>

        <h2 className={h2}>Where can brands find content creators?</h2>
        <p className={p}>
          There are three common places to look, and each has real pros and
          cons.
        </p>

        <h3 className={h3}>Instagram and social search</h3>
        <p className={p}>
          It is free, and you can see a creator&rsquo;s style straight away. But
          it is slow. You open profiles one by one, guess at pricing and chase
          replies, and it gets messy once you work with more than a couple of
          creators.
        </p>

        <h3 className={h3}>Agencies</h3>
        <p className={p}>
          An agency handles the search, briefing and follow-up, which saves
          time. The cost is higher, because you pay for their service on top of
          the creator&rsquo;s fee, and you often do not speak to the creator
          directly.
        </p>

        <h3 className={h3}>A creator marketplace</h3>
        <p className={p}>
          A UGC marketplace lets you search creators by category, city, price
          and delivery time, see rates upfront and place an order with a brief.
          It sits between doing everything yourself and paying an agency. A good
          one also keeps briefs, revisions and delivery in one place instead of
          scattered across chats. That is the idea behind GoCollab, so we are
          biased, but this is why a creator collaboration platform tends to suit
          small and mid-size brands that run many small campaigns.
        </p>
        <p className={p}>
          Whichever route you pick, the same rules apply: look at real work,
          check prices before you commit and keep everything in writing.
        </p>

        <h2 className={h2}>How to search for creators the smart way</h2>
        <p className={p}>
          On any influencer marketplace in India, filters save you hours. Start
          with the five that matter most.
        </p>
        <CheckList items={FILTERS} />

        <h2 className={h2}>How to compare creators before you hire</h2>
        <p className={p}>
          Do not pick the first profile you like. Shortlist three to five
          creators, then compare them on the same checklist:
        </p>
        <CheckList items={COMPARE_CHECKLIST} />
        <p className={p}>
          Ask for a short idea or approach, not a free sample video. Good
          creators can tell you how they would show your product. If you are
          choosing a creator for a D2C brand, pay special attention to how they
          show the product in real use, since that is what turns a view into a
          purchase.
        </p>

        <h2 className={h2}>How much does a UGC video cost in India?</h2>
        <p className={p}>
          There is no single rate. The cost of a UGC video depends on what you
          need, and that is the honest answer to how much to pay creators for a
          brand collab. These are the things that move UGC creator rates in
          India:
        </p>
        <CheckList items={PRICE_FACTORS} />
        <p className={p}>
          For a sense of the range, creator profiles on GoCollab list prices
          from about ₹1,000 to ₹40,000 per video at the time of writing, and
          creators set their own pricing and delivery time.{" "}
          <Link
            href="/brand/creators"
            className="text-deep-pink font-semibold underline decoration-2 underline-offset-2"
          >
            Browsing costs nothing.
          </Link>
        </p>

        <div className="border-foreground bg-lime shadow-hard my-9 rounded-[20px] border-2 p-[26px_28px]">
          <div className="font-heading text-lime-foreground mb-2.5 text-[11px] font-bold tracking-[0.13em] uppercase">
            A simple way to budget
          </div>
          <p className="text-lime-foreground text-[16.5px] leading-[1.7] font-semibold text-pretty">
            A D2C skincare brand with ₹15,000 could order three videos from
            three different creators, each at around ₹4,000 to ₹5,000. It tests
            all three as ads for a week, sees which style gets the best response
            and puts the next budget into creators with that style. You learn
            what works before you spend big, and you don&rsquo;t depend on a
            single creator.
          </p>
        </div>

        <h2 className={h2}>How to brief a creator</h2>
        <p className={p}>
          A clear brief saves you revisions. It does not have to be long, and
          one page is enough. A good UGC brief template includes:
        </p>
        <NumberedList items={BRIEF_TEMPLATE} />
        <p className={p}>
          When you brief a creator, give them room. Brands that script every
          word often end up with stiff videos. Share the message and let the
          creator say it in their own way.
        </p>

        <h2 className={h2}>Usage rights, contracts and payments</h2>
        <p className={p}>
          Before work starts, agree in writing on where the content can be used
          — your website, social pages, paid ads — for how long and whether you
          can edit it. If you plan to use the video in ads, say so upfront,
          because it affects the price.
        </p>
        <p className={p}>
          Do you need a contract for a creator collab? For small jobs, a clear
          written order with the deliverables, price, timeline and usage rights
          does the job. For larger or long-term work, a proper creator contract
          in India is worth having, and a lawyer can help you draft it. This is
          general guidance, not legal advice.
        </p>
        <p className={p}>
          On GoCollab, the order, brief, delivery and revisions all happen in
          one place, so you can track collaborations from start to finish. You
          can also read our{" "}
          <Link
            href="/legal/usage-rights-policy"
            className="text-deep-pink font-semibold underline decoration-2 underline-offset-2"
          >
            usage rights policy
          </Link>{" "}
          to see how content usage is handled.
        </p>

        <h2 className={h2}>Common mistakes brands make</h2>
        <ul className="my-8 grid gap-3">
          {MISTAKES.map((item) => (
            <li
              key={item}
              className="border-foreground bg-blush-50 flex items-start gap-3.5 rounded-[18px] border-2 p-[18px_20px]"
            >
              <span className="border-foreground bg-deep-pink mt-0.5 flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border-2 text-white">
                <X className="h-3 w-3 stroke-[3.5]" aria-hidden />
              </span>
              <p className="text-foreground/80 text-[16px] leading-[1.68] text-pretty">
                {item}
              </p>
            </li>
          ))}
        </ul>

        <h2 className={h2}>Planning with an AI assistant?</h2>
        <p className={p}>
          If you use an AI assistant to plan your creator search, give it real
          details. Try these:
        </p>

        <div className="my-8 grid gap-4">
          {PROMPTS.map((prompt) => (
            <div
              key={prompt.label}
              className="border-foreground bg-foreground text-background overflow-hidden rounded-[18px] border-2"
            >
              <div className="font-heading border-background/20 border-b px-5 py-3 text-[11px] font-bold tracking-[0.13em] uppercase">
                {prompt.label}
              </div>
              <p className="text-background/85 px-5 py-4 text-[15px] leading-[1.7] text-pretty">
                {prompt.text}
              </p>
            </div>
          ))}
        </div>

        <p className={p}>
          Use AI to plan, and real creators to make the content.
        </p>

        <h2 className={h2}>Frequently asked questions</h2>
        <div className="my-8">
          <BlogFaq faqs={POST_FAQS} />
        </div>

        <h2 className={h2}>Ready to find your creators?</h2>
        <p className={p}>
          Finding the right creator should not take weeks of DMs and follow-ups.
          Decide what you need, search with the right filters, compare a few
          options, brief clearly and agree on usage rights before you start.
        </p>
      </div>

      {/* Closing CTA */}
      <section className="px-6 pt-[clamp(56px,7vw,88px)] pb-[clamp(72px,9vw,120px)]">
        <div className="bg-foreground text-background shadow-hard mx-auto max-w-[920px] rounded-[32px] p-[clamp(32px,5vw,60px)] text-center">
          <h2 className="font-heading text-background mb-4 text-[clamp(1.7rem,3.2vw,2.5rem)] leading-[1.08] font-bold tracking-[-0.03em] text-balance">
            Start with a shortlist, not a DM
          </h2>
          <p className="text-background/70 mx-auto mb-8 max-w-[520px] text-[16.5px] leading-[1.65] text-pretty">
            Explore creators on GoCollab for free. If you are a creator who
            wants brands to find you, create your profile and set your own
            pricing.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <PillButton
              href="/brand/creators"
              className="bg-background hover:bg-background/90 text-foreground border-0 px-[30px] py-4 text-[15px] font-bold"
            >
              Explore Creators
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
            </PillButton>
            <PillButton
              href="/register"
              variant="lime"
              className="px-[30px] py-4 text-[15px] font-bold"
            >
              Create Your Profile
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
            </PillButton>
          </div>
        </div>
      </section>
    </article>
  );
}
