import type { FaqItem } from "@/lib/seo/structured-data";

/**
 * FAQ copy for this post.
 *
 * Separate module for the same reason as the landing page's list: the
 * FAQPage structured data on this route is built from the array the accordion
 * renders, so the marked-up text and the visible text cannot drift apart.
 */
export const POST_FAQS: FaqItem[] = [
  {
    q: "What is UGC?",
    a: "UGC, or user-generated content, is content created by a person in a natural style — usually a short video, photos or a review — which a brand then uses on its own channels and in its ads.",
  },
  {
    q: "How do brands find UGC creators in India?",
    a: "Brands can search Instagram, work with an agency, or use a creator platform. Platforms let you filter creators by category, city, price, followers and delivery time, and compare them in one place.",
  },
  {
    q: "Where can brands buy UGC videos?",
    a: "You can buy UGC videos directly from creators on Instagram, through agencies, or through marketplaces. On a marketplace you see pricing upfront and place a structured order with a brief.",
  },
  {
    q: "How do creators find brands that need UGC creators?",
    a: "Creators can message brands on Instagram, respond to brand call-outs, or create a profile on a creator platform where brands search and hire. A clear portfolio and a visible rate card help in every case.",
  },
  {
    q: "Do I need a lot of followers to get UGC brand deals?",
    a: "No. UGC is judged mainly on how natural and persuasive the content looks, not on audience size. Many brands prefer smaller creators with a clear style.",
  },
  {
    q: "How much do UGC creators charge in India?",
    a: "There is no single standard rate. Prices depend on the type of content, the creator's experience, delivery time and how the brand will use the video. On GoCollab, creators set their own prices, so you can compare them before ordering.",
  },
  {
    q: "What should I look for in a creator platform?",
    a: "Check search filters, upfront pricing, creator vetting, structured orders, clear payment rules, usage rights and fees.",
  },
  {
    q: "Is GoCollab free?",
    a: "Brands can explore creators for free — no payment is needed to browse. Creators set their own pricing.",
  },
];
