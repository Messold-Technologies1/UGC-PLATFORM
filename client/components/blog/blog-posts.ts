import type { FaqItem } from "@/lib/seo/structured-data";

/**
 * Registry of published blog posts.
 *
 * Each article lives in its own route under `app/(main)/blog/<slug>` and
 * renders hand-written JSX, because the posts are long-form marketing pages
 * with bespoke layout rather than uniform CMS records. What lives here is only
 * the metadata three separate consumers need to agree on: the index cards at
 * `/blog`, the `sitemap.ts` entries, and each article's own `<Metadata>` and
 * BlogPosting structured data. Keeping it in one array is what stops the
 * sitemap from advertising a slug the index never links, or a card from
 * showing a title the page no longer uses.
 *
 * `slug` must match the route directory name exactly.
 */
export type BlogPost = {
  slug: string;
  title: string;
  /** Headline as rendered on the article itself, where it differs from `title`. */
  heading: string;
  description: string;
  /** Short card blurb for the index; falls back to `description` when absent. */
  excerpt: string;
  image: string;
  imageAlt: string;
  category: string;
  readingMinutes: number;
  /** ISO date. Drives both the card and `datePublished`. */
  publishedAt: string;
  updatedAt: string;
};

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: "how-to-find-ugc-creators-india",
    title: "How to Find UGC Creators in India (2027 Guide)",
    heading: "How to Find UGC Creators for Your Brand in India (2027 Guide)",
    description:
      "Where to look for UGC creators in India, how to filter and compare them, what a UGC video costs and how to brief one — without a week of Instagram DMs.",
    excerpt:
      "Five filters that cut the search to minutes, a checklist for comparing a shortlist, what moves the price, and a one-page brief that saves you revisions.",
    image: "/assets/blog/how-to-find-ugc-creators-india.webp",
    imageAlt:
      "A creator at a laptop beside panels showing creator search filters, a price range and hiring steps",
    category: "For Brands",
    readingMinutes: 9,
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
  },
  {
    slug: "ugc-creators-brands-india-hiring-brand-deals-platforms",
    title: "UGC Creators & Brands in India | Hire, Earn, Compare",
    heading: "UGC Creators and Brands in India",
    description:
      "How brands hire UGC creators in India, how creators land UGC brand deals, and which creator platforms and Instagram routes work best.",
    excerpt:
      "Both sides of a UGC collaboration: where brands find creators, how creators get hired without a big following, and what to check before trusting a platform.",
    image: "/assets/blog/ugc-creators-brands-india.webp",
    imageAlt:
      "A creator smiling at a laptop while filming, with UGC brand deal and creator platform cards floating beside her",
    category: "For Brands & Creators",
    readingMinutes: 10,
    publishedAt: "2026-12-10",
    updatedAt: "2026-12-10",
  },
  {
    slug: "how-to-hire-ugc-creators-india",
    title: "How to Hire UGC Creators in India (2027 Guide)",
    heading: "How to Hire UGC Creators for Your Brand in India (2027 Guide)",
    description:
      "Hire UGC creators for your brand in India. Learn where to find them on Instagram and Facebook, what UGC videos cost, and how to order UGC video ads safely.",
    excerpt:
      "Where to find creators, what a UGC video actually costs, how to brief one, and how to settle usage rights before anybody starts filming.",
    image: "/assets/blog/how-to-hire-ugc-creators-india.webp",
    imageAlt:
      "A creator filming a skincare product on a phone with a ring light",
    category: "For Brands",
    readingMinutes: 9,
    publishedAt: "2026-12-09",
    updatedAt: "2026-12-09",
  },
];

/** Newest first — the order the index renders. */
export const BLOG_POSTS_BY_DATE = [...BLOG_POSTS].sort((a, b) =>
  b.publishedAt.localeCompare(a.publishedAt),
);

export function getBlogPost(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug);
}

/** Formats an ISO date for display, e.g. "9 December 2026". */
export function formatBlogDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export type BlogFaq = FaqItem;
