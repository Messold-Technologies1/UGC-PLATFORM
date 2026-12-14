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

const SLUG = "ugc-creators-brands-india-hiring-brand-deals-platforms";

/**
 * Long-form guide covering both sides of a UGC collaboration in India.
 *
 * Same hand-written shape as the hiring guide next door: a marketing page
 * with bespoke sections (a platform checklist table, mistake lists split by
 * audience, an FAQ that feeds structured data) rather than a CMS record.
 * Shared metadata lives in `components/blog/blog-posts` so the index card,
 * the sitemap and this page agree.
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

const WHY_UGC = [
  {
    title: "It feels familiar.",
    body: "Viewers scrolling through Reels respond to people who look like them, not to studio sets.",
  },
  {
    title: "It is flexible.",
    body: "One creator can make several versions of a video, so the brand can test different hooks.",
  },
  {
    title: "It is affordable.",
    body: "Small and mid-sized brands can work with individual creators without a large agency budget.",
  },
  {
    title: "It speaks local languages.",
    body: "Brands can choose creators who talk the way their customers talk, in Hindi, Tamil, Marathi or any other language.",
  },
];

const WHERE_BRANDS_LOOK = [
  {
    title: "Instagram search and DMs.",
    body: "You can browse hashtags and message creators directly. It is free, but slow. You open profiles one by one, wait for replies, ask about pricing and availability, and track everything by hand.",
  },
  {
    title: "Agencies.",
    body: "An agency finds creators for you and manages the work. It saves effort, but you pay for that service on top of the creator's fee.",
  },
  {
    title: "Creator platforms.",
    body: "A marketplace lets you search, compare and order from one place. This is where the process becomes much faster.",
  },
];

const BRIEF_ITEMS = [
  {
    title: "The product and the main benefit.",
    body: "One sentence is enough.",
  },
  {
    title: "The audience.",
    body: "Who will watch this: students, new mothers, gym-goers?",
  },
  {
    title: "The format.",
    body: "Video length, photo or video, vertical or square.",
  },
  {
    title: "The tone.",
    body: "Honest review, tutorial, unboxing or “day in my life”.",
  },
  {
    title: "Must-say and must-avoid points.",
    body: "For example, claims you cannot make about your product.",
  },
  {
    title: "The deadline.",
    body: "Say when you need the first version, and how many revisions are included.",
  },
  {
    title: "Where you will use it.",
    body: "Organic posts, paid ads or your website.",
  },
];

const PRICE_FACTORS = [
  {
    title: "The type of content.",
    body: "A single photo costs less than a full video with a script.",
  },
  {
    title: "The creator's experience.",
    body: "Someone with a strong portfolio often charges more.",
  },
  { title: "Delivery time.", body: "Faster delivery can cost more." },
  {
    title: "How the content will be used.",
    body: "Paid ads usually need broader permission than organic posts.",
  },
  {
    title: "Product shipping.",
    body: "If the creator needs to receive the product first, that adds time.",
  },
];

const PORTFOLIO_STEPS = [
  {
    title: "Make three to five sample videos.",
    body: "Pick products you already own, such as skincare, snacks or gadgets.",
  },
  {
    title: "Show variety.",
    body: "Include an unboxing, a short review and a how-to.",
  },
  {
    title: "Keep the quality simple.",
    body: "Good light, clear audio and a steady phone matter more than expensive gear.",
  },
  {
    title: "Decide your pricing.",
    body: "Set a starting price for each type of content and note what is included, such as the number of revisions.",
  },
  {
    title: "State your delivery time.",
    body: "Brands like clear promises, such as “within five days”.",
  },
];

const PLATFORM_CHECKS = [
  {
    check: "Search filters",
    why: "Brands should be able to filter by category, city, price, followers and delivery time.",
  },
  {
    check: "Pricing shown upfront",
    why: "Both sides save time when rates are visible before any message is sent.",
  },
  {
    check: "Creator vetting",
    why: "Brands want to know creators have been checked.",
  },
  {
    check: "Structured orders",
    why: "A clear order with a brief, delivery and revision steps beats a long WhatsApp thread.",
  },
  {
    check: "Clear payment rules",
    why: "Both sides should know how and when money moves.",
  },
  {
    check: "Usage rights",
    why: "The platform should explain what brands can do with delivered content.",
  },
  {
    check: "Cost to join",
    why: "Check whether it is free to browse, and what fees apply.",
  },
];

const MISTAKES_BRANDS = [
  {
    title: "Vague briefs.",
    body: "“Make something nice” produces random results.",
  },
  {
    title: "Hiring only on follower count.",
    body: "Content quality and fit matter more.",
  },
  {
    title: "Ignoring usage rights.",
    body: "Using a video in ads without permission causes disputes.",
  },
  { title: "Too many revisions.", body: "Agree on a limit up front." },
];

const MISTAKES_CREATORS = [
  {
    title: "Underpricing to win a deal.",
    body: "Low prices attract difficult clients and hard schedules.",
  },
  {
    title: "Skipping the brief.",
    body: "Missing key points leads to revisions.",
  },
  {
    title: "Late delivery.",
    body: "One late video can lose a repeat client.",
  },
  {
    title: "Overpromising claims.",
    body: "Do not say a product cures or guarantees anything it does not.",
  },
];

const MISTAKES_BOTH = [
  {
    title: "Forgetting disclosure.",
    body: "Paid posts in India need clear labelling, so check current advertising guidelines for influencer content before publishing.",
  },
  {
    title: "Moving everything to chat.",
    body: "Keep briefs, agreements and approvals somewhere you can find them later.",
  },
];

function MistakeList({
  items,
}: {
  items: readonly { title: string; body: string }[];
}) {
  return (
    <ul className="my-6 grid gap-3">
      {items.map((item) => (
        <li
          key={item.title}
          className="border-foreground bg-blush-50 flex items-start gap-3.5 rounded-[18px] border-2 p-[18px_20px]"
        >
          <span className="border-foreground bg-deep-pink mt-0.5 flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full border-2 text-white">
            <X className="h-3 w-3 stroke-[3.5]" aria-hidden />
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

export default function UgcCreatorsAndBrandsIndiaPage() {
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
            <span className="text-foreground/70">UGC creators and brands</span>
          </nav>

          <Sticker tone="lime" className="mb-6">
            ✦ {post.category}
          </Sticker>

          <h1 className="font-heading mb-6 text-[clamp(2.1rem,5vw,3.4rem)] leading-[1.06] font-bold tracking-[-0.03em] text-balance">
            UGC Creators and Brands{" "}
            {/*
              `z-0` is load-bearing: it makes this span a stacking context, so
              the `-z-10` highlight below paints behind the words but still in
              front of the section background. Without it the highlight sits
              behind the hero's own background and disappears.
            */}
            <span className="relative z-0 inline-block whitespace-nowrap">
              in India
              <span className="bg-lime/85 absolute inset-x-0 bottom-[0.14em] -z-10 h-[0.26em] -rotate-1 rounded-sm" />
            </span>
          </h1>

          <p className="text-foreground/70 mb-7 max-w-[640px] text-[clamp(1.05rem,1.8vw,1.3rem)] leading-[1.45] font-semibold text-pretty">
            How to hire UGC creators, land UGC brand deals and choose the right
            creator platform.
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

      {/* Intro + short answer */}
      <div className={`${column} pt-[clamp(48px,6vw,72px)]`}>
        <p className="mb-5 text-[18.5px] leading-[1.7] font-medium text-pretty">
          A few years ago, a brand in India that wanted fresh content would book
          a studio, hire a crew and wait weeks. Today, many brands ask a regular
          person with a phone to film themselves using the product. The video
          looks real, it feels trusted, and it often does more for sales than a
          polished ad.
        </p>

        <p className={p}>
          That style of content is called UGC, short for user-generated content.
          It has created a new kind of work for creators and a new kind of
          problem for brands: how do the two sides actually find each other?
        </p>

        <div className="border-foreground bg-lime shadow-hard my-9 rounded-[20px] border-2 p-[26px_28px]">
          <div className="font-heading text-lime-foreground mb-2.5 text-[11px] font-bold tracking-[0.13em] uppercase">
            How to read this guide
          </div>
          <p className="text-lime-foreground text-[16.5px] leading-[1.7] font-semibold text-pretty">
            If you run a brand, start with the section on hiring. If you are a
            creator, jump to the section on getting deals. Everyone should read
            the part on platforms, because that is where most of the time gets
            saved or wasted.
          </p>
        </div>

        <h2 className={h2}>
          What is UGC, and why are Indian brands choosing it?
        </h2>
        <p className="mb-5 text-[17px] leading-[1.75] font-bold text-pretty">
          UGC is content made by a creator, in a natural style, for a brand to
          use in its own channels. It is usually a short video, a photo set or a
          review, filmed on a phone and shaped around one product.
        </p>
        <p className={p}>
          Unlike influencer marketing, the creator does not need to post it on
          their own profile. The brand takes the content and uses it on its
          website, social pages and ads. That is why UGC content for brands
          works so well in India:
        </p>

        <CheckList items={WHY_UGC} />

        <p className={p}>
          Short vertical video has also changed how people shop in India.
          Shoppers watch Reels and Shorts every day, so a clip that shows a
          product in real use often answers questions faster than a product page
          can.
        </p>
        <p className={p}>
          You will mostly see UGC for brands in beauty, skincare, fashion, food,
          fitness, parenting and D2C products, where people like to see
          something used before buying.
        </p>

        <h2 className={h2}>For brands: how to find and hire UGC creators</h2>
        <p className={p}>
          If you are one of the brands hiring UGC creators for the first time,
          the hardest part is the starting point. There are many places to look,
          and each has trade-offs.
        </p>

        <h3 className={h3}>Where brands usually look</h3>
        <CheckList items={WHERE_BRANDS_LOOK} />
        <p className={p}>
          Brands looking for UGC creators often start with Instagram and move to
          a platform after the first few campaigns, once the back-and-forth gets
          tiring.
        </p>

        <h3 className={h3}>What to put in a UGC brief</h3>
        <p className={p}>A good brief saves rounds of revisions. Include:</p>
        <NumberedList items={BRIEF_ITEMS} />
        <p className={p}>
          Short, clear briefs get better content. Long, complicated ones often
          create stiff videos.
        </p>

        <h3 className={h3}>What affects the price of UGC in India</h3>
        <p className={p}>
          If you plan to buy UGC videos, you will notice that prices vary a lot.
          There is no single standard rate, and the number you see depends on a
          few things:
        </p>
        <CheckList items={PRICE_FACTORS} />
        <p className={p}>
          On GoCollab, creators set their own prices and delivery times, and
          brands can see them before placing an order. That removes the need to
          ask ten creators the same pricing question. You can{" "}
          <Link
            href="/brand/creators"
            className="text-deep-pink font-semibold underline decoration-2 underline-offset-2"
          >
            browse the full list on the brand side of the platform
          </Link>
          .
        </p>

        <h3 className={h3}>Usage rights and paid ads</h3>
        <p className={p}>
          This is the part brands often forget. If you want to run the video as
          an ad, you need the creator&rsquo;s permission to do so. Always agree
          in advance on three things: where the content can be used, for how
          long, and whether the creator keeps the right to post it on their own
          page. Clear rules protect both sides, so put them in the order rather
          than leaving them to a chat thread.
        </p>

        <h2 className={h2}>For creators: how to get UGC brand deals</h2>
        <p className={p}>
          Many people searching for brands that need UGC creators are creators
          themselves, wondering where the work actually is. The good news is
          that you do not need a huge following. Brands want content that looks
          natural and persuades, and a small account can deliver that.
        </p>

        <h3 className={h3}>Why smaller creators get hired</h3>
        <p className={p}>
          Brands hiring UGC creators care about three things: whether the video
          looks real, whether the creator follows the brief and whether delivery
          is on time. Follower count matters far less than it does in influencer
          marketing. A creator with 3,000 followers and a clear, honest style
          can be a better fit than one with 300,000 and a stiff delivery.
        </p>

        <h3 className={h3}>Building a portfolio and a rate card</h3>
        <NumberedList items={PORTFOLIO_STEPS} />

        <h3 className={h3}>Pitching brands: Instagram or a platform?</h3>
        <p className={p}>
          Many UGC brand deals still start with a message on Instagram. If you
          go that route, keep the message short, show two or three examples and
          say what you can deliver. Be ready for slow replies and for follow-up
          questions about price.
        </p>
        <p className={p}>
          The other route is to create a profile on a platform where brands come
          to you. Instead of hoping brands discover your Instagram, you give
          them a clear page with your work, your pricing and your delivery time.
          On GoCollab, a creator can{" "}
          <Link
            href="/register"
            className="text-deep-pink font-semibold underline decoration-2 underline-offset-2"
          >
            create a storefront
          </Link>{" "}
          and let brands find and hire them.
        </p>

        <h2 className={h2}>Creator platforms compared: what to look for</h2>
        <p className={p}>
          Not all content creator platforms are the same. Before you sign up as
          a brand or a creator, check these points:
        </p>

        <div className="border-foreground shadow-hard my-9 overflow-hidden rounded-[20px] border-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[15px]">
              <caption className="sr-only">
                What to check before choosing a creator platform
              </caption>
              <thead>
                <tr className="bg-foreground text-background">
                  <th
                    scope="col"
                    className="font-heading px-5 py-3.5 font-bold"
                  >
                    What to check
                  </th>
                  <th
                    scope="col"
                    className="font-heading px-5 py-3.5 font-bold"
                  >
                    Why it matters
                  </th>
                </tr>
              </thead>
              <tbody>
                {PLATFORM_CHECKS.map((row) => (
                  <tr
                    key={row.check}
                    className="border-foreground/15 bg-card border-t"
                  >
                    <th
                      scope="row"
                      className="font-heading px-5 py-3.5 font-bold"
                    >
                      {row.check}
                    </th>
                    <td className="text-foreground/75 px-5 py-3.5">
                      {row.why}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className={p}>
          A platform content creator profile also helps creators build a record.
          Completed orders show new brands that you deliver on time.
        </p>

        <h2 className={h2}>
          Instagram content creators: DMs vs structured platforms
        </h2>
        <p className={p}>
          Instagram is where most creators build their audience, so it is
          natural that brands start there when they look for Instagram content
          creators. But Instagram was built for sharing, not for managing
          orders.
        </p>
        <p className={p}>
          A typical direct approach looks like this: search profiles, open them
          one by one, send a message, wait, ask for pricing, ask about
          availability, send the brief, move to WhatsApp, follow up and then
          track the work manually. It works for one or two collaborations. It
          gets messy as soon as you manage five.
        </p>
        <p className={p}>
          A platform turns that into something simpler: search, compare, order,
          track and receive. GoCollab sets out the order stages clearly, from
          brief and creation to delivery, revision and approval, so both sides
          always know where the collaboration stands.
        </p>
        <p className={p}>
          If you are a creator on Instagram, this also means less time repeating
          yourself. It means fewer missed messages, too, which matters when
          brand DMs land in a crowded inbox next to everything else. Your
          pricing, services and portfolio are already on your profile, and you
          can spend your time creating instead of explaining.
        </p>

        <h2 className={h2}>Mistakes brands and creators both make</h2>

        <h3 className={h3}>Brands</h3>
        <MistakeList items={MISTAKES_BRANDS} />

        <h3 className={h3}>Creators</h3>
        <MistakeList items={MISTAKES_CREATORS} />

        <h3 className={h3}>Both</h3>
        <MistakeList items={MISTAKES_BOTH} />

        <h2 className={h2}>Frequently asked questions</h2>
        <div className="my-8">
          <BlogFaq faqs={POST_FAQS} />
        </div>

        <h2 className={h2}>Final thoughts</h2>
        <p className={p}>
          UGC works because it feels human, and the best collaborations feel the
          same way: clear, honest and well organised. Brands save time when they
          can see creators and pricing in one place. Creators earn more when
          brands can find them without a chase.
        </p>
      </div>

      {/* Closing CTA */}
      <section className="px-6 pt-[clamp(56px,7vw,88px)] pb-[clamp(72px,9vw,120px)]">
        <div className="bg-foreground text-background shadow-hard mx-auto max-w-[920px] rounded-[32px] p-[clamp(32px,5vw,60px)] text-center">
          <h2 className="font-heading text-background mb-4 text-[clamp(1.7rem,3.2vw,2.5rem)] leading-[1.08] font-bold tracking-[-0.03em] text-balance">
            Whichever side you are on
          </h2>
          <p className="text-background/70 mx-auto mb-8 max-w-[520px] text-[16.5px] leading-[1.65] text-pretty">
            Brands can compare creators, prices and delivery times before
            spending anything. Creators can set up a profile and make themselves
            easy to hire.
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
              Set Up Your Profile
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
            </PillButton>
          </div>
        </div>
      </section>
    </article>
  );
}
