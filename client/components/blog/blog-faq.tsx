"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { FaqItem } from "@/lib/seo/structured-data";
import { cn } from "@/lib/utils";

/**
 * Expander list for a blog post's FAQ block.
 *
 * Mirrors the landing page's accordion so the two read as one site, and keeps
 * collapsed answers mounted behind the `hidden` attribute: every answer here
 * is also marked up as FAQPage structured data, and Google requires the
 * marked-up text to exist in the delivered HTML.
 */
export function BlogFaq({ faqs }: { faqs: readonly FaqItem[] }) {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <div className="flex flex-col gap-3">
      {faqs.map((faq, i) => {
        const isOpen = open === i;
        return (
          <div
            key={faq.q}
            className="border-foreground bg-card overflow-hidden rounded-[20px] border-2"
          >
            <h3>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : i)}
                aria-expanded={isOpen}
                aria-controls={`blog-faq-${i}`}
                className="font-heading flex w-full cursor-pointer items-center justify-between gap-[18px] px-[22px] py-5 text-left text-[16px] font-bold sm:px-[26px]"
              >
                {faq.q}
                <span
                  className={cn(
                    "bg-pink/15 inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full transition-transform duration-200",
                    isOpen && "rotate-180",
                  )}
                >
                  <ChevronDown
                    className="text-deep-pink h-3 w-3"
                    strokeWidth={3}
                  />
                </span>
              </button>
            </h3>
            <p
              hidden={!isOpen}
              id={`blog-faq-${i}`}
              className="text-muted-foreground px-[22px] pb-6 text-[15px] leading-[1.65] text-pretty sm:px-[26px]"
            >
              {faq.a}
            </p>
          </div>
        );
      })}
    </div>
  );
}
