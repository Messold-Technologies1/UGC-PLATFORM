"use client";

import { remapBuyerHref } from "@/features/auth/lib/buyer-workspace-path";

import { useBuyerWorkspaceBase } from "@/features/auth/hooks/use-buyer-workspace-base";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  startTransition,
  type ReactNode,
} from "react";
import { OrderModal } from "./order-modal";
import { SaveToWishlistButton } from "@/features/wishlists/components/save-to-wishlist-button";
import { trackBeginCheckout } from "@/features/analytics/lib/buyer-pixel-events";
import { pushAddToCart } from "@/features/analytics/lib/gtm-ecommerce";
import { recordCreatorEngagement } from "../../api/record-creator-engagement";
import { useBuyerIdentityResolver } from "@/features/analytics/hooks/use-buyer-identity-resolver";
import {
  X,
  MapPin,
  Globe,
  Star,
  Clock,
  Film,
  RefreshCw,
  Zap,
  CheckCircle,
  Play,
  User,
  ExternalLink,
  Briefcase,
  Handshake,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { creatorPublicProfilePathForProfile } from "@/features/creators/lib/creator-public-profile-url";
import { usePublicAuthUser } from "@/features/auth/hooks/use-me-query";
import type { Creator, CreatorProfile, AddOn } from "../../types";
import { useCreatorProfileQuery } from "../../hooks/use-creator-profile-query";
import { useCreatorRatingReviewsQuery } from "../../hooks/use-creator-rating-reviews-query";
import { usePublicInstagramInsightsQuery } from "../../hooks/use-public-instagram-insights";
import {
  InstagramInsights,
  hasInstagramInsightsData,
} from "../instagram-insights/instagram-insights";
import { usePublicPortfolioVideosQuery } from "@/features/creator-portfolio/hooks/use-public-portfolio-videos-query";
import { mapProfileItemToCreatorProfile } from "../../api/map-profile-to-creator";
import { VoiceSamplePlayer } from "@/features/creator-voice/components/voice-sample-player";
import { formatContentPreferenceLabel } from "../../lib/format-content-preference-label";
import { tagColor } from "@/lib/utils";

interface ProfileDrawerProps {
  creatorId: string | null;

  open: boolean;
  onClose: () => void;

  creator: Creator | null;

  /**
   * When true, the "Place order" button redirects guests to the brand register
   * page instead of opening the order/payment modal. Used by the public
   * landing-page browse section.
   */
  landingPage?: boolean;
}

function formatUnavailableEndDate(isoDate: string): string {
  const end = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(end);
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "packages", label: "Packages" },
  { id: "portfolio", label: "Portfolio" },
  { id: "instagram", label: "Instagram" },
  { id: "reviews", label: "Reviews" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const Stars = React.memo(function Stars({
  count,
  size = 13,
}: {
  count: number;
  size?: number;
}) {
  return (
    <span style={{ display: "inline-flex", gap: 1 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={size}
          style={{ color: i <= count ? "#f5a623" : "#e2e2e2" }}
          fill={i <= count ? "#f5a623" : "#e2e2e2"}
        />
      ))}
    </span>
  );
});

const SectionHeading = React.memo(function SectionHeading({
  children,
}: {
  children: ReactNode;
}) {
  return <h4>{children}</h4>;
});

const SkeletonBlock = React.memo(function SkeletonBlock({
  height,
  style,
}: {
  height: number;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className="dr-skeleton-bar"
      style={{ width: "100%", height, ...style }}
    />
  );
});

// Lightweight placeholder shown in a reel tile before the real <video> is
// mounted. Renders just the poster image (if any) plus a play affordance so
// the tile looks identical to the loaded state, without the cost of a media
// element.
const ReelPoster = React.memo(function ReelPoster({
  poster,
}: {
  poster?: string | null;
}) {
  return (
    <>
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote media poster; sized by CSS
        <img
          src={poster}
          alt=""
          className="real-media"
          decoding="async"
          loading="lazy"
          draggable={false}
        />
      ) : null}
      <span className="dr-reel-ph" aria-hidden="true">
        <Play size={18} />
      </span>
    </>
  );
});

const OverviewTab = React.memo(function OverviewTab({
  profile: profileProp,
  preview,
}: {
  profile: CreatorProfile | null;
  preview: Creator | null;
}) {
  // Progressive render: until the full profile has loaded, fall back to the
  // data we already have from the list card (a `Creator`, which `CreatorProfile`
  // extends) so the at-a-glance details paint immediately instead of a full
  // skeleton. Profile-only fields (bio, facets, restrictions) stay empty and
  // fill in when the fetch resolves.
  const hasFullProfile = !!profileProp;
  const profile = useMemo<CreatorProfile | null>(() => {
    if (profileProp) return profileProp;
    if (!preview) return null;
    return {
      ...preview,
      bio: "",
      voiceSample: null,
      profileLanguages: [],
      personaTags: [],
      restrictions: [],
      travelRadiusKm: null,
      facetSelections: [],
      packages: [],
      addOns: [],
      reviews: [],
    };
  }, [profileProp, preview]);

  const specialties = useMemo(() => {
    if (!profile) return [];
    const contentCategories = (profile.facetSelections ?? [])
      .filter((f) => f.dimension === "CONTENT_CATEGORY")
      .map((f) => f.label)
      .filter(Boolean);
    if (contentCategories.length > 0) {
      return [...new Set(contentCategories)].slice(0, 10);
    }
    return [...new Set([...profile.categories, ...profile.tags])].slice(0, 10);
  }, [profile]);

  if (!profile) {
    return (
      <div className="dr-section" style={{ paddingTop: 18 }}>
        <SkeletonBlock height={60} />
        <SkeletonBlock height={100} style={{ marginTop: 20 }} />
        <SkeletonBlock height={80} style={{ marginTop: 20 }} />
      </div>
    );
  }

  const occupationLabels = (profile.facetSelections ?? [])
    .filter((f) => f.dimension === "OCCUPATION")
    .map((f) => f.label)
    .filter(Boolean);

  const detailRows = [
    {
      key: "Languages",
      value: profile.languages.join(", ") || "—",
      icon: Globe,
    },
    {
      key: "Location",
      value: profile.location || "—",
      icon: MapPin,
    },
    {
      key: "Gender",
      value: profile.gender
        ? profile.gender.charAt(0).toUpperCase() + profile.gender.slice(1)
        : "—",
      icon: User,
    },
    {
      key: "Occupation",
      value: occupationLabels.length > 0 ? occupationLabels.join(", ") : "—",
      icon: Briefcase,
    },
    {
      key: "Delivery time",
      value: `~${profile.deliveryDays} days`,
      icon: Clock,
    },
    ...(profile.restrictions?.length > 0
      ? [
          {
            key: "Open to",
            value: profile.restrictions
              .map((item: string) => formatContentPreferenceLabel(item))
              .join(", "),
            icon: CheckCircle,
          },
        ]
      : []),
  ];

  const collaborationCount = profile.collaborationCount ?? 0;
  const whatYouGet = [
    ...(collaborationCount > 0
      ? [
          `${collaborationCount} previous collaboration${collaborationCount === 1 ? "" : "s"}`,
        ]
      : []),
    profile.storeVisit
      ? "On-location shoots available"
      : "Studio & at-home shoots",
  ];

  return (
    <div>
      <div className="dr-section" style={{ paddingTop: 18 }}>
        {profile.bio ? (
          <p
            style={{
              fontSize: 14,
              lineHeight: 1.6,
              color: "var(--foreground)",
            }}
          >
            {profile.bio}
          </p>
        ) : !hasFullProfile ? (
          <SkeletonBlock height={44} />
        ) : null}

        {/* Under the bio on purpose: a brand reads how the creator describes
            themselves, then hears them say it. */}
        {profile.voiceSample ? (
          <VoiceSamplePlayer sample={profile.voiceSample} className="mt-3.5" />
        ) : null}
      </div>

      {specialties.length > 0 && (
        <div className="dr-section">
          <SectionHeading>Specialties</SectionHeading>
          <div className="tagcloud">
            {specialties.map((t) => {
              const [bg, fg] = tagColor(t);
              return (
                <span
                  key={t}
                  className="tag"
                  style={{
                    background: bg,
                    color: fg,
                    fontSize: 12,
                    padding: "5px 10px",
                  }}
                >
                  {t}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="dr-section">
        <SectionHeading>Creator details</SectionHeading>
        <div className="dr-details-grid">
          {detailRows.map((d) => {
            const IconComp = d.icon;
            return (
              <div
                key={d.key}
                style={{
                  display: "flex",
                  gap: 11,
                  alignItems: "flex-start",
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: "var(--muted)",
                    display: "grid",
                    placeItems: "center",
                    color: "var(--muted-foreground)",
                    flexShrink: 0,
                  }}
                >
                  <IconComp size={16} />
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--muted-foreground)",
                      fontWeight: 600,
                    }}
                  >
                    {d.key}
                  </div>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      marginTop: 1,
                    }}
                  >
                    {d.value}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="dr-section">
        <SectionHeading>What you get</SectionHeading>
        <div style={{ display: "grid", gap: 9 }}>
          {whatYouGet.map((feature) => (
            <div
              key={feature}
              style={{
                display: "flex",
                gap: 9,
                alignItems: "center",
                fontSize: 13.5,
                fontWeight: 500,
              }}
            >
              <CheckCircle
                size={16}
                style={{
                  color: "var(--primary)",
                  flexShrink: 0,
                }}
              />
              {feature}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

const PackagesTab = React.memo(function PackagesTab({
  profile,
}: {
  profile: any | null;
}) {
  if (!profile) {
    return (
      <div className="dr-section" style={{ paddingTop: 18 }}>
        <SkeletonBlock height={120} />
        <SkeletonBlock height={120} style={{ marginTop: 12 }} />
      </div>
    );
  }

  const packages = profile.packages;
  const addOns = profile.addOns ?? [];
  const creatorFirstName = profile.name.split(" ")[0];

  return (
    <div className="dr-section" style={{ paddingTop: 18 }}>
      <SectionHeading>Packages</SectionHeading>
      {packages.length > 0 ? (
        <>
          {packages.map((pkg: any, idx: number) => {
            const isFeatured = idx === 1;
            return (
              <div
                key={pkg.id}
                className={`pkg${isFeatured ? " featured" : ""}`}
              >
                <div className="pkg-top">
                  <div className="pkg-name">
                    {pkg.label}
                    {isFeatured ? (
                      <span className="pkg-pop">Popular</span>
                    ) : null}
                  </div>
                  <div className="pkg-price">
                    ₹{pkg.price.toLocaleString("en-IN")}
                    <small>{pkg.revisions} revisions</small>
                  </div>
                </div>
                <div className="pkg-meta">
                  <span>
                    <Clock size={13} /> {pkg.deliveryDays} day delivery
                  </span>
                  <span>
                    <Film size={13} /> Video
                  </span>
                  <span>
                    <RefreshCw size={13} /> {pkg.revisions} revisions
                  </span>
                </div>
                <div className="pkg-deliv">
                  {pkg.features.map((f: string) => (
                    <span key={f} className="deliv-tag">
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </>
      ) : (
        <p
          style={{
            fontSize: 13,
            color: "var(--muted-foreground)",
          }}
        >
          No packages available yet.
        </p>
      )}

      {addOns.length > 0 ? (
        <div className="pkg-addons">
          <SectionHeading>Add-ons</SectionHeading>
          <p className="pkg-addons-hint">
            Optional extras you can include when placing an order
          </p>
          {addOns.map((addon: AddOn) => (
            <div key={addon.id} className="pkg pkg-addon">
              <div className="pkg-top">
                <div className="pkg-name">{addon.label}</div>
                <div className="pkg-price">
                  +₹{addon.price.toLocaleString("en-IN")}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* <div
        style={{
          marginTop: 14,
          padding: "13px 15px",
          background: "var(--muted)",
          borderRadius: "var(--radius)",
          display: "flex",
          gap: 10,
          alignItems: "center",
          fontSize: 12.5,
          color: "var(--muted-foreground)",
          fontWeight: 500,
        }}
      >
        <Zap size={16} style={{ color: "var(--primary)", flexShrink: 0 }} />
        Need something custom? Send a brief and {creatorFirstName} will quote
        within 24h.
      </div> */}
    </div>
  );
});

const PortfolioTab = React.memo(function PortfolioTab({
  validPortfolioVideos,
  showIntro,
  introUrl,
  onVideoError,
  onIntroError,
  isLoading,
}: {
  validPortfolioVideos: any[];
  showIntro: boolean;
  introUrl?: string;
  onVideoError: (id: string) => void;
  onIntroError: () => void;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="dr-section" style={{ paddingTop: 18 }}>
        <SkeletonBlock height={200} />
      </div>
    );
  }

  return (
    <div className="dr-section" style={{ paddingTop: 18 }}>
      <SectionHeading>
        Portfolio{" "}
        {validPortfolioVideos.length > 0
          ? `· ${validPortfolioVideos.length + (showIntro ? 1 : 0)} videos`
          : ""}
      </SectionHeading>
      <div className="pfgrid">
        {showIntro && introUrl && (
          <div className="pfitem">
            <video
              src={introUrl}
              className="real-media"
              controls
              playsInline
              preload="metadata"
              onError={onIntroError}
            />
          </div>
        )}

        {validPortfolioVideos.map((video) => (
          <div key={video.id} className="pfitem">
            <video
              src={video.videoUrl}
              className="real-media"
              controls
              playsInline
              preload="metadata"
              poster={video.thumbnailUrl ?? undefined}
              onError={() => onVideoError(video.id)}
            />
            {video.brandCollab && (
              <span
                className="collab-badge"
                style={{ pointerEvents: "none" }}
                title={
                  video.brandName
                    ? `Brand Collab · ${video.brandName}`
                    : "Brand Collab"
                }
              >
                <Handshake aria-hidden size={11} strokeWidth={2.5} />
                {video.brandName
                  ? `Brand Collab · ${video.brandName}`
                  : "Brand Collab"}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
});

const ReviewsTab = React.memo(function ReviewsTab({
  creatorId,
}: {
  creatorId: string;
}) {
  const { data: reviewsData } = useCreatorRatingReviewsQuery(creatorId, {
    limit: 10,
  });

  if (!reviewsData) {
    return (
      <div className="dr-section" style={{ paddingTop: 18 }}>
        <SkeletonBlock height={60} />
        <SkeletonBlock height={80} style={{ marginTop: 12 }} />
        <SkeletonBlock height={80} style={{ marginTop: 12 }} />
      </div>
    );
  }

  const avgRating = reviewsData.avgRating
    ? parseFloat(reviewsData.avgRating)
    : 0;
  const reviews = reviewsData.items;

  const AVATAR_COLORS = [
    "#7c3aed",
    "#0369a1",
    "#be185d",
    "#15803d",
    "#c2410c",
    "#0f766e",
  ];

  return (
    <div className="dr-section" style={{ paddingTop: 18 }}>
      <SectionHeading>Ratings &amp; reviews</SectionHeading>

      {/* Summary bar */}
      <div className="rev-sum">
        <div className="big">{avgRating.toFixed(1)}</div>
        <div>
          <Stars count={Math.round(avgRating)} size={15} />
          <div
            style={{
              fontSize: 12.5,
              color: "var(--muted-foreground)",
              fontWeight: 600,
              marginTop: 3,
            }}
          >
            Based on {reviewsData.reviewCount} verified orders
          </div>
        </div>
      </div>

      {reviews.length > 0 ? (
        reviews.map((review: any, i: number) => {
          const brandName = review.brand?.brandName || "Brand";
          const dateStr = review.createdAt
            ? new Date(review.createdAt).toLocaleDateString("en-IN", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })
            : "";
          return (
            <div className="rev" key={review.id}>
              <div className="rev-head">
                <div
                  className="rev-ava"
                  style={{
                    background: AVATAR_COLORS[i % AVATAR_COLORS.length],
                  }}
                >
                  {brandName.slice(0, 1).toUpperCase()}
                </div>
                <div className="rev-meta">
                  <div className="bn">{brandName}</div>
                  <div className="dt">{dateStr}</div>
                </div>
                <div className="rev-stars">
                  <Stars count={review.rating} />
                </div>
              </div>
              {review.review && <p>{review.review}</p>}
              {review.packageNameSnapshot && (
                <div className="pkgtag">
                  Ordered · {review.packageNameSnapshot}
                </div>
              )}
            </div>
          );
        })
      ) : (
        <p
          style={{
            fontSize: 13,
            color: "var(--muted-foreground)",
          }}
        >
          No reviews yet.
        </p>
      )}
    </div>
  );
});

const InstagramTab = React.memo(function InstagramTab({
  creatorId,
}: {
  creatorId: string;
}) {
  const { data, isLoading } = usePublicInstagramInsightsQuery(creatorId);

  if (isLoading) {
    return (
      <div className="dr-section" style={{ paddingTop: 18 }}>
        <SkeletonBlock height={60} />
        <SkeletonBlock height={130} style={{ marginTop: 12 }} />
        <SkeletonBlock height={90} style={{ marginTop: 12 }} />
      </div>
    );
  }

  if (!hasInstagramInsightsData(data)) {
    return (
      <div className="dr-section" style={{ paddingTop: 18 }}>
        <p style={{ fontSize: 13, color: "var(--muted-foreground)" }}>
          This creator hasn&rsquo;t connected Instagram yet.
        </p>
      </div>
    );
  }

  return (
    <div className="dr-section" style={{ paddingTop: 18 }}>
      <InstagramInsights insights={data} variant="compact" showHeader={false} />
    </div>
  );
});

export const ProfileDrawer = React.memo(function ProfileDrawer({
  creatorId,
  open,
  onClose,
  creator,
  landingPage = false,
}: ProfileDrawerProps) {
  const router = useRouter();
  const workspaceBase = useBuyerWorkspaceBase();
  const { data: meUser } = usePublicAuthUser({ enabled: landingPage });
  // Resolved on click: the drawer also renders on the public shared-shortlist
  // page, where the viewer is nobody and the resolver returns null.
  const resolveBuyerIdentity = useBuyerIdentityResolver();
  const isBrand =
    (meUser?.roles?.includes("BRAND") || meUser?.roles?.includes("AGENCY")) ??
    false;
  const lastCreatorRef = useRef(creator);
  const lastIdRef = useRef(creatorId);
  if (creator) lastCreatorRef.current = creator;
  if (creatorId) lastIdRef.current = creatorId;

  const activeId = creatorId || lastIdRef.current;

  const [tab, setTab] = useState<TabId>("overview");
  const [orderOpen, setOrderOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const [failedVideos, setFailedVideos] = useState<Set<string>>(new Set());
  const [introFailed, setIntroFailed] = useState(false);
  // Defer mounting the reel <video> elements until the open animation has
  // finished. Mounting several media elements (each firing its own metadata
  // request + poster decode) at the same instant as the slide-in animation is
  // what makes the drawer stutter on a cold cache. Until then we show cheap
  // poster images, then swap in the real players.
  const [reelsReady, setReelsReady] = useState(false);

  const creatorIndex = useMemo(
    () =>
      activeId
        ? activeId.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
        : 0,
    [activeId],
  );

  useEffect(() => {
    if (open) {
      setTab("overview");
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      // Hold the reels back until just after the slide-in transition (0.34s)
      // completes, then mount them as a non-urgent (interruptible) update so
      // it never competes with the open animation.
      setReelsReady(false);
      const timer = window.setTimeout(() => {
        startTransition(() => setReelsReady(true));
      }, 380);
      return () => window.clearTimeout(timer);
    }
    setOrderOpen(false);
    setReelsReady(false);
    return undefined;
  }, [open, activeId]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (orderOpen) {
        setOrderOpen(false);
        return;
      }
      onCloseRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, orderOpen]);

  useEffect(() => {
    if (open) {
      // Compensate for the scrollbar width so hiding body overflow doesn't
      // reflow/shift the whole page behind the drawer just as it slides in —
      // that layout jump is a visible hitch on the open animation.
      const scrollbarWidth =
        window.innerWidth - document.documentElement.clientWidth;
      document.body.style.overflow = "hidden";
      if (scrollbarWidth > 0) {
        document.body.style.paddingRight = `${scrollbarWidth}px`;
      }
    }
    return () => {
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
    };
  }, [open]);

  const { data: rawPortfolioVideos = [], isLoading: isVideosLoading } =
    usePublicPortfolioVideosQuery(activeId ?? "", { enabled: !!activeId });

  const {
    data: profileApi,
    isLoading: isProfileLoading,
    isError: isProfileError,
  } = useCreatorProfileQuery(activeId ?? "", {
    enabled: open && !!activeId,
  });

  const profile = useMemo(
    () => (profileApi ? mapProfileItemToCreatorProfile(profileApi) : null),
    [profileApi],
  );

  const c = creator || lastCreatorRef.current || profile;

  const portfolioVideos = useMemo(() => {
    return rawPortfolioVideos.filter((v) => {
      if (
        !v.videoUrl ||
        v.videoUrl.length < 5 ||
        v.videoUrl === "null" ||
        v.videoUrl === "undefined"
      )
        return false;
      if (c?.introVideoUrl && v.videoUrl === c.introVideoUrl) return false;
      return true;
    });
  }, [rawPortfolioVideos, c?.introVideoUrl]);

  const handleVideoError = useCallback((videoId: string) => {
    setFailedVideos((prev) => {
      const next = new Set(prev);
      next.add(videoId);
      return next;
    });
  }, []);

  const handleIntroError = useCallback(() => {
    setIntroFailed(true);
  }, []);

  const portfolioTiles = useMemo(
    () =>
      portfolioVideos.map((video) => ({
        id: video.id,
        label: "UGC",
        videoUrl: video.videoUrl,
        thumbnailUrl: video.thumbnailUrl,
        brandCollab: video.brandCollab ?? false,
        brandName: video.brandName ?? null,
      })),
    [portfolioVideos],
  );

  const validPortfolioTiles = useMemo(
    () => portfolioTiles.filter((tile) => !failedVideos.has(tile.id)),
    [portfolioTiles, failedVideos],
  );

  if (!c) {
    if (isProfileLoading && open) {
      return (
        <>
          <div
            className={`browse-scrim${open ? " show" : ""}`}
            onClick={onClose}
            aria-hidden="true"
          />
          <div
            className={`browse-drawer${open ? " show" : ""}`}
            role="dialog"
            aria-modal="true"
          >
            <button
              type="button"
              className="dr-close"
              onClick={onClose}
              aria-label="Close"
            >
              <X size={18} />
            </button>
            <div className="drawer-scroll" ref={scrollRef}>
              <div className="dr-section" style={{ paddingTop: 18 }}>
                <SkeletonBlock height={200} />
                <SkeletonBlock height={100} style={{ marginTop: 20 }} />
              </div>
            </div>
          </div>
        </>
      );
    }
    return null;
  }

  const publicProfilePath = creatorPublicProfilePathForProfile({
    publicSlug: profileApi?.publicSlug,
    displayName: profileApi?.displayName ?? c.name,
  });

  /**
   * Step 4 of the buyer funnel, reported only once the order modal is actually
   * opening — not when the click bounced off an unavailable creator, a failed
   * profile load, or the landing page's redirect to sign up.
   */
  async function reportBeginCheckout(
    creatorId: string,
    creatorName: string,
    startingPrice: number,
  ) {
    // Our own copy first, and unconditionally: the pixel call below needs a
    // resolved buyer identity, while the browse reshuffle only needs to know
    // the step happened.
    recordCreatorEngagement(creatorId, "add_to_cart");
    // GA4's add_to_cart, likewise unconditional — GTM has no buyer identity to
    // wait on, and it must not be lost when that lookup fails. The Meta event
    // below is the same step reported to the other dataset; the naming differs
    // because Meta calls this step AddToCart and GA4 calls it add_to_cart,
    // while this function is named for the funnel step it belongs to.
    pushAddToCart({ creatorId, creatorName, startingPrice });
    const identity = await resolveBuyerIdentity();
    if (!identity) return;
    trackBeginCheckout(identity, { creatorId, startingPrice });
  }

  const showIntro = !!c.introVideoUrl && !introFailed;
  const introPoster = c.previewVideoThumbnail || c.thumbnail;

  return (
    <>
      <div
        className={`browse-scrim${open ? " show" : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`browse-drawer${open ? " show" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${c.name} profile`}
      >
        <button
          type="button"
          className="dr-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={18} />
        </button>

        <div className="drawer-scroll" ref={scrollRef}>
          {validPortfolioTiles.length > 0 || showIntro ? (
            <div className="dr-work">
              <div className="dr-work-head">
                <span className="dr-work-lbl">
                  <Play size={12} /> Recent work
                </span>
                <span className="dr-work-count">
                  {validPortfolioTiles.length + (showIntro ? 1 : 0)} reels
                </span>
              </div>
              {/* Key by creator so the reel <video>/<img> elements remount
                  fresh when switching creators — otherwise React reuses the
                  same DOM node and the browser keeps painting the previous
                  creator's poster until the new one loads. */}
              <div className="dr-reelstrip" key={activeId ?? "reelstrip"}>
                {showIntro && c.introVideoUrl && (
                  <div className="dr-reeltile intro">
                    {reelsReady ? (
                      <video
                        src={c.introVideoUrl}
                        className="real-media"
                        controls
                        playsInline
                        preload="metadata"
                        poster={introPoster}
                        onError={handleIntroError}
                      />
                    ) : (
                      <ReelPoster poster={introPoster} />
                    )}
                    <div className="tscrim" style={{ pointerEvents: "none" }} />
                    <span className="tbadge" style={{ pointerEvents: "none" }}>
                      Intro reel
                    </span>
                  </div>
                )}

                {validPortfolioTiles.map((tile) => (
                  <div
                    key={tile.id}
                    className="dr-reeltile"
                    style={{ background: "#111" }}
                  >
                    {reelsReady ? (
                      <video
                        src={tile.videoUrl}
                        className="real-media"
                        controls
                        playsInline
                        preload="metadata"
                        poster={tile.thumbnailUrl || undefined}
                        onError={() => handleVideoError(tile.id)}
                      />
                    ) : (
                      <ReelPoster poster={tile.thumbnailUrl || undefined} />
                    )}
                    <div className="tscrim" style={{ pointerEvents: "none" }} />
                    {tile.brandCollab && (
                      <span
                        className="tbadge collab"
                        style={{ pointerEvents: "none" }}
                        title={
                          tile.brandName
                            ? `Brand Collab · ${tile.brandName}`
                            : "Brand Collab"
                        }
                      >
                        <Handshake aria-hidden size={11} strokeWidth={2.5} />
                        Brand Collab
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="dr-tabs">
            <div className="dr-tabs-list">
              {TABS.map((t) => {
                if (t.id === "reviews" && c.reviewCount === 0) return null;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={tab === t.id ? "on" : ""}
                    onClick={() => setTab(t.id)}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
            {publicProfilePath ? (
              <Link
                href={publicProfilePath}
                target="_blank"
                rel="noopener noreferrer"
                className="dr-tabs-profile-link"
              >
                View profile
                <ExternalLink size={13} />
              </Link>
            ) : null}
          </div>

          {activeId && tab === "overview" && (
            <OverviewTab profile={profile} preview={c ?? null} />
          )}
          {activeId && tab === "packages" && <PackagesTab profile={profile} />}
          {activeId && tab === "portfolio" && (
            <PortfolioTab
              validPortfolioVideos={validPortfolioTiles}
              showIntro={showIntro}
              introUrl={c.introVideoUrl ?? undefined}
              onVideoError={handleVideoError}
              onIntroError={handleIntroError}
              isLoading={isProfileLoading || isVideosLoading}
            />
          )}
          {activeId && tab === "instagram" && (
            <InstagramTab creatorId={activeId} />
          )}
          {activeId && tab === "reviews" && <ReviewsTab creatorId={activeId} />}

          <div style={{ height: 8 }} />
        </div>

        {c.available === false ? (
          <div className="dr-unavailable" role="status">
            {c.unavailableTo
              ? `Not available right now · until ${formatUnavailableEndDate(c.unavailableTo)}`
              : "Not available right now"}
          </div>
        ) : null}

        <div className="dr-foot">
          <div style={{ marginRight: "auto" }}>
            <div className="from">Starting from</div>
            <div className="amt">
              ₹{c.startingPrice.toLocaleString("en-IN")}
            </div>
          </div>
          {!landingPage && activeId && (
            <SaveToWishlistButton
              creatorId={activeId}
              creatorName={c?.name ?? ""}
              creatorImageUrl={c?.thumbnail}
              creatorCategory={c?.categories?.[0] || c?.category || null}
              creatorCity={
                c?.location && c.location !== "Location not set"
                  ? c.location
                  : null
              }
            />
          )}
          <button
            type="button"
            className={`dr-btn dr-btn-primary flex-1 ${
              c.available === false ||
              (!landingPage && (!profile || isProfileLoading || isProfileError))
                ? "opacity-50 cursor-not-allowed"
                : ""
            }`}
            disabled={
              c.available === false ||
              (!landingPage && (!profile || isProfileLoading || isProfileError))
            }
            onClick={() => {
              if (c.available === false) {
                toast.error("This creator is not available right now.");
                return;
              }
              if (landingPage) {
                router.push(
                  isBrand && activeId
                    ? remapBuyerHref(
                        `/brand/creators?creatorId=${activeId}`,
                        workspaceBase,
                      )
                    : "/register",
                );
                return;
              }
              if (isProfileError) {
                toast.error("Could not load creator packages. Try again.");
                return;
              }
              if (activeId) {
                void reportBeginCheckout(activeId, c.name, c.startingPrice);
              }
              setOrderOpen(true);
            }}
          >
            <Zap size={16} /> Place order
          </button>
        </div>
      </div>

      <OrderModal
        creator={profile}
        open={orderOpen}
        isLoading={isProfileLoading}
        onClose={() => setOrderOpen(false)}
      />
    </>
  );
});
