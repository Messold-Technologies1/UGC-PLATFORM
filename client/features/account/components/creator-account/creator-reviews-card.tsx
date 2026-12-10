"use client";

import { Star, MessageSquare } from "lucide-react";
import type { CreatorRatingReviewApi } from "@/features/creators/api/types";

export function CreatorReviewsCard({
  reviews,
}: {
  reviews?: CreatorRatingReviewApi[];
}) {
  return (
    <div
      id="top-reviews"
      className="overflow-hidden rounded-gc-lg border border-gc-line bg-card shadow-sm flex h-full scroll-mt-24 flex-col"
    >
      <div className="flex items-center justify-between gap-3 border-b border-gc-line bg-gradient-to-br from-primary/10 via-primary/5 to-primary/[0.02] px-5 py-3.5">
        <h3 className="text-sm font-bold text-gc-ink">Top Reviews</h3>
      </div>

      {reviews && reviews.length > 0 ? (
        <div className="flex flex-1 flex-col gap-3 p-5">
          {reviews.map((review, index) => (
            <div
              key={review.id || `review-${index}`}
              className="rounded-gc-md border border-gc-line bg-gc-surface/50 p-3.5"
            >
              <div className="flex items-center gap-2 mb-2">
                <div className="flex text-amber-500">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={`size-3.5 ${i < review.rating ? "fill-amber-500" : "fill-muted text-muted"}`}
                    />
                  ))}
                </div>
                <span className="text-xs font-semibold">
                  {review.brand.brandName?.trim() || "Brand"}
                </span>
              </div>
              <p className="text-sm text-muted-foreground line-clamp-2">
                {review.review || "Great experience working with this creator!"}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <div className="m-5 flex flex-1 flex-col items-center justify-center rounded-gc-md border border-dashed border-gc-line py-8 bg-gc-surface/60 min-h-[140px]">
          <MessageSquare className="size-6 text-muted-foreground/40 mb-2" />
          <p className="text-sm font-medium text-foreground">No reviews yet</p>
          <p className="text-xs text-muted-foreground mt-1 text-center">
            Complete orders to receive reviews.
          </p>
        </div>
      )}
    </div>
  );
}
