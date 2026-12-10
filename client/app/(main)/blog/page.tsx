import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  BLOG_POSTS_BY_DATE,
  formatBlogDate,
} from "@/components/blog/blog-posts";
import { Sticker } from "@/components/landing/marketing/sticker";
import { SITE_URL } from "@/config/site";

export const metadata: Metadata = {
  title: "Blog",
  description:
    "Practical guides on hiring creators, briefing UGC videos and running creator campaigns in India — from the team behind GoCollab.",
  alternates: { canonical: `${SITE_URL}/blog` },
};

/**
 * Blog index.
 *
 * Reads from the shared post registry rather than the filesystem: the posts
 * are hand-built routes, and the registry is the one place that knows which of
 * them are published.
 */
export default function BlogIndexPage() {
  return (
    <div className="bg-background relative overflow-x-hidden">
      <section className="bg-grain bg-blush-50 relative overflow-hidden py-[clamp(64px,8vw,104px)]">
        <div className="bg-pink/20 animate-float absolute top-[-110px] right-[-80px] h-[320px] w-[320px] rounded-full blur-[70px]" />
        <div className="bg-lime/25 animate-float-delayed absolute bottom-[-90px] left-[-70px] h-[260px] w-[260px] rounded-full blur-[70px]" />

        <div className="relative mx-auto w-full max-w-[1180px] px-6">
          <Sticker tone="pink" className="mb-6">
            ✦ GoCollab Blog
          </Sticker>
          <h1 className="font-heading mb-5 text-[clamp(2.1rem,5vw,3.3rem)] leading-[1.06] font-bold tracking-[-0.03em] text-balance">
            Guides for brands and creators who{" "}
            {/* `z-0` makes this a stacking context — see the note on the
                article hero; without it the `-z-10` highlight is painted
                behind the section background. */}
            <span className="relative z-0 inline-block whitespace-nowrap">
              actually ship
              <span className="bg-lime/85 absolute inset-x-0 bottom-[0.14em] -z-10 h-[0.26em] -rotate-1 rounded-sm" />
            </span>
          </h1>
          <p className="text-foreground/80 max-w-[560px] text-[17px] leading-[1.7] text-pretty">
            How to find creators, what content costs, how to brief it and what
            to settle in writing before anybody starts filming.
          </p>
        </div>
      </section>

      <section className="px-6 py-[clamp(56px,7vw,96px)]">
        <div className="mx-auto grid w-full max-w-[1180px] gap-7 sm:grid-cols-2 lg:grid-cols-3">
          {BLOG_POSTS_BY_DATE.map((post, i) => (
            <Link
              key={post.slug}
              href={`/blog/${post.slug}`}
              className="group border-foreground bg-card shadow-hard flex flex-col overflow-hidden rounded-[24px] border-2 transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:translate-x-0.5 hover:shadow-none"
            >
              {/*
                Full-width and un-cropped on purpose. The cover art carries the
                headline as artwork, so a side-by-side column would slice the
                words off at the left edge.
              */}
              <div className="bg-muted border-foreground relative aspect-[16/9] border-b-2">
                <Image
                  src={post.image}
                  alt={post.imageAlt}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 380px"
                  className="object-cover"
                  // Only the first cover is above the fold at three per row;
                  // marking every one priority would have them all compete for
                  // bandwidth with the one that decides LCP.
                  priority={i === 0}
                />
              </div>
              <div className="flex flex-1 flex-col p-[22px_22px] sm:p-[26px_26px]">
                <div className="text-muted-foreground mb-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] font-semibold">
                  <span className="text-deep-pink tracking-[0.1em] uppercase">
                    {post.category}
                  </span>
                  <span aria-hidden className="text-foreground/25">
                    •
                  </span>
                  <time dateTime={post.publishedAt}>
                    {formatBlogDate(post.publishedAt)}
                  </time>
                  <span aria-hidden className="text-foreground/25">
                    •
                  </span>
                  <span>{post.readingMinutes} min read</span>
                </div>
                <h2 className="font-heading mb-3 text-[1.2rem] leading-[1.22] font-bold tracking-[-0.02em] text-balance sm:text-[1.3rem]">
                  {post.heading}
                </h2>
                <p className="text-foreground/75 mb-6 text-[14.5px] leading-[1.6] text-pretty">
                  {post.excerpt}
                </p>
                <span className="font-heading text-deep-pink mt-auto inline-flex items-center gap-2 text-[14px] font-bold">
                  Read the guide
                  <ArrowRight
                    className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1"
                    aria-hidden
                  />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
