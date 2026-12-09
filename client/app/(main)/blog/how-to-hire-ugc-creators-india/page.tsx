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

const SLUG = "how-to-hire-ugc-creators-india";

/**
 * Long-form guide for brands evaluating UGC creators in India.
 *
 * Copy and layout are hand-written rather than driven by a CMS: the post is a
 * marketing page with bespoke sections (a routes comparison table, prompt
 * blocks, an FAQ that feeds structured data) and nothing else on the site
 * needs that shape yet. Shared metadata lives in `components/blog/blog-posts`
 * so the index card, the sitemap and this page agree.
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

const ROUTES = [
  {
    route: "Instagram DMs",
    speed: "Medium",
    effort: "High",
    risk: "Slow replies, unclear terms",
  },
  {
    route: "Facebook groups",
    speed: "Medium",
    effort: "High",
    risk: "Mixed quality, no written record",
  },
  {
    route: "Marketplace",
    speed: "Fast",
    effort: "Low",
    risk: "You still need to check portfolios",
  },
  { route: "Agency", speed: "Fast", effort: "Low", risk: "Higher cost" },
];

const STEPS = [
  {
    title: "Set one goal.",
    body: "Decide whether the video is for Reels ads, your product page or organic posts. A product-page video and a cold-audience ad are not the same job.",
  },
  {
    title: "Pick a format.",
    body: "Most paid social videos are vertical and run 15 to 30 seconds. Say so in the brief.",
  },
  {
    title: "Shortlist five creators.",
    body: "Look for past work in a similar category, clear audio, steady lighting and a natural way of speaking. Skip anyone whose videos all feel like scripted ads.",
  },
  {
    title: "Send the same brief to three or four.",
    body: "One brief for everyone makes quotes and ideas easy to compare.",
  },
  {
    title: "Ask for a full quote.",
    body: "It should cover the delivery date, number of revisions, raw footage and usage rights.",
  },
  {
    title: "Ship the product early.",
    body: "Late samples are the most common reason deliveries slip.",
  },
  {
    title: "Review against the brief.",
    body: "Check the hook, audio, product visibility and claims. Give feedback in one round, not five.",
  },
  {
    title: "Test as ads.",
    body: "Run two or three videos to the same audience with the same budget. Look at how many people watch past the first three seconds and what each click costs before you judge a creator.",
  },
  {
    title: "Reorder from the winner.",
    body: "Creators who know your product get faster and better with every order.",
  },
];

const PROMPTS = [
  {
    label: "1. Draft the brief",
    text: "I run an online [clothing / footwear / beauty] brand in India selling [product] at ₹[price]. My buyer is [age, city type, what they care about]. Write a one-page UGC creator brief for a 20-second vertical video. Include the single key message, three hook ideas, what the creator must show, what they must avoid saying, and lines for delivery date and usage rights. Use simple English.",
  },
  {
    label: "2. Compare creators",
    text: "Here are notes on five UGC creators: [profile links, video descriptions, quoted prices]. Compare them for a [product] ad aimed at [audience]. Rank them by fit with my category, audio and video quality, and price. List what I should ask each one before I order.",
  },
  {
    label: "3. Test hooks",
    text: "Give me ten opening lines for the first three seconds of a UGC video about [product]. Each should answer a doubt a buyer has, such as fit, comfort or skin reaction. Keep each under 12 words and make it sound like a real customer talking, not an ad.",
  },
];

const MISTAKES = [
  {
    title: "Choosing by follower count.",
    body: "Look at the quality of the videos, not the size of the audience.",
  },
  {
    title: "A vague brief.",
    body: "“Make it viral” gives the creator nothing to work with.",
  },
  {
    title: "Over-scripting.",
    body: "Share your key points, then let the creator use their own words.",
  },
  {
    title: "Skipping the rights conversation.",
    body: "You find out at the worst possible time.",
  },
  {
    title: "Judging everything on one video.",
    body: "Test a few before deciding what works.",
  },
  {
    title: "Ignoring audio.",
    body: "Poor sound loses viewers faster than poor lighting.",
  },
];

export default function HowToHireUgcCreatorsIndiaPage() {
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
            <span className="text-foreground/70">Hiring UGC creators</span>
          </nav>

          <Sticker tone="lime" className="mb-6">
            ✦ {post.category}
          </Sticker>

          <h1 className="font-heading mb-6 text-[clamp(2.1rem,5vw,3.4rem)] leading-[1.06] font-bold tracking-[-0.03em] text-balance">
            How to Hire UGC Creators for Your Brand in India{" "}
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

      {/* Intro + short answer */}
      <div className={`${column} pt-[clamp(48px,6vw,72px)]`}>
        <p className="mb-5 text-[18.5px] leading-[1.7] font-medium text-pretty">
          Your product photos are fine. Your website is clean. But when a real
          person films herself wearing your kurta, walking in your sneakers or
          using your face serum and says, &ldquo;here is what happened after two
          weeks,&rdquo; people stop scrolling. That gap between a polished ad and
          a real voice is why so many Indian brands now hire UGC creators
          instead of booking another studio shoot.
        </p>

        <div className="border-foreground bg-lime shadow-hard my-9 rounded-[20px] border-2 p-[26px_28px]">
          <div className="font-heading text-lime-foreground mb-2.5 text-[11px] font-bold tracking-[0.13em] uppercase">
            The short answer
          </div>
          <p className="text-lime-foreground text-[16.5px] leading-[1.7] font-semibold text-pretty">
            Decide what video you need, shortlist creators whose past work
            matches your product, send the same brief to three or four of them,
            start with a small paid test, and agree in writing where and for how
            long you can use the content. The rest of this guide shows you how to
            do each step without wasting money.
          </p>
        </div>

        <p className={p}>
          It is written for founders and marketing managers running ecommerce
          brands, especially in clothing, footwear and beauty, who want to buy
          UGC content that works as advertising and not just as nice-looking
          clips.
        </p>

        <h2 className={h2}>What a UGC creator actually does</h2>
        <p className={p}>
          UGC stands for user-generated content. When you pay for it, a UGC
          creator is an everyday-looking person who films a video or takes photos
          of your product in the style of a normal social media post. You receive
          the files. You then post them on your brand page, add them to your
          product pages, or run them as paid ads.
        </p>
        <p className={p}>
          This is different from influencer marketing. An influencer posts on
          their own profile, so you are renting their audience. A UGC creator
          hands the content over to you, so their follower count matters much
          less. Someone with 900 followers can make a stronger ad than someone
          with 90,000, because the real skills are a good opening line, clear
          audio, honest delivery and a feel for what makes a buyer trust a
          product. When the main use is paid advertising, people often call these
          professionals UGC ad creators.
        </p>
        <p className={p}>
          Many brands use both: influencers for reach, UGC creators for ads and
          product pages.
        </p>

        <h2 className={h2}>Where to find UGC creators for hire</h2>
        <p className={p}>
          There is no single right place. Each route trades speed, cost and
          effort differently.
        </p>

        <h3 className={h3}>Instagram</h3>
        <p className={p}>
          Search hashtags like #ugccreator, #ugcindia and #ugcvideos, then try
          your own category with the word &ldquo;review,&rdquo; for example
          &ldquo;kurta review&rdquo; or &ldquo;serum review.&rdquo; Open the Reels
          tab on a profile, not just the grid. Good creators usually pin a
          portfolio reel and tag the brands they have worked with. Message three
          or four who fit.
        </p>

        <h3 className={h3}>Facebook</h3>
        <p className={p}>
          Groups for freelance content creators and brand collaborations are
          active in India. Post a short requirement with the product type, video
          length, deadline and budget range. Replies come quickly, but sorting
          through them takes time.
        </p>

        <h3 className={h3}>A creator marketplace</h3>
        <p className={p}>
          Creators list their prices, samples and delivery times in one place, so
          you compare before you commit. On GoCollab, you can search creators by
          category, location, price, followers and delivery time. The listings we
          see run roughly from ₹1,000 to ₹40,000, with delivery in about two to
          five days, and creators set their own rates.{" "}
          <Link
            href="/brand/creators"
            className="text-deep-pink font-semibold underline decoration-2 underline-offset-2"
          >
            Browsing costs nothing.
          </Link>
        </p>

        <h3 className={h3}>An agency</h3>
        <p className={p}>
          More expensive, but it handles sourcing, scripts and revisions. It
          makes sense once you need a steady stream of videos every month.
        </p>

        {/* Routes comparison */}
        <div className="border-foreground shadow-hard my-9 overflow-hidden rounded-[20px] border-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[15px]">
              <caption className="sr-only">
                Comparison of routes for hiring UGC creators
              </caption>
              <thead>
                <tr className="bg-foreground text-background">
                  <th scope="col" className="font-heading px-5 py-3.5 font-bold">
                    Route
                  </th>
                  <th scope="col" className="font-heading px-5 py-3.5 font-bold">
                    Speed
                  </th>
                  <th scope="col" className="font-heading px-5 py-3.5 font-bold">
                    Effort for you
                  </th>
                  <th scope="col" className="font-heading px-5 py-3.5 font-bold">
                    Main risk
                  </th>
                </tr>
              </thead>
              <tbody>
                {ROUTES.map((row) => (
                  <tr
                    key={row.route}
                    className="border-foreground/15 bg-card border-t"
                  >
                    <th
                      scope="row"
                      className="font-heading px-5 py-3.5 font-bold"
                    >
                      {row.route}
                    </th>
                    <td className="text-foreground/75 px-5 py-3.5">
                      {row.speed}
                    </td>
                    <td className="text-foreground/75 px-5 py-3.5">
                      {row.effort}
                    </td>
                    <td className="text-foreground/75 px-5 py-3.5">
                      {row.risk}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <h3 className={h3}>A note on YouTube creators</h3>
        <p className={p}>
          YouTube creators are a different category. They make longer videos, so
          they suit detailed product reviews, tutorials and comparisons that keep
          selling for months through search. For ecommerce brands, they work best
          for high-consideration products. If you want short ad clips, start with
          Instagram and Facebook creators. Expect higher rates.
        </p>

        <h2 className={h2}>What to order for clothing, footwear and beauty</h2>
        <p className={p}>Your category decides what the video must prove.</p>

        <div className="my-8 grid gap-4">
          {[
            {
              tone: "bg-pink text-pink-foreground",
              title: "Clothing",
              body: "Buyers worry about fit and fabric. Ask for a try-on in natural light, a close-up of the fabric, the size worn along with the creator's height, and two or three ways to style the same piece. If you sell across sizes, hire creators with different body types so shoppers can see someone like themselves.",
            },
            {
              tone: "bg-sky text-sky-foreground",
              title: "Footwear",
              body: "Buyers worry about comfort and sizing. Ask the creator to walk in the shoes, show the sole and the inside, and say honestly whether the size runs true. A follow-up clip after a week of wear is more convincing than a first-day reaction. For kids' footwear, a parent filming their child usually looks the most natural.",
            },
            {
              tone: "bg-grape text-grape-foreground",
              title: "Beauty",
              body: "Buyers want to see texture and results on real skin. Ask for swatches in daylight, a clear look at the packaging and one honest first impression. Do not let a creator promise medical results or make claims your product cannot back up. Indian advertising rules expect clear disclosure and fair claims, so tell creators what they can and cannot say.",
            },
          ].map((card) => (
            <div
              key={card.title}
              className="border-foreground bg-card shadow-hard rounded-[20px] border-2 p-[22px_24px]"
            >
              <div
                className={`font-heading border-foreground mb-3 inline-flex rounded-full border-2 px-3 py-1 text-[11px] font-bold tracking-[0.12em] uppercase ${card.tone}`}
              >
                {card.title}
              </div>
              <p className="text-foreground/80 text-[16px] leading-[1.7] text-pretty">
                {card.body}
              </p>
            </div>
          ))}
        </div>

        <p className={p}>
          Whatever your category, each video should answer one buyer question,
          not five.
        </p>

        <h2 className={h2}>How much does it cost to hire a UGC creator?</h2>
        <p className={p}>
          There is no single price list, and anyone who quotes one number for
          every video is guessing. Rates move with a few things:
        </p>
        <ul className="mb-6 grid gap-3">
          {[
            "The length and type of video, such as a 15-second hook versus a 60-second review",
            "How much editing, captioning and voiceover the creator does",
            "Usage rights, since organic posting costs less than paid ad usage",
            "Raw footage and extra versions",
            "The number of revisions",
            "The creator's experience and how fast you need delivery",
          ].map((item) => (
            <li key={item} className="flex items-start gap-3">
              <span className="border-foreground bg-lime mt-1 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2">
                <Check className="h-3 w-3 stroke-[3]" aria-hidden />
              </span>
              <span className="text-foreground/85 text-[16.5px] leading-[1.6]">
                {item}
              </span>
            </li>
          ))}
        </ul>
        <p className={p}>
          On a marketplace the creator sets the price, so you can compare quotes
          side by side. As a simple illustration, say you set aside ₹25,000 for a
          first test. You could order from five creators at around ₹5,000 each
          and see which two or three videos hold attention as ads. That teaches
          you far more than spending the whole amount on one creator you have
          never tested.
        </p>
        <p className={p}>
          Watch for hidden costs such as product shipping, extra fees for ad
          usage and paid revisions. Ask for the full price up front, including
          usage rights.
        </p>

        <h2 className={h2}>How to hire a UGC creator, step by step</h2>
        <ol className="my-8 grid gap-4">
          {STEPS.map((step, i) => (
            <li
              key={step.title}
              className="border-foreground bg-card flex gap-4 rounded-[18px] border-2 p-[18px_20px]"
            >
              <span className="font-heading border-foreground bg-pink text-pink-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-[15px] font-extrabold">
                {i + 1}
              </span>
              <p className="text-foreground/80 text-[16px] leading-[1.68] text-pretty">
                <strong className="text-foreground font-bold">
                  {step.title}
                </strong>{" "}
                {step.body}
              </p>
            </li>
          ))}
        </ol>
        <p className={p}>
          That is the whole process to order UGC videos without surprises.
        </p>

        <h2 className={h2}>Usage rights: settle this before filming</h2>
        <p className={p}>
          This is the part that causes the most arguments later. When you buy UGC
          ads, you are really buying two things: the video and the right to run
          it. Ask three questions:
        </p>
        <ul className="mb-6 grid gap-3">
          {[
            {
              bold: "Where",
              rest: " can you use it? Organic social, your website, paid ads, marketplaces?",
            },
            {
              bold: "For how long?",
              rest: " Three months, six months, a year, or without a time limit?",
            },
            {
              bold: "Can the creator work with competitors",
              rest: " during that time?",
            },
          ].map((item) => (
            <li key={item.bold} className="flex items-start gap-3">
              <span className="border-foreground bg-sky mt-1 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2">
                <Check className="h-3 w-3 stroke-[3]" aria-hidden />
              </span>
              <span className="text-foreground/85 text-[16.5px] leading-[1.6]">
                <strong className="text-foreground font-bold">
                  {item.bold}
                </strong>
                {item.rest}
              </span>
            </li>
          ))}
        </ul>
        <p className={p}>
          If you plan to run the video as an ad from the creator&rsquo;s own
          Instagram handle, which Meta calls a partnership ad, the creator has to
          approve it. Ask about that upfront too.
        </p>
        <p className={p}>
          Put the terms in writing. For small orders, a simple email listing what
          you are buying is enough. And never run a creator&rsquo;s video as a
          paid ad if you only paid for organic use.
        </p>

        <h2 className={h2}>Write a brief creators can actually follow</h2>
        <p className={p}>
          A good brief fits on one page. Include the product and price, who it is
          for, the one thing a viewer should remember, two or three hook ideas,
          what must be shown, what must not be said, the length and format, the
          delivery date and the usage rights.
        </p>
        <p className={p}>
          AI tools can speed up the paperwork. Use them to organise your
          thinking, not to script the creator&rsquo;s voice. The video should
          sound like a person, not a prompt. Three prompts worth trying:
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
          Treat every answer as a draft, and edit it before it reaches a creator.
        </p>

        <h2 className={h2}>Mistakes that waste budget</h2>
        <ul className="my-8 grid gap-3">
          {MISTAKES.map((item) => (
            <li
              key={item.title}
              className="border-foreground bg-blush-50 flex items-start gap-3.5 rounded-[18px] border-2 p-[18px_20px]"
            >
              <span className="border-foreground bg-deep-pink mt-0.5 flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border-2 text-white">
                <X className="h-3 w-3 stroke-[3.5]" aria-hidden />
              </span>
              <p className="text-foreground/80 text-[16px] leading-[1.68] text-pretty">
                <strong className="text-foreground font-bold">
                  {item.title}
                </strong>{" "}
                {item.body}
              </p>
            </li>
          ))}
        </ul>

        <h2 className={h2}>Frequently asked questions</h2>
        <div className="my-8">
          <BlogFaq faqs={POST_FAQS} />
        </div>

        <h2 className={h2}>Start small, then repeat what works</h2>
        <p className={p}>
          Hiring a UGC creator gets simple when you treat it like any other
          purchase: know what you are buying, compare options, test small and
          write down the terms. Start with one product, three to five creators
          and one clear goal. Keep the creators who work and drop the rest.
        </p>
      </div>

      {/* Closing CTA */}
      <section className="px-6 pt-[clamp(56px,7vw,88px)] pb-[clamp(72px,9vw,120px)]">
        <div className="bg-foreground text-background shadow-hard mx-auto max-w-[920px] rounded-[32px] p-[clamp(32px,5vw,60px)] text-center">
          <h2 className="font-heading text-background mb-4 text-[clamp(1.7rem,3.2vw,2.5rem)] leading-[1.08] font-bold tracking-[-0.03em] text-balance">
            See who is available on GoCollab
          </h2>
          <p className="text-background/70 mx-auto mb-8 max-w-[520px] text-[16.5px] leading-[1.65] text-pretty">
            Browse creators by category, price and delivery time. Compare
            portfolios and rates before you spend anything. Browsing is free.
          </p>
          <PillButton
            href="/brand/creators"
            className="bg-background hover:bg-background/90 text-foreground border-0 px-[30px] py-4 text-[15px] font-bold"
          >
            Explore Creators
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
          </PillButton>
        </div>
      </section>
    </article>
  );
}
