"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Briefcase,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  Globe,
  Search,
  SlidersHorizontal,
  Clock,
  Sparkles,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useDebouncedCallback } from "@/hooks/use-debounce";
import { cn } from "@/lib/utils";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import {
  useCreatorCategorySuggestionsQuery,
  useCreatorRestrictionSuggestionsQuery,
  useCreatorFacetOptionsQuery,
} from "../hooks/use-creator-suggestion-queries";
import {
  AGE_GROUP_OPTIONS,
  CREATOR_PRICE_MAX,
  CREATOR_PRICE_MIN,
  GENDER_OPTIONS,
  DELIVERY_WITHIN_OPTIONS,
  FOLLOWER_RANGE_OPTIONS,
  // DEFAULT_FILTERS,
  type Filters,
} from "../types/creator-filter-types";
import { formatContentPreferenceLabel } from "../lib/format-content-preference-label";
import { BRAND_CREATOR_MATCH_FORM_URL } from "../lib/browse-constants";
import type { CreatorFacetOption } from "../api/get-creator-facet-options";

function CustomMatchFilterButton({ className }: { className?: string }) {
  return (
    <a
      href={BRAND_CREATOR_MATCH_FORM_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        // Match FilterPopover trigger sizing (h/padding/radius/type) so the
        // row stays level; only color marks it as the CTA.
        "box-border inline-flex h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-primary/40 bg-primary/6 px-2.5 text-[12.5px] font-semibold leading-none text-primary shadow-sm transition-colors hover:bg-primary/10 min-[2000px]:gap-2 min-[2000px]:px-3.5 min-[2000px]:text-[13.5px]",
        className,
      )}
    >
      <Sparkles className="size-[15px] shrink-0" aria-hidden />
      {/* The long label only appears where the whole bar still fits on one
          line with it; below that the short one keeps the bar on one line for
          another ~250px. */}
      <span className="hidden min-[1650px]:inline">
        Can&apos;t find a fit? We&apos;ll match you
      </span>
      <span className="min-[1650px]:hidden">We&apos;ll match you</span>
      <span className="text-muted-foreground" aria-hidden>
        →
      </span>
    </a>
  );
}

const PRICE_STEP = 250;

const MORE_FACET_SECTIONS: {
  dimension: string;
  label: string;
  filterKey: keyof Filters;
}[] = [
  { dimension: "CREATOR_TYPE", label: "Creator Type", filterKey: "creatorType" },
  { dimension: "OCCUPATION", label: "Occupation", filterKey: "occupation" },
];

const SMART_SEARCH_EXAMPLES = [
  "Hindi skincare creator in Mumbai under ₹4000",
  "Cinematic tech unboxing with pro editing",
  "High-energy fitness creator with pro lighting",
  "Tamil food vlogger who can shoot on-location",
  "Parenting creator who can film with kids",
];

type ArrayFilterKey = Extract<
  keyof Filters,
  | "categories"
  | "restrictions"
  | "creatorType"
  | "appearance"
  | "occupation"
  | "language"
>;

function formatFacetSlug(slug: string): string {
  if (!slug) return slug;
  return slug
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
    .replace(/\s*\/\s*/g, " & ")
    .replace(/\bAnd\b/g, "&");
}

function normalizeSelectedValues(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );
}

interface FilterPopoverProps {
  id: string;
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  label: string;
  icon: React.ReactNode;
  activeCount: number;
  wide?: boolean;
  alignRight?: boolean;
  children: React.ReactNode;
}

const FilterPopover = memo(function FilterPopover({
  id,
  openId,
  onOpenChange,
  label,
  icon,
  activeCount,
  wide,
  alignRight,
  children,
}: FilterPopoverProps) {
  const isOpen = openId === id;
  const popoverRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Horizontal correction (px) that keeps the panel inside the viewport. The
  // trigger row wraps at some desktop widths, so a panel anchored to its
  // trigger can otherwise sit entirely off-screen — e.g. "More filters" is
  // right-aligned but wraps to the *left* edge of the row around 1280px/1536px.
  const [clampX, setClampX] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onOpenChange(null);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onOpenChange]);

  useLayoutEffect(() => {
    // A stale offset from the previous open is harmless: it is applied to the
    // DOM when this runs, so `reposition` subtracts it back out below.
    if (!isOpen) return;

    const GUTTER = 12;

    function reposition() {
      const panel = panelRef.current;
      if (!panel) return;
      setClampX((current) => {
        const rect = panel.getBoundingClientRect();
        // Undo the correction already applied so the natural box is measured.
        const left = rect.left - current;
        const right = rect.right - current;
        const viewport = document.documentElement.clientWidth;
        const overflowLeft = GUTTER - left;
        const overflowRight = right - (viewport - GUTTER);
        let next = 0;
        if (overflowLeft > 0) next = overflowLeft;
        else if (overflowRight > 0)
          next = -Math.min(overflowRight, left - GUTTER);
        return Math.abs(next - current) < 0.5 ? current : next;
      });
    }

    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [isOpen]);

  return (
    <div className="relative" ref={popoverRef}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={cn(
          // One line at every width is the brief, and the bar carries seven
          // buttons now. Below `2xl` they run on a tighter scale — smaller
          // type, less padding, a narrower icon gap — and pick the roomier
          // sizing back up where the row can afford it.
          "inline-flex h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border bg-white px-2.5 text-[12.5px] font-semibold shadow-sm transition-colors min-[2000px]:gap-2 min-[2000px]:px-3.5 min-[2000px]:text-[13.5px]",
          activeCount > 0
            ? "border-primary text-primary bg-primary/6"
            : "border-gray-200 text-foreground hover:bg-gray-50",
          isOpen && "ring-2 ring-primary/15",
        )}
        onClick={() => onOpenChange(isOpen ? null : id)}
      >
        {/* Decoration, and 21px of it per button including the gap. The row
            carries seven buttons plus the mode toggle, so the icons wait until
            the width is there to spend on them. */}
        <span className="hidden min-[2000px]:inline-flex">{icon}</span>
        {label}
        {activeCount > 0 && (
          <span className="flex min-w-[18px] items-center justify-center rounded-full bg-primary px-1.5 py-px text-[11px] font-extrabold text-white">
            {activeCount}
          </span>
        )}
        <ChevronDown
          className={cn(
            "size-3.5 text-muted-foreground transition-transform duration-200",
            isOpen && "rotate-180",
          )}
        />
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-44"
            onClick={() => onOpenChange(null)}
            aria-hidden
          />

          <div
            ref={panelRef}
            role="dialog"
            className={cn(
              "absolute top-[calc(100%+9px)] z-46 max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain rounded-2xl border border-gray-200 bg-white p-4 shadow-lg filter-popover-enter [scrollbar-width:thin]",
              wide
                ? "w-[460px] max-w-[calc(100vw-1.5rem)]"
                : "w-[340px] max-w-[calc(100vw-1.5rem)]",
              alignRight ? "right-0" : "left-0",
            )}
            // `translate` (not `transform`) so the correction composes with the
            // pop-in keyframes instead of being overridden by them.
            style={clampX ? { translate: `${clampX}px` } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </div>
        </>
      )}
    </div>
  );
});

interface ChipGridProps {
  items: { slug: string; label: string }[];
  selected: string[];
  onToggle: (slug: string) => void;
}

const ChipGrid = memo(function ChipGrid({
  items,
  selected,
  onToggle,
}: ChipGridProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(({ slug, label }) => {
        const isOn = selected.includes(slug);
        return (
          <button
            key={slug}
            type="button"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[13px] font-semibold transition-colors",
              isOn
                ? "border-primary bg-primary/10 text-primary"
                : "border-gray-200 bg-white text-foreground hover:bg-gray-50",
            )}
            onClick={() => onToggle(slug)}
          >
            {isOn && <Check className="size-3.5 stroke-3" />}
            {label}
          </button>
        );
      })}
    </div>
  );
});

interface CheckboxRowProps {
  items: readonly { value: string; label: string }[];
  selected: string;
  onToggle: (value: string) => void;
  multi?: boolean;
}

const CheckboxRow = memo(function CheckboxRow({
  items,
  selected,
  onToggle,
}: CheckboxRowProps) {
  return (
    <div className="space-y-1">
      {items.map((item) => {
        const isOn = selected === item.value;
        return (
          <label
            key={item.value}
            className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 hover:bg-gray-50"
          >
            <div
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-[3px] border transition-colors",
                isOn
                  ? "border-primary bg-primary text-white"
                  : "border-gray-300 bg-white",
              )}
            >
              {isOn && <Check className="size-3 stroke-3" />}
            </div>
            <input
              type="checkbox"
              className="hidden"
              checked={isOn}
              onChange={() => onToggle(isOn ? "" : item.value)}
            />
            <span className="text-[13.5px] font-medium text-gray-700">
              {item.label}
            </span>
          </label>
        );
      })}
    </div>
  );
});

interface PriceRangeBodyProps {
  minPrice: string;
  maxPrice: string;
  onCommit: (min: string, max: string) => void;
}

const PriceRangeBody = memo(function PriceRangeBody({
  minPrice,
  maxPrice,
  onCommit,
}: PriceRangeBodyProps) {
  const lo = minPrice ? Number(minPrice) : CREATOR_PRICE_MIN;
  const hi = maxPrice ? Number(maxPrice) : CREATOR_PRICE_MAX;
  const [draft, setDraft] = useState<[number, number]>([lo, hi]);
  const [syncedRange, setSyncedRange] = useState<[number, number]>([lo, hi]);

  if (syncedRange[0] !== lo || syncedRange[1] !== hi) {
    setSyncedRange([lo, hi]);
    setDraft([lo, hi]);
  }

  const handleCommit = useCallback(
    ([min, max]: number[]) => {
      const nextMin =
        (min ?? CREATOR_PRICE_MIN) <= CREATOR_PRICE_MIN ? "" : String(min);
      const nextMax =
        (max ?? CREATOR_PRICE_MAX) >= CREATOR_PRICE_MAX ? "" : String(max);
      onCommit(nextMin, nextMax);
    },
    [onCommit],
  );

  const presets: [string, number, number][] = [
    ["Under ₹1k", CREATOR_PRICE_MIN, 1000],
    ["₹1k – 2k", 1000, 2000],
    ["₹2k – 3k", 2000, 3000],
    ["₹3k+", 3000, CREATOR_PRICE_MAX],
  ];

  return (
    <div>
      <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
        Budget per video
      </h5>
      <div className="flex items-center justify-between text-[13px] font-semibold text-foreground">
        <span>₹{draft[0].toLocaleString("en-IN")}</span>
        <span>
          {draft[1] >= CREATOR_PRICE_MAX
            ? "₹10,000+"
            : `₹${draft[1].toLocaleString("en-IN")}`}
        </span>
      </div>
      <div className="px-1 py-3">
        <Slider
          min={CREATOR_PRICE_MIN}
          max={CREATOR_PRICE_MAX}
          step={PRICE_STEP}
          value={draft}
          onValueChange={(v) =>
            setDraft([v[0] ?? CREATOR_PRICE_MIN, v[1] ?? CREATOR_PRICE_MAX])
          }
          onValueCommit={handleCommit}
          trackClassName="h-1.5 bg-gray-100"
          rangeClassName="bg-primary"
          thumbClassName="size-4 border-2 border-white bg-primary shadow-md"
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {presets.map(([label, a, b]) => {
          const isOn = draft[0] === a && draft[1] === b;
          return (
            <button
              key={label}
              type="button"
              className={cn(
                "rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
                isOn
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-gray-200 bg-white text-foreground hover:bg-gray-50",
              )}
              onClick={() => {
                setDraft([a, b]);
                handleCommit([a, b]);
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
});

interface DeliveryWithinBodyProps {
  maxDeliveryDays: string;
  onChange: (value: string) => void;
}

const DeliveryWithinBody = memo(function DeliveryWithinBody({
  maxDeliveryDays,
  onChange,
}: DeliveryWithinBodyProps) {
  return (
    <div>
      <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
        Delivery time
      </h5>
      <p className="mb-3 text-[12px] leading-relaxed text-muted-foreground">
        Includes creators whose package delivery meets this timeline.
      </p>
      <CheckboxRow
        items={DELIVERY_WITHIN_OPTIONS}
        selected={maxDeliveryDays}
        onToggle={(value) => onChange(value)}
      />
    </div>
  );
});

interface FollowersBodyProps {
  minFollowers: string;
  maxFollowers: string;
  onChange: (min: string, max: string) => void;
}

const FollowersBody = memo(function FollowersBody({
  minFollowers,
  maxFollowers,
  onChange,
}: FollowersBodyProps) {
  const selected =
    FOLLOWER_RANGE_OPTIONS.find(
      (o) => o.min === minFollowers && o.max === maxFollowers,
    )?.value ?? "";
  return (
    <div>
      <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
        Instagram followers
      </h5>
      <p className="mb-3 text-[12px] leading-relaxed text-muted-foreground">
        Shows creators with a connected Instagram account in this follower range.
      </p>
      <CheckboxRow
        items={FOLLOWER_RANGE_OPTIONS}
        selected={selected}
        onToggle={(value) => {
          const opt = FOLLOWER_RANGE_OPTIONS.find((o) => o.value === value);
          onChange(opt?.min ?? "", opt?.max ?? "");
        }}
      />
    </div>
  );
});

interface SmartSearchBarProps {
  value?: string;
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
}

const SmartSearchBar = memo(function SmartSearchBar({
  value,
  onChange,
  onSubmit,
}: SmartSearchBarProps) {
  const [query, setQuery] = useState(value ?? "");
  const [prevValue, setPrevValue] = useState(value);

  if (value !== undefined && value !== prevValue) {
    setPrevValue(value);
    setQuery(value);
  }

  const handleSearchChange = (v: string) => {
    setQuery(v);
    onChange?.(v);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && onSubmit) {
      onSubmit(query);
    }
  };

  return (
    <>
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <input
            className="h-[44px] w-full rounded-xl border border-gray-200 bg-white py-2 pl-10 pr-8 text-[13.5px] font-medium text-foreground shadow-sm outline-none transition-colors placeholder:font-normal placeholder:text-muted-foreground/60 focus:border-gray-300 focus:ring-1 focus:ring-gray-200 disabled:opacity-100 disabled:cursor-default"
            placeholder="Describe the creator you need — niche, language, city, budget, style…"
            value={query}
            onChange={(e) => handleSearchChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled
            aria-label="Smart search is currently unavailable"
          />
          {query && (
            <button
              type="button"
              className="absolute right-2.5 top-1/2 flex size-[18px] -translate-y-1/2 items-center justify-center rounded-full bg-gray-100 text-muted-foreground hover:bg-gray-200 hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={() => handleSearchChange("")}
              aria-label="Clear"
              disabled
            >
              <X className="size-[12px]" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-2 flex min-h-[32px] flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-foreground">
          <Zap className="size-[13px] text-primary" /> Try:
        </span>
        {SMART_SEARCH_EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            disabled
            className="h-[30px] rounded-full border border-dashed border-gray-200 bg-white px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-gray-50 hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-dashed disabled:hover:border-gray-200 disabled:hover:bg-white disabled:hover:text-muted-foreground"
            onClick={() => {
              handleSearchChange(ex);
              onSubmit?.(ex);
            }}
          >
            {ex}
          </button>
        ))}
      </div>
    </>
  );
});

interface ActiveChip {
  id: string;
  label: string;
  type: keyof Filters;
  value?: string;
}

function buildActiveChips(filters: Filters): ActiveChip[] {
  const chips: ActiveChip[] = [];

  if (filters.city)
    chips.push({
      id: `city-${filters.city}`,
      label: filters.city,
      type: "city",
    });
  if (filters.gender)
    chips.push({
      id: `gender-${filters.gender}`,
      label: formatFacetSlug(filters.gender),
      type: "gender",
    });
  if (filters.ageGroup)
    chips.push({
      id: `age-${filters.ageGroup}`,
      label: filters.ageGroup
        .replace("AGE_", "")
        .replace("_", "–")
        .replace("PLUS", "+"),
      type: "ageGroup",
    });

  const arrayKeys: { key: ArrayFilterKey; prefix: string }[] = [
    { key: "categories", prefix: "cat" },
    { key: "creatorType", prefix: "ct" },
    { key: "appearance", prefix: "ap" },
    { key: "occupation", prefix: "occ" },
    { key: "language", prefix: "lang" },
    { key: "restrictions", prefix: "restr" },
  ];

  for (const { key, prefix } of arrayKeys) {
    for (const v of filters[key]) {
      chips.push({
        id: `${prefix}-${v}`,
        label: formatFacetSlug(v),
        type: key,
        value: v,
      });
    }
  }

  if (filters.minPrice || filters.maxPrice) {
    const min = filters.minPrice ? Number(filters.minPrice) : CREATOR_PRICE_MIN;
    const max = filters.maxPrice ? Number(filters.maxPrice) : CREATOR_PRICE_MAX;
    const maxLabel =
      max >= CREATOR_PRICE_MAX ? "₹10k+" : `₹${(max / 1000).toFixed(0)}k`;
    chips.push({
      id: "price",
      label: `₹${(min / 1000).toFixed(0)}k – ${maxLabel}`,
      type: "minPrice",
    });
  }

  if (filters.maxDeliveryDays) {
    const preset = DELIVERY_WITHIN_OPTIONS.find(
      (option) => option.value === filters.maxDeliveryDays,
    );
    chips.push({
      id: "delivery",
      label: preset?.label ?? `Within ${filters.maxDeliveryDays} days`,
      type: "maxDeliveryDays",
    });
  }

  if (filters.minFollowers || filters.maxFollowers) {
    const preset = FOLLOWER_RANGE_OPTIONS.find(
      (option) =>
        option.min === filters.minFollowers &&
        option.max === filters.maxFollowers,
    );
    chips.push({
      id: "followers",
      label: preset ? `${preset.label} followers` : "Followers",
      type: "minFollowers",
    });
  }

  if (filters.onLocationAvailable)
    chips.push({
      id: "on-loc",
      label: "On-location",
      type: "onLocationAvailable",
    });

  return chips;
}

export interface CreatorFilterBarProps {
  filters: Filters;
  onChange: (next: Filters) => void;
  total: number;
  isPending: boolean;
  onClear: () => void;
  landingPage?: boolean;
}

export const CreatorFilterBar = memo(function CreatorFilterBar({
  filters,
  onChange,
  total,
  isPending,
  onClear,
  landingPage,
}: CreatorFilterBarProps) {
  const [openPopover, setOpenPopover] = useState<string | null>(null);
  const [localCity, setLocalCity] = useState(filters.city);
  useEffect(() => {
    setLocalCity(filters.city);
  }, [filters.city]);

  const commitField = useCallback(
    <K extends keyof Filters>(key: K, value: Filters[K]) => {
      onChange({ ...filters, [key]: value });
    },
    [filters, onChange],
  );

  const debouncedCityChange = useDebouncedCallback((value: string) => {
    commitField("city", value.trim());
  }, 400);

  const toggleArrayField = useCallback(
    (key: ArrayFilterKey, value: string) => {
      const cur = filters[key];
      const next = cur.includes(value)
        ? cur.filter((x) => x !== value)
        : normalizeSelectedValues([...cur, value]);
      onChange({ ...filters, [key]: next });
    },
    [filters, onChange],
  );

  const chips = useMemo(() => buildActiveChips(filters), [filters]);
  const hasActiveFilters = chips.length > 0;

  const handleRemoveChip = useCallback(
    (chip: ActiveChip) => {
      if (chip.type === "minPrice") {
        onChange({ ...filters, minPrice: "", maxPrice: "" });
      } else if (chip.type === "minFollowers") {
        onChange({ ...filters, minFollowers: "", maxFollowers: "" });
      } else if (chip.type === "maxDeliveryDays") {
        onChange({ ...filters, maxDeliveryDays: "" });
      } else if (chip.type === "onLocationAvailable") {
        onChange({ ...filters, onLocationAvailable: false });
      } else if (
        chip.type === "city" ||
        chip.type === "gender" ||
        chip.type === "ageGroup"
      ) {
        onChange({ ...filters, [chip.type]: "" });
      } else {
        const key = chip.type as ArrayFilterKey;
        onChange({
          ...filters,
          [key]: filters[key].filter((v) => v !== chip.value),
        });
      }
    },
    [filters, onChange],
  );

  const categorySuggestionsQuery = useCreatorCategorySuggestionsQuery({
    staleTime: 5 * 60_000,
  });
  const facetOptionsQuery = useCreatorFacetOptionsQuery({
    staleTime: 5 * 60_000,
  });
  const restrictionSuggestionsQuery = useCreatorRestrictionSuggestionsQuery({
    staleTime: 5 * 60_000,
  });

  // Category chips are sourced ONLY from the canonical suggestions endpoint so
  // each chip's slug is the real DB CreatorFacetOption slug — the same value the
  // server matches against a creator's niche selections (primary or secondary).
  const categoryItems = useMemo(() => {
    const items: { slug: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const item of categorySuggestionsQuery.data ?? []) {
      const slug = item.slug?.trim();
      // "Other" is a catch-all niche creators can pick; not a useful filter.
      if (!slug || slug === "other" || seen.has(slug)) continue;
      const label = item.name
        .trim()
        .replace(/\s*\/\s*/g, " & ")
        .replace(/\bAnd\b/g, "&");
      if (!label) continue;
      items.push({ slug, label });
      seen.add(slug);
    }
    return items.sort((a, b) => a.label.localeCompare(b.label));
  }, [categorySuggestionsQuery.data]);

  const facetOptionsByDimension = facetOptionsQuery.data?.optionsByDimension;

  const facetItemsByDimension = useMemo(() => {
    const result: Record<string, { slug: string; label: string }[]> = {};
    const optionsMap = facetOptionsByDimension as
      | Record<string, CreatorFacetOption[]>
      | undefined;
    if (!optionsMap) return result;

    for (const [dim, options] of Object.entries(optionsMap)) {
      result[dim] = options
        // "Other" is a catch-all creators can pick; it's not a useful filter.
        .filter((o) => o.slug !== "other")
        .map((o) => ({
          slug: o.slug,
          label: o.label.replace(/\s*\/\s*/g, " & ").replace(/\bAnd\b/g, "&"),
        }));
    }
    return result;
  }, [facetOptionsByDimension]);

  const getFacetItems = useCallback(
    (dimension: string): { slug: string; label: string }[] => {
      return facetItemsByDimension[dimension] ?? [];
    },
    [facetItemsByDimension],
  );

  const restrictionNames = useMemo(
    () =>
      normalizeSelectedValues(
        (restrictionSuggestionsQuery.data ?? []).map((item) => item.name),
      ),
    [restrictionSuggestionsQuery.data],
  );

  const contentPreferenceItems = useMemo(
    () =>
      restrictionNames.map((n) => ({
        slug: n,
        label: formatContentPreferenceLabel(n),
      })),
    [restrictionNames],
  );

  const categoryCount = filters.categories.length;
  const langCount = filters.language.length;
  const priceCount = filters.minPrice || filters.maxPrice ? 1 : 0;
  const deliveryCount = filters.maxDeliveryDays ? 1 : 0;
  const followersCount = filters.minFollowers || filters.maxFollowers ? 1 : 0;

  const appearanceCount = filters.appearance.length;
  const ageCount = filters.ageGroup ? 1 : 0;
  const creatorTypeCount = filters.creatorType.length;
  const occupationCount = filters.occupation.length;
  const genderCount = filters.gender ? 1 : 0;

  // What the "More filters" badge counts: Category, Followers and the rest
  // that only that panel reaches. Everything with a button of its own is
  // counted beside it instead — Age and Delivery included, since they have one
  // at all but the narrowest desktop widths.
  const moreCount =
    categoryCount +
    followersCount +
    appearanceCount +
    filters.restrictions.length +
    (filters.onLocationAvailable ? 1 : 0) +
    (filters.city ? 1 : 0);

  const activeFilterCount =
    priceCount +
    langCount +
    creatorTypeCount +
    occupationCount +
    genderCount +
    ageCount +
    deliveryCount +
    moreCount;

  return (
    <div
      className={cn(
        "sticky top-0 z-40",
        landingPage
          ? "bg-transparent"
          : "border-b border-gray-200/80 bg-white/90 backdrop-blur-md backdrop-saturate-[1.6]",
      )}
      role="search"
      aria-label="Creator filters"
      {...(!landingPage ? { "data-tour": "brand-creators-filters" } : {})}
    >
      <div
        className={cn(
          "w-full py-3 lg:py-4",
          landingPage ? "px-0" : "px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12",
        )}
      >
        <div className="flex flex-col gap-2.5">
          {/* Mode + filters + CTA. One row when the viewport can hold all of
              it, otherwise the filter buttons drop to a second row. It used to
              be `flex-nowrap` with the filter group `shrink-0`, which meant the
              row could not give way: from 1024px (where the group appears) to
              ~1400px the group ran straight off the right of the page — 200px
              of horizontal scroll at 1024px. Wrapping keeps every control
              reachable at every width.
              Do NOT use overflow-x-auto here — it clips FilterPopover panels
              (overflow-x non-visible forces overflow-y to compute to auto). */}
          <div className="flex min-w-0 flex-wrap items-start gap-2.5">
            {/* Shown at every width, on the buttons' own tighter scale until
                the row is roomy enough for the full one. It costs ~270px that
                the filter buttons would otherwise have, which is what the
                ladder below pays for. */}
            <div className="flex shrink-0 items-center">
            <div
              className="inline-flex gap-[3px] rounded-[13px] border border-gray-200 bg-gray-100/80 p-1"
              role="tablist"
              aria-label="Search mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={false}
                aria-disabled="true"
                disabled
                title="Smart search coming soon"
                className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-[10px] px-2.5 py-2 text-[12.5px] font-bold text-muted-foreground/55 min-[2000px]:gap-2 min-[2000px]:px-4 min-[2000px]:text-[13px]"
              >
                Smart search
                <span className="rounded-full bg-muted-foreground/25 px-1.5 py-px text-[9px] font-extrabold tracking-wide text-white">
                  Soon
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={true}
                className="inline-flex items-center gap-1.5 rounded-[10px] bg-white px-2.5 py-2 text-[12.5px] font-bold text-foreground shadow-sm min-[2000px]:gap-2 min-[2000px]:px-4 min-[2000px]:text-[13px]"
              >
                <SlidersHorizontal className="size-[15px] text-primary" />
                Manual filters
              </button>
            </div>
          </div>

            <>
              {/* Below `lg` the filter pills collapse into this drawer. */}
              <div className="flex items-center gap-2 lg:hidden">
                <CustomMatchFilterButton />
                <Drawer>
                  <DrawerTrigger asChild>
                    <button className="inline-flex h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-gray-200 bg-white px-3.5 text-[13.5px] font-semibold text-foreground shadow-sm transition-colors hover:bg-gray-50">
                      <SlidersHorizontal className="size-[15px]" />
                      Filters
                      {activeFilterCount > 0 && (
                        <span className="flex min-w-[18px] items-center justify-center rounded-full bg-primary px-1.5 py-px text-[11px] font-extrabold text-white">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>
                  </DrawerTrigger>
                  <DrawerContent className="max-h-[90vh]">
                    <DrawerHeader className="text-left pb-2">
                      <DrawerTitle>Filters</DrawerTitle>
                      <DrawerDescription>
                        Refine your search to find the perfect creator.
                      </DrawerDescription>
                    </DrawerHeader>
                    <div className="overflow-y-auto px-4 py-2 [scrollbar-width:thin] flex flex-col gap-6">
                      <div>
                        <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Content Category
                        </h5>
                        {categoryItems.length > 0 && (
                          <ChipGrid
                            items={categoryItems}
                            selected={filters.categories}
                            onToggle={(slug) =>
                              toggleArrayField("categories", slug)
                            }
                          />
                        )}
                      </div>
                      <div>
                        <PriceRangeBody
                          minPrice={filters.minPrice}
                          maxPrice={filters.maxPrice}
                          onCommit={(min, max) =>
                            onChange({
                              ...filters,
                              minPrice: min,
                              maxPrice: max,
                            })
                          }
                        />
                      </div>
                      <div>
                        <DeliveryWithinBody
                          maxDeliveryDays={filters.maxDeliveryDays}
                          onChange={(value) =>
                            onChange({ ...filters, maxDeliveryDays: value })
                          }
                        />
                      </div>
                      <div>
                        <FollowersBody
                          minFollowers={filters.minFollowers}
                          maxFollowers={filters.maxFollowers}
                          onChange={(min, max) =>
                            onChange({
                              ...filters,
                              minFollowers: min,
                              maxFollowers: max,
                            })
                          }
                        />
                      </div>
                      <div>
                        <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Language
                        </h5>
                        <ChipGrid
                          items={getFacetItems("LANGUAGE")}
                          selected={filters.language}
                          onToggle={(slug) =>
                            toggleArrayField("language", slug)
                          }
                        />
                      </div>
                      <div>
                        <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Appearance
                        </h5>
                        <ChipGrid
                          items={getFacetItems("APPEARANCE")}
                          selected={filters.appearance}
                          onToggle={(slug) =>
                            toggleArrayField("appearance", slug)
                          }
                        />
                      </div>
                      <div>
                        <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Age Group
                        </h5>
                        <CheckboxRow
                          items={AGE_GROUP_OPTIONS}
                          selected={filters.ageGroup}
                          onToggle={(v) => commitField("ageGroup", v)}
                        />
                      </div>
                      <div className="h-px bg-gray-200" aria-hidden />
                      {MORE_FACET_SECTIONS.map(
                        ({ dimension, label, filterKey }) => {
                          const items = getFacetItems(dimension);
                          if (items.length === 0) return null;
                          return (
                            <div key={dimension}>
                              <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                                {label}
                              </h5>
                              <ChipGrid
                                items={items}
                                selected={filters[filterKey] as string[]}
                                onToggle={(slug) =>
                                  toggleArrayField(
                                    filterKey as ArrayFilterKey,
                                    slug,
                                  )
                                }
                              />
                            </div>
                          );
                        },
                      )}
                      <div>
                        <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Gender
                        </h5>
                        <CheckboxRow
                          items={GENDER_OPTIONS}
                          selected={filters.gender}
                          onToggle={(v) => commitField("gender", v)}
                        />
                      </div>
                      {restrictionNames.length > 0 && (
                        <div>
                          <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">Open to</h5>
                          <ChipGrid items={contentPreferenceItems} selected={filters.restrictions} onToggle={(slug) => toggleArrayField("restrictions", slug)} />
                        </div>
                      )}
                      <div>
                        <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Location
                        </h5>
                        <Input
                          placeholder="City, state or country — e.g. Mumbai, Karnataka"
                          value={localCity}
                          onChange={(e) => {
                            setLocalCity(e.target.value);
                            debouncedCityChange(e.target.value);
                          }}
                          className="h-10 rounded-lg border-gray-200 bg-white text-[13px] shadow-sm"
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2.5 border border-gray-100">
                        <div>
                          <div className="text-[13px] font-semibold text-foreground">
                            On-location shoots
                          </div>
                          <div className="text-[11.5px] text-muted-foreground">
                            Films at your store or venue
                          </div>
                        </div>
                        <Switch
                          checked={filters.onLocationAvailable}
                          onCheckedChange={(checked) =>
                            commitField("onLocationAvailable", checked)
                          }
                        />
                      </div>
                    </div>
                    <DrawerFooter className="pt-4 border-t mt-2">
                      <div className="flex gap-3 w-full">
                        <Button
                          variant="outline"
                          className="flex-1 rounded-xl"
                          onClick={onClear}
                        >
                          Reset
                        </Button>
                        <DrawerClose asChild>
                          <Button className="flex-1 rounded-xl">
                            Show {isPending ? "…" : total}
                          </Button>
                        </DrawerClose>
                      </div>
                    </DrawerFooter>
                  </DrawerContent>
                </Drawer>
              </div>

              {/* Wraps rather than runs off the page. The group is wider than
                  it used to be — four of the filters that lived inside "More
                  filters" now have buttons of their own — and at 1024px it is
                  ~110px wider than the row, which as `shrink-0` meant the CTA
                  on its right end was simply cut off. Wrapping also absorbs the
                  width an active-count badge adds to each button. */}
              <div className="relative z-10 hidden min-w-0 flex-wrap items-center gap-1.5 lg:flex min-[2000px]:gap-2.5">
                  <FilterPopover
                    id="price"
                    openId={openPopover}
                    onOpenChange={setOpenPopover}
                    label="Price"
                    icon={<Zap className="size-[15px]" />}
                    activeCount={priceCount}
                  >
                    <PriceRangeBody
                      minPrice={filters.minPrice}
                      maxPrice={filters.maxPrice}
                      onCommit={(min, max) =>
                        onChange({ ...filters, minPrice: min, maxPrice: max })
                      }
                    />
                  </FilterPopover>

                  <FilterPopover
                    id="language"
                    openId={openPopover}
                    onOpenChange={setOpenPopover}
                    label="Language"
                    icon={<Globe className="size-[15px]" />}
                    activeCount={langCount}
                  >
                    <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                      Language
                    </h5>
                    <ChipGrid
                      items={getFacetItems("LANGUAGE")}
                      selected={filters.language}
                      onToggle={(slug) => toggleArrayField("language", slug)}
                    />
                  </FilterPopover>

                  <FilterPopover
                    id="creatorType"
                    openId={openPopover}
                    onOpenChange={setOpenPopover}
                    label="Creator type"
                    icon={<Camera className="size-[15px]" />}
                    activeCount={creatorTypeCount}
                    wide
                  >
                    <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                      Creator Type
                    </h5>
                    <ChipGrid
                      items={getFacetItems("CREATOR_TYPE")}
                      selected={filters.creatorType}
                      onToggle={(slug) => toggleArrayField("creatorType", slug)}
                    />
                  </FilterPopover>

                  {/* The ladder. Each button appears at the width that still
                      holds every visible button on one line with its
                      active-count badge showing, which is the bar at its
                      widest — measured, not estimated. Below its own width a
                      filter waits inside "More filters" rather than costing
                      the bar a second row. */}
                  <div className="hidden min-[1080px]:contents">
                  <FilterPopover
                    id="occupation"
                    openId={openPopover}
                    onOpenChange={setOpenPopover}
                    label="Occupation"
                    icon={<Briefcase className="size-[15px]" />}
                    activeCount={occupationCount}
                    wide
                  >
                    <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                      Occupation
                    </h5>
                    <ChipGrid
                      items={getFacetItems("OCCUPATION")}
                      selected={filters.occupation}
                      onToggle={(slug) => toggleArrayField("occupation", slug)}
                    />
                  </FilterPopover>

                  </div>

                  <div className="hidden min-[1180px]:contents">
                  <FilterPopover
                    id="gender"
                    openId={openPopover}
                    onOpenChange={setOpenPopover}
                    label="Gender"
                    icon={<UserRound className="size-[15px]" />}
                    activeCount={genderCount}
                  >
                    <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                      Gender
                    </h5>
                    <CheckboxRow
                      items={GENDER_OPTIONS}
                      selected={filters.gender}
                      onToggle={(v) => commitField("gender", v)}
                    />
                  </FilterPopover>

                  </div>

                  <div className="hidden min-[1260px]:contents">
                    <FilterPopover
                      id="age"
                      openId={openPopover}
                      onOpenChange={setOpenPopover}
                      label="Age"
                      icon={<Calendar className="size-[15px]" />}
                      activeCount={ageCount}
                    >
                      <h5 className="mb-3 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                        Age Group
                      </h5>
                      <CheckboxRow
                        items={AGE_GROUP_OPTIONS}
                        selected={filters.ageGroup}
                        onToggle={(v) => commitField("ageGroup", v)}
                      />
                    </FilterPopover>
                  </div>

                  <div className="hidden min-[1360px]:contents">
                    <FilterPopover
                      id="delivery"
                      openId={openPopover}
                      onOpenChange={setOpenPopover}
                      label="Delivery"
                      icon={<Clock className="size-[15px]" />}
                      activeCount={deliveryCount}
                    >
                      <DeliveryWithinBody
                        maxDeliveryDays={filters.maxDeliveryDays}
                        onChange={(value) =>
                          onChange({ ...filters, maxDeliveryDays: value })
                        }
                      />
                    </FilterPopover>
                  </div>

                  {/* Follows the filters directly — no stretch to the page
                      edge, which only opened a gap mid-row. The rules sit
                      inside this group so a wrap never leaves one dangling at
                      the end of a row. */}
                  <div className="flex shrink-0 items-center gap-1.5 min-[2000px]:gap-2.5">
                  <div
                    className="h-[26px] w-px shrink-0 bg-gray-200 min-[2000px]:mx-0.5"
                    aria-hidden
                  />
                  <FilterPopover
                    id="more"
                    openId={openPopover}
                    onOpenChange={setOpenPopover}
                    label="More filters"
                    icon={<SlidersHorizontal className="size-[15px]" />}
                    activeCount={moreCount}
                    wide
                    alignRight
                  >
                    <div className="max-h-[60vh] overflow-y-auto overscroll-y-contain pr-1 [scrollbar-width:thin]">
                      <div className="mb-4">
                        <h5 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Content Category
                        </h5>
                        {categoryItems.length === 0 ? (
                          <p className="py-2 text-xs text-muted-foreground">
                            {categorySuggestionsQuery.isPending
                              ? "Loading…"
                              : "No categories available."}
                          </p>
                        ) : (
                          <ChipGrid
                            items={categoryItems}
                            selected={filters.categories}
                            onToggle={(slug) =>
                              toggleArrayField("categories", slug)
                            }
                          />
                        )}
                      </div>

                      {/* FollowersBody carries its own heading. */}
                      <div className="mb-4">
                        <FollowersBody
                          minFollowers={filters.minFollowers}
                          maxFollowers={filters.maxFollowers}
                          onChange={(min, max) =>
                            onChange({
                              ...filters,
                              minFollowers: min,
                              maxFollowers: max,
                            })
                          }
                        />
                      </div>

                      {/* Every filter whose button has not appeared yet is
                          surfaced here instead; each section disappears from
                          the panel at the width its own button arrives on the
                          bar, so a filter is in exactly one of the two places
                          at any width. */}
                      <div className="mb-4 min-[1080px]:hidden">
                        <h5 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Occupation
                        </h5>
                        <ChipGrid
                          items={getFacetItems("OCCUPATION")}
                          selected={filters.occupation}
                          onToggle={(slug) => toggleArrayField("occupation", slug)}
                        />
                      </div>

                      <div className="mb-4 min-[1180px]:hidden">
                        <h5 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Gender
                        </h5>
                        <CheckboxRow
                          items={GENDER_OPTIONS}
                          selected={filters.gender}
                          onToggle={(v) => commitField("gender", v)}
                        />
                      </div>

                      <div className="mb-4 min-[1260px]:hidden">
                        <h5 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Age Group
                        </h5>
                        <CheckboxRow
                          items={AGE_GROUP_OPTIONS}
                          selected={filters.ageGroup}
                          onToggle={(v) => commitField("ageGroup", v)}
                        />
                      </div>

                      <div className="mb-4 min-[1360px]:hidden">
                        <DeliveryWithinBody
                          maxDeliveryDays={filters.maxDeliveryDays}
                          onChange={(value) =>
                            onChange({ ...filters, maxDeliveryDays: value })
                          }
                        />
                      </div>

                      <div className="mb-4">
                        <h5 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Appearance
                        </h5>
                        <ChipGrid
                          items={getFacetItems("APPEARANCE")}
                          selected={filters.appearance}
                          onToggle={(slug) =>
                            toggleArrayField("appearance", slug)
                          }
                        />
                      </div>

                    {restrictionNames.length > 0 && (
                      <div className="mb-4">
                        <h5 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Open to
                        </h5>
                        <ChipGrid
                          items={contentPreferenceItems}
                          selected={filters.restrictions}
                          onToggle={(slug) =>
                            toggleArrayField("restrictions", slug)
                          }
                        />
                      </div>
                    )}

                      <div className="mb-4">
                        <h5 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                          Location
                        </h5>
                        <Input
                          placeholder="City, state or country — e.g. Mumbai, Karnataka"
                          value={localCity}
                          onChange={(e) => {
                            setLocalCity(e.target.value);
                            debouncedCityChange(e.target.value);
                          }}
                          className="h-9 rounded-lg border-gray-200 bg-white text-[13px] shadow-none"
                        />
                      </div>

                      <div className="mb-4 flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2.5">
                        <div>
                          <div className="text-[13px] font-semibold text-foreground">
                            On-location shoots
                          </div>
                          <div className="text-[11.5px] text-muted-foreground">
                            Films at your store or venue
                          </div>
                        </div>
                        <Switch
                          checked={filters.onLocationAvailable}
                          onCheckedChange={(checked) =>
                            commitField("onLocationAvailable", checked)
                          }
                        />
                      </div>
                    </div>

                    <div className="flex gap-2.5 border-t border-gray-200 pt-3.5 mt-1">
                      <button
                        type="button"
                        className="flex-1 rounded-lg border border-gray-200 bg-white px-4 py-2 text-[13px] font-semibold text-foreground transition-colors hover:bg-gray-50"
                        onClick={onClear}
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        className="flex-1 rounded-lg bg-foreground px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-foreground/90"
                        onClick={() => setOpenPopover(null)}
                      >
                        Show {isPending ? "…" : total}
                      </button>
                    </div>
                  </FilterPopover>

                  <div
                    className="h-[26px] w-px shrink-0 bg-gray-200 min-[2000px]:mx-0.5"
                    aria-hidden
                  />

                  <CustomMatchFilterButton />
                  </div>
              </div>
            </>
          </div>

          <AnimatePresence>
                {hasActiveFilters && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: "easeInOut" }}
                    className="w-full overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
                      <span className="text-[13.5px] font-bold text-foreground">
                        {isPending
                          ? "Searching…"
                          : `${total.toLocaleString()} creators`}
                      </span>

                      <div
                        className="mx-1 h-[18px] w-px bg-gray-200"
                        aria-hidden
                      />
                      <AnimatePresence mode="popLayout">
                        {chips.map((chip) => (
                          <motion.span
                            layout
                            key={chip.id}
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            transition={{ duration: 0.15 }}
                            className="inline-flex items-center gap-1.5 rounded-md bg-primary/8 px-2.5 py-1 text-[13px] font-medium text-foreground"
                          >
                            {chip.label}
                            <button
                              type="button"
                              onClick={() => handleRemoveChip(chip)}
                              className="text-foreground/70 transition-colors hover:text-foreground"
                              aria-label={`Remove ${chip.label}`}
                            >
                              <X className="size-[10px] stroke-[2.5]" />
                            </button>
                          </motion.span>
                        ))}
                      </AnimatePresence>
                      <button
                        type="button"
                        onClick={onClear}
                        className="ml-1 rounded-md border border-gray-200 bg-white px-3 py-1 text-[13px] font-medium text-primary transition-colors hover:bg-gray-50"
                      >
                        Clear all
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
        </div>
      </div>
    </div>
  );
});
