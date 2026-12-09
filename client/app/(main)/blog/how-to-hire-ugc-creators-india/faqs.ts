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
    q: "How do I hire a UGC creator for my brand?",
    a: "Decide the video you need, shortlist creators with similar past work, send the same brief to a few of them, compare full quotes, run a small paid test and confirm usage rights in writing.",
  },
  {
    q: "How much do UGC videos cost in India?",
    a: "It depends on the video type, editing, usage rights and the creator's experience. Prices listed on GoCollab currently start around ₹1,000 and go up to ₹40,000, so compare quotes before you commit.",
  },
  {
    q: "Can I run UGC videos as ads?",
    a: "Yes, if your agreement covers paid usage. Confirm this before the creator starts filming.",
  },
  {
    q: "How long does it take to order UGC videos?",
    a: "Delivery times listed on the platform are about two to five days. Add time for sending the product and for one round of revisions, so plan roughly a week or two end to end.",
  },
  {
    q: "Do UGC creators need a large following?",
    a: "No. Skill in making honest, clear product videos matters more than follower numbers.",
  },
  {
    q: "How many creators should I start with?",
    a: "Three to five. It is enough to compare styles without overspending.",
  },
];
