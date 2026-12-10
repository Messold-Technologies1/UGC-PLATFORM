import * as React from "react";
import { type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import Link from "next/link";

export type StatItem = {
  label: string;
  value: string;
  linkText: string;
  icon: ReactNode;
  iconBg: string;
  iconColor: string;
  linkUrl?: string;
};

export function StatCard({ stat }: { stat: StatItem }) {
  return (
    <motion.div
      whileHover={{ y: -2, transition: { duration: 0.2 } }}
      className="group flex flex-col gap-2.5 p-4 transition-colors sm:flex-row sm:items-start sm:gap-4 sm:p-6"
    >
      <div
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-2xl sm:size-12",
          stat.iconBg,
          stat.iconColor,
        )}
        aria-hidden="true"
      >
        {stat.icon}
      </div>
      <div className="flex min-w-0 flex-col">
        <p className="text-[13px] font-medium leading-snug text-muted-foreground sm:text-sm">
          {stat.label}
        </p>
        <p className="mt-0.5 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          {stat.value}
        </p>
        {stat.linkUrl ? (
          <Link
            href={stat.linkUrl}
            className="mt-2 flex w-fit items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-primary transition-colors hover:underline sm:mt-3"
            aria-label={`${stat.linkText} for ${stat.label}`}
          >
            {stat.linkText}
            <ArrowRight className="size-3.5" />
          </Link>
        ) : (
          <button
            className="mt-2 flex w-fit items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-primary transition-colors hover:underline sm:mt-3"
            aria-label={`${stat.linkText} for ${stat.label}`}
          >
            {stat.linkText}
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
    </motion.div>
  );
}
