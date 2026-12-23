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
    q: "What is a UGC creator?",
    a: "A UGC creator makes videos, photos or reviews for a brand that look like they were made by a real customer. The brand uses the content on its own channels and ads.",
  },
  {
    q: "What is the difference between a UGC creator and an influencer?",
    a: "A UGC creator is hired for the content, while an influencer is hired for their audience and posts on their own page.",
  },
  {
    q: "How do I find creators without DMing on Instagram?",
    a: "Use a creator marketplace where you can filter by category, city, price and delivery time, compare profiles and place an order with a brief.",
  },
  {
    q: "How do I choose the right creator for a D2C brand?",
    a: "Look for a creator in your niche with a clear portfolio, fair pricing and a reliable delivery time, and check how well they show products in real use.",
  },
  {
    q: "How much does a UGC video cost in India?",
    a: "It depends on the type of content, the creator's experience and how you will use it. Check what is included in the price before you order.",
  },
  {
    q: "Is it free to browse creators on GoCollab?",
    a: "Yes, browsing creators is free, and creators set their own pricing.",
  },
];
