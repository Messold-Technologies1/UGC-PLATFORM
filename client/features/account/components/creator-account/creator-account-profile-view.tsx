"use client";

import { useCallback, useMemo, useState, Fragment } from "react";
import { toast } from "sonner";
import { AnimatePresence, motion, type Variants } from "framer-motion";
import {
  CalendarDays,
  CheckCircle,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  LayoutTemplate,
  Video,
  Instagram,
  MessageSquareText,
  Pencil,
  Share2,
  ShoppingBag,
  Star,
  Wallet,
  Youtube,
} from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { PortfolioVideoApi } from "@/features/creator-portfolio/api/types";

/**
 * A portfolio card can also render the creator's intro video, which is not a
 * portfolio row — it is synthesized here and marked so the card can label it.
 */
type DisplayVideo = PortfolioVideoApi & { isIntro?: boolean };
import type { CreatorProfileItemApi } from "@/features/creators/api/types";
import { CreatorPayoutDetailsBanner } from "@/components/dashboard/creator-payout-details-banner";
import { SnapchatIcon } from "@/components/icons/social-icons";
import { formatINR } from "@/lib/format-currency";
import { CLARITY_MASK } from "@/lib/clarity";
import {
  PLATFORM_FEE_RATE,
  calculateOrderEarningsPreview,
  genderOptions,
} from "@/features/creators/hooks/creator-profile-form-utils";
import { VerifiedBadge, GreenCheck } from "@/components/icons/status-icons";
import { StatCard } from "./stat-card";
import { PortfolioCard } from "./portfolio-card";
import { DashboardPayoutDetails } from "./dashboard-payout-details";
import { CreatorAvailabilityDialog } from "./creator-availability-dialog";
import { CreatorReviewsCard } from "./creator-reviews-card";
import {
  creatorPublicProfileDisplayUrlForProfile,
  creatorPublicProfilePathForProfile,
  creatorPublicProfileUrlForProfile,
} from "@/features/creators/lib/creator-public-profile-url";
import {
  COLLAB_CARD_TOKEN_PARAM,
  collabCardCacheToken,
  collabCardDataFromProfile,
} from "@/features/creators/lib/collab-card/collab-card-data";
import { formatContentPreferenceLabel } from "@/features/creators/lib/format-content-preference-label";
import { useCreatorUnavailabilityQuery } from "@/features/creators/hooks/use-creator-unavailability";

/** Same image, served as a download and never cached. */
const COLLAB_CARD_DOWNLOAD_SRC = "/api/creator/collab-card?download=1";

const staggerContainer: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.07, delayChildren: 0.05 },
  },
};

const fadeInUp: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const },
  },
};

export function CreatorAccountProfileView({
  profile,
  videos,
}: {
  profile: CreatorProfileItemApi;
  videos: PortfolioVideoApi[];
}) {
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const { data: unavailability } = useCreatorUnavailabilityQuery();
  const publicProfilePath = creatorPublicProfilePathForProfile(profile);
  // The public profile page 404s for anyone but the owner until the creator is
  // approved, so only expose the preview once the profile is APPROVED.
  const isApproved = profile.approvalStatus === "APPROVED";
  const canPreviewPublicProfile = Boolean(publicProfilePath) && isApproved;
  // The link the creator hands out. Only shown once it actually resolves for a
  // visitor, for the same reason the preview is gated.
  const publicProfileDisplayUrl =
    creatorPublicProfileDisplayUrlForProfile(profile);
  // Key the preview on the card's own contents so the browser can hold on to
  // it indefinitely: a new photo, a delivered order or a fresh review changes
  // the token, and with it the URL, so the update is immediate rather than
  // waiting out a cache.
  const collabCardPreviewSrc = useMemo(() => {
    const data = collabCardDataFromProfile(profile);
    if (!data) return null;
    return `/api/creator/collab-card?${COLLAB_CARD_TOKEN_PARAM}=${collabCardCacheToken(data)}`;
  }, [profile]);

  const handleCopyPublicProfileLink = useCallback(async () => {
    const url = creatorPublicProfileUrlForProfile(profile);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Profile link copied");
    } catch {
      toast.error("Could not copy link");
    }
  }, [profile]);

  const [isSharingCollabCard, setIsSharingCollabCard] = useState(false);

  /**
   * Share the card as a file through the OS share sheet, which is what puts it
   * straight into Instagram or WhatsApp. Where that is not available — most
   * desktop browsers — fall back to WhatsApp with the link.
   */
  const handleShareCollabCard = useCallback(async () => {
    const url = creatorPublicProfileUrlForProfile(profile);
    if (!url) return;

    const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
      `Collab with me on GoCollab — ${url}`,
    )}`;

    // Decided before any await: a window.open that follows one is a popup the
    // browser will block.
    if (typeof navigator.canShare !== "function") {
      window.open(whatsappHref, "_blank", "noopener,noreferrer");
      return;
    }

    setIsSharingCollabCard(true);
    try {
      const res = await fetch(COLLAB_CARD_DOWNLOAD_SRC);
      if (!res.ok) throw new Error(`Card request failed: ${res.status}`);
      const file = new File([await res.blob()], "gocollab-collab-card.png", {
        type: "image/png",
      });

      if (!navigator.canShare({ files: [file] })) {
        toast.error(
          "Sharing images isn't supported here — download it instead",
        );
        return;
      }

      await navigator.share({
        files: [file],
        text: `Collab with me on GoCollab — ${url}`,
      });
    } catch (error) {
      // Dismissing the share sheet rejects with AbortError. That is the
      // creator changing their mind, not a failure to report.
      if ((error as Error)?.name === "AbortError") return;
      toast.error("Could not share your card — try downloading it");
    } finally {
      setIsSharingCollabCard(false);
    }
  }, [profile]);

  let displayVideos: DisplayVideo[] = [...videos];
  if (profile.introVideoUrl) {
    const introVideo: DisplayVideo = {
      id: "intro-video",
      creatorId: profile.userId,
      videoUrl: profile.introVideoUrl,
      thumbnailUrl: null,
      visibilityStatus: "public",
      createdAt: profile.createdAt || new Date().toISOString(),
      isIntro: true,
    };
    displayVideos = [
      introVideo,
      ...displayVideos.filter((v) => v.videoUrl !== profile.introVideoUrl),
    ];
  }

  const topVideos = displayVideos.slice(0, 4);

  const locationString = [profile.city, profile.stateName, profile.countryName]
    .filter(Boolean)
    .join(", ");

  const contentCategories =
    profile.facetSelections
      ?.filter((f) => f.dimension === "CONTENT_CATEGORY")
      .slice(0, 7) || [];
  const allTags = contentCategories.map((c) =>
    c.label.replace(/\s*\/\s*/g, " & "),
  );
  const displayTags = tagsExpanded ? allTags : allTags.slice(0, 3);
  const extraTagsCount = tagsExpanded ? 0 : Math.max(0, allTags.length - 3);

  const statsList = [
    {
      label: "Total Orders",
      value: profile.totalOrders?.toString() || "0",
      linkText: "View Orders",
      linkUrl: "/creator/orders",
      icon: <ShoppingBag className="size-5" />,
      iconBg: "bg-purple-100",
      iconColor: "text-purple-600",
    },
    {
      label: "Completed Orders",
      value: profile.completedOrders?.toString() || "0",
      linkText: "View Orders",
      linkUrl: "/creator/orders?tab=completed",
      icon: <CheckCircle className="size-5" />,
      iconBg: "bg-emerald-100",
      iconColor: "text-emerald-600",
    },
    {
      label: "Revenue",
      value: formatINR(Math.round((profile.totalEarningsPaise ?? 0) / 100)),
      linkText: "View Orders",
      linkUrl: "/creator/orders?tab=completed",
      icon: <Wallet className="size-5" />,
      iconBg: "bg-rose-100",
      iconColor: "text-rose-700",
    },
    {
      label: "Avg. Rating",
      value: profile.avgRating || "0.0",
      linkText: `${profile.reviewCount || 0} Reviews`,
      linkUrl: "#top-reviews",
      icon: <Star className="size-5" />,
      iconBg: "bg-amber-100",
      iconColor: "text-amber-600",
    },
  ];

  const getHandle = (url: string) => {
    try {
      return new URL(url).pathname.replace(/[@/]/g, "") || "View Profile";
    } catch {
      return url.replace(/[@/]/g, "") || "View Profile";
    }
  };

  const allPlatforms = [
    {
      platform: "Instagram",
      url: profile.instagramUrl,
      icon: <Instagram className="size-4" />,
      bgColor: "bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400",
    },
    {
      platform: "YouTube",
      url: profile.youtubeUrl,
      icon: <Youtube className="size-4" />,
      bgColor: "bg-red-600",
    },
    {
      platform: "Snapchat",
      url: profile.snapchatUrl,
      icon: <SnapchatIcon className="size-4" />,
      bgColor: "bg-yellow-400 text-black",
    },
  ];

  const socialLinksData = allPlatforms.map((p) => ({
    ...p,
    handle: p.url ? getHandle(p.url) : "Not connected",
    url: p.url || undefined,
  }));

  const genderLabel = profile.gender
    ? (genderOptions.find((option) => option.value === profile.gender)?.label ??
      profile.gender)
    : null;
  const ageDisplay =
    profile.age ?? profile.ageRange ?? profile.ageGroup ?? null;

  const primaryPackage = profile.packages[0];
  const platformFeePercent = Math.round(PLATFORM_FEE_RATE * 100);
  const packageEarningsPreview = primaryPackage
    ? calculateOrderEarningsPreview({
        packagePriceAmount: primaryPackage.priceAmount,
        selectedAddOnPrices: (profile.addOns ?? []).map(
          (addOn) => addOn.priceAmount,
        ),
      })
    : null;

  const initials = profile.displayName
    .split(" ")
    .map((n: string) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <motion.div
      className="space-y-6"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      <CreatorPayoutDetailsBanner />
      <div className="flex flex-col items-start gap-6 xl:flex-row">
        <motion.div
          className="min-w-0 w-full flex-1 space-y-6"
          variants={staggerContainer}
        >
          <motion.section
            variants={fadeInUp}
            className="relative overflow-hidden rounded-lg border border-border bg-card shadow-sm"
            aria-label="Profile overview"
            data-tour="creator-profile-overview"
          >
            <div className="absolute right-3 top-3 z-20 sm:right-4 sm:top-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-2 rounded-full bg-background/90 shadow-sm backdrop-blur-sm"
                onClick={() => setAvailabilityOpen(true)}
                data-tour="creator-profile-availability"
              >
                <CalendarDays className="size-3.5" />
                {unavailability?.isCurrentlyUnavailable
                  ? "Unavailable"
                  : unavailability
                    ? "Scheduled time off"
                    : "Availability"}
              </Button>
            </div>

            {/* <div className="relative h-44 overflow-hidden bg-gradient-to-br from-blue-50 via-slate-50 to-slate-100">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_40%,rgba(255,255,255,0.4),transparent_50%)]" />

              <div className="absolute bottom-0 right-8 h-32 w-16 rounded-t-2xl bg-white/20 backdrop-blur-sm" />
              <div className="absolute bottom-0 right-28 h-28 w-14 rounded-t-xl bg-white/15 backdrop-blur-sm" />
              <div className="absolute bottom-0 right-48 h-24 w-12 rounded-t-xl bg-white/10 backdrop-blur-sm" />
              <div className="absolute bottom-0 right-64 h-20 w-10 rounded-t-lg bg-white/10" />
            </div> */}

            <div className="p-4 sm:p-6">
              <div className="flex flex-col gap-6 sm:flex-row">
                <div className="relative z-10 mx-auto shrink-0 sm:mx-0">
                  {profile.profileImageUrl ? (
                    <img
                      src={profile.profileImageUrl}
                      alt={profile.displayName}
                      className="size-24 rounded-full border-4 border-white object-cover shadow-lg ring-1 ring-border bg-white sm:size-28"
                    />
                  ) : (
                    <div
                      className="flex size-24 items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-violet-400 to-fuchsia-400 text-2xl font-bold text-white shadow-lg ring-1 ring-border sm:size-28 sm:text-3xl"
                      aria-label={`${profile.displayName} avatar`}
                    >
                      {initials}
                    </div>
                  )}
                </div>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-6 xl:flex-row xl:items-stretch">
                  <div className="min-w-0 flex-1 text-center sm:text-left sm:pr-36">
                    <div className="flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                      <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
                        {profile.displayName}
                      </h2>
                      <VerifiedBadge />
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm sm:justify-start">
                      {/* <Badge className="rounded-full border-violet-200 bg-violet-100 text-violet-700 hover:bg-violet-100">
                      Top Creator
                    </Badge> */}

                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        {locationString || "Location not set"}
                      </span>
                      {profile.profileLanguages &&
                        profile.profileLanguages.length > 0 && (
                          <>
                            <span className="text-muted-foreground">•</span>
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              {profile.profileLanguages
                                .map((language) => language.label)
                                .join(", ")}
                            </span>
                          </>
                        )}
                    </div>

                    <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
                      {profile.bio || "No bio provided."}
                    </p>

                    <motion.div
                      layout
                      className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:justify-start"
                    >
                      <AnimatePresence>
                        {displayTags.map((tag: string, index: number) => (
                          <motion.span
                            layout
                            key={tag}
                            initial={{ opacity: 0, x: -10 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{
                              duration: 0.2,
                              delay: index >= 3 ? (index - 3) * 0.05 : 0,
                            }}
                            className="rounded-full border border-border bg-background px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-blue-200 hover:bg-blue-50/50 shadow-sm"
                          >
                            {tag}
                          </motion.span>
                        ))}
                        {extraTagsCount > 0 && (
                          <motion.button
                            layout
                            key="expand-button"
                            type="button"
                            onClick={() => setTagsExpanded(true)}
                            exit={{
                              opacity: 0,
                              scale: 0.8,
                              width: 0,
                              padding: 0,
                              margin: 0,
                              overflow: "hidden",
                            }}
                            transition={{ duration: 0.2 }}
                            className="rounded-full border border-border bg-muted/30 px-3.5 py-1.5 text-sm font-medium text-muted-foreground shadow-sm hover:bg-muted/50 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            +{extraTagsCount}
                          </motion.button>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  </div>

                  <div className="flex w-full shrink-0 flex-col justify-end gap-3 pb-1 xl:w-auto">
                    <div className="flex flex-col gap-2 sm:flex-row xl:flex-row xl:items-center xl:gap-3">
                      {canPreviewPublicProfile ? (
                        <Button
                          variant="outline"
                          size="lg"
                          className="w-full gap-2 sm:flex-1 xl:w-auto xl:flex-none"
                          asChild
                        >
                          {/* The creator's live public page, exactly as a
                              brand sees it. Picking a template is a separate
                              action, in the profile-link card. */}
                          <Link
                            href={publicProfilePath ?? "#"}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-tour="creator-profile-preview"
                          >
                            <ExternalLink className="size-3.5" />
                            View Public Profile
                          </Link>
                        </Button>
                      ) : (
                        <TooltipProvider delayDuration={150}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              {/* Wrapping span keeps hover/focus events flowing to the
                                tooltip even though the button itself is disabled. */}
                              <span
                                tabIndex={0}
                                data-tour="creator-profile-preview"
                                className="w-full sm:flex-1 xl:w-auto xl:flex-none"
                              >
                                <Button
                                  variant="outline"
                                  size="lg"
                                  disabled
                                  aria-disabled
                                  className="pointer-events-none w-full gap-2 opacity-50"
                                >
                                  <ExternalLink className="size-3.5" />
                                  View Public Profile
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              Available once your profile is approved
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      )}
                      <Button
                        size="lg"
                        className="w-full gap-2 sm:flex-1 xl:w-auto xl:flex-none"
                        asChild
                      >
                        <Link
                          href="/creator/settings/profile"
                          data-tour="creator-profile-edit"
                        >
                          <Pencil className="size-3.5" />
                          Edit Profile
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.section>

          <motion.section
            variants={fadeInUp}
            className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-xl border border-border bg-card shadow-sm xl:flex xl:flex-row xl:divide-x-0 xl:divide-y-0"
            aria-label="Performance metrics"
            data-tour="creator-profile-stats"
          >
            {statsList.map((stat, i) => (
              <Fragment key={stat.label}>
                <div className="min-w-0 flex-1">
                  <StatCard stat={stat} />
                </div>
                {i < statsList.length - 1 && (
                  <Separator
                    orientation="vertical"
                    className="hidden h-auto my-6 xl:block"
                  />
                )}
              </Fragment>
            ))}
          </motion.section>

          <motion.div
            variants={fadeInUp}
            className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]"
          >
            <section
              className="rounded-lg border border-border bg-card p-4 shadow-sm sm:p-6"
              aria-label="About the creator"
            >
              <h3 className="text-lg font-bold">About Me</h3>

              <div className="mt-4">
                {profile.bio ? (
                  <>
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.p
                        key={aboutExpanded ? "full" : "truncated"}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className={cn(
                          "text-sm leading-relaxed text-muted-foreground whitespace-pre-wrap",
                          !aboutExpanded && "line-clamp-4",
                        )}
                      >
                        {profile.bio}
                      </motion.p>
                    </AnimatePresence>

                    {(profile.bio.length > 180 ||
                      profile.bio.split("\n").length > 4) && (
                      <button
                        onClick={() => setAboutExpanded((prev) => !prev)}
                        className="mt-4 text-sm font-semibold text-primary transition-colors hover:underline"
                        aria-expanded={aboutExpanded}
                      >
                        {aboutExpanded ? "View Less" : "View More"}
                      </button>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-8 bg-muted/30">
                    <MessageSquareText className="size-6 text-muted-foreground/40 mb-2" />
                    <p className="text-sm font-medium text-foreground">
                      No bio provided
                    </p>
                    <p className="text-xs text-muted-foreground mt-1 text-center max-w-[250px]">
                      Add a short bio to let brands know more about your style
                      and personality.
                    </p>
                  </div>
                )}
              </div>

              <ul
                className="mt-4 space-y-3.5"
                aria-label="Creator highlights"
                {...CLARITY_MASK}
              >
                <li className="flex items-center gap-2.5 text-sm">
                  {/* <Phone className="size-5 shrink-0 text-blue-600" strokeWidth={2} /> */}
                  <span className="text-muted-foreground">
                    <strong className="text-foreground font-semibold">
                      Phone:
                    </strong>{" "}
                    {profile.phone ?? "Not specified"}
                  </span>
                </li>

                <li className="flex items-center gap-2.5 text-sm">
                  {/* <Mail className="size-5 shrink-0 text-blue-600" strokeWidth={2} /> */}
                  <span className="text-muted-foreground">
                    <strong className="text-foreground font-semibold">
                      Email:
                    </strong>{" "}
                    {profile.contactEmail ?? "Not specified"}
                  </span>
                </li>

                <li className="flex items-center gap-2.5 text-sm">
                  {/* <User className="size-5 shrink-0 text-blue-600" strokeWidth={2} /> */}
                  <span className="text-muted-foreground">
                    <strong className="text-foreground font-semibold">
                      Gender:
                    </strong>{" "}
                    {genderLabel ?? "Not specified"}
                  </span>
                </li>

                <li className="flex items-center gap-2.5 text-sm">
                  {/* <Calendar className="size-5 shrink-0 text-blue-600" strokeWidth={2} /> */}
                  <span className="text-muted-foreground">
                    <strong className="text-foreground font-semibold">
                      Age:
                    </strong>{" "}
                    {ageDisplay ?? "Not specified"}
                  </span>
                </li>
                {(profile.restrictions?.length ?? 0) > 0 && (
                  <li className="flex items-center gap-2.5 text-sm">
                    <span className="text-muted-foreground">
                      <strong className="text-foreground font-semibold">
                        Open to:
                      </strong>{" "}
                      {profile
                        .restrictions!.map((row) =>
                          formatContentPreferenceLabel(row.restriction),
                        )
                        .join(", ")}
                    </span>
                  </li>
                )}
              </ul>
            </section>

            <section
              className="min-w-0 rounded-lg border border-border bg-card p-4 shadow-sm sm:p-6"
              aria-label="Top portfolio items"
              data-tour="creator-profile-portfolio"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">Top Portfolio</h3>
                <Link
                  href="/creator/settings/profile?step=portfolio"
                  className="text-sm font-semibold text-primary transition-colors hover:underline"
                >
                  Manage Portfolio
                </Link>
              </div>

              {topVideos.length > 0 ? (
                <div
                  className={cn(
                    "mt-5 grid gap-4",
                    topVideos.length === 1 &&
                      "grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2",
                    topVideos.length === 2 &&
                      "grid-cols-1 sm:grid-cols-2 xl:grid-cols-2",
                    topVideos.length === 3 &&
                      "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
                    topVideos.length >= 4 &&
                      "grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
                  )}
                >
                  {topVideos.map((video) => (
                    <PortfolioCard
                      key={video.id}
                      video={video}
                      isIntro={video.isIntro}
                    />
                  ))}
                </div>
              ) : (
                <div className="mt-5 flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-10 bg-muted/30">
                  <Video className="size-8 text-muted-foreground/40 mb-3" />
                  <p className="text-sm font-medium text-foreground">
                    No portfolio items
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Upload videos to showcase your work.
                  </p>
                </div>
              )}
            </section>
          </motion.div>

          <motion.div
            variants={fadeInUp}
            className="grid grid-cols-1 gap-6 sm:grid-cols-2"
          >
            <DashboardPayoutDetails />
            <CreatorReviewsCard reviews={profile.topReviews} />
          </motion.div>
        </motion.div>

        <motion.aside
          className="w-full shrink-0 space-y-6 xl:w-[300px]"
          variants={staggerContainer}
          aria-label="Profile sidebar"
        >
          {/*
            First in the sidebar on purpose: handing this link out is the one
            thing on this page that brings the creator more work, so it sits
            above the package and the socials rather than under them.
          */}
          <motion.section
            variants={fadeInUp}
            className="rounded-lg border border-border bg-card p-5 shadow-sm"
            aria-label="Your profile link"
            data-tour="creator-profile-link"
          >
            <h3 className="text-base font-bold">Your profile link</h3>
            <p className="mt-1 text-xs leading-[1.5] text-muted-foreground">
              Put this in your Instagram bio. Brands who find you there can see
              your work and rates straight away — and send you more
              opportunities.
            </p>

            <div className="mt-4 flex items-center gap-2">
              <div className="min-w-0 flex-1 truncate rounded-lg border border-border/50 bg-muted px-3 py-2 text-xs font-medium text-primary">
                {publicProfileDisplayUrl ?? "Link coming once you're approved"}
              </div>
              <TooltipProvider delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    {/* Wrapping span keeps the tooltip reachable while the
                        button itself is disabled. */}
                    <span tabIndex={canPreviewPublicProfile ? undefined : 0}>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-9 shrink-0 border-primary/20 bg-primary/5 text-primary hover:bg-primary/10 hover:text-primary disabled:pointer-events-none"
                        onClick={() => void handleCopyPublicProfileLink()}
                        disabled={!canPreviewPublicProfile}
                        aria-label="Copy profile link"
                      >
                        <Copy className="size-4" />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  {!canPreviewPublicProfile && (
                    <TooltipContent>
                      Available once your profile is approved
                    </TooltipContent>
                  )}
                </Tooltip>
              </TooltipProvider>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="mt-3 w-full gap-2"
              asChild
            >
              <Link href="/creator/public-page-design">
                <LayoutTemplate className="size-3.5" />
                Choose template
              </Link>
            </Button>
          </motion.section>

          {/*
            Sits right under the link card: the card is the link, dressed up
            for a feed. Gated on the same approval, because it carries that
            link and the public page 404s for visitors until then.
          */}
          <motion.section
            variants={fadeInUp}
            className="rounded-lg border border-border bg-card p-5 shadow-sm"
            aria-label="Collab card"
            data-tour="creator-collab-card"
          >
            <h3 className="text-base font-bold">Collab card</h3>
            <p className="mt-1 text-xs leading-[1.5] text-muted-foreground">
              A ready-made post with your photo, your work and your link on it.
              Put it on your Instagram story or send it to a brand on WhatsApp.
            </p>

            {canPreviewPublicProfile ? (
              <>
                <div className="mt-4 overflow-hidden rounded-lg border border-border/60 bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element --
                      a server-rendered PNG at a fixed aspect ratio; next/image
                      would re-optimize an image that is already exactly the
                      size it is drawn at. */}
                  <img
                    src={collabCardPreviewSrc ?? undefined}
                    alt="Your collab card"
                    width={1080}
                    height={1350}
                    loading="lazy"
                    className="block w-full"
                  />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button variant="outline" size="sm" className="gap-2" asChild>
                    <a href={COLLAB_CARD_DOWNLOAD_SRC} download>
                      <Download className="size-3.5" />
                      Download
                    </a>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="gap-2"
                    onClick={() => void handleShareCollabCard()}
                    disabled={isSharingCollabCard}
                  >
                    <Share2 className="size-3.5" />
                    {isSharingCollabCard ? "Preparing…" : "Share"}
                  </Button>
                </div>
              </>
            ) : (
              <p className="mt-4 rounded-lg border border-dashed border-border/70 bg-muted/50 px-3 py-4 text-center text-xs text-muted-foreground">
                Your card is ready once your profile is approved.
              </p>
            )}
          </motion.section>

          <motion.section
            variants={fadeInUp}
            className="rounded-lg border border-border bg-card p-5 shadow-sm"
            aria-label="Package pricing"
            data-tour="creator-profile-package"
          >
            <h3 className="text-base font-bold">Package</h3>

            {primaryPackage ? (
              <div className="mt-4 space-y-3">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {primaryPackage.name}
                  </p>
                  <p className="mt-1 text-2xl font-bold tracking-tight">
                    {formatINR(Number(primaryPackage.priceAmount) || 0)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {primaryPackage.deliveryDays} day delivery ·{" "}
                    {primaryPackage.videoLengthSeconds}s video ·{" "}
                    {primaryPackage.maxRevisions} revisions
                  </p>
                </div>

                <div>
                  <h4 className="text-sm font-semibold">Add-ons</h4>
                  {(profile.addOns ?? []).length > 0 ? (
                    <ul className="mt-2 space-y-2">
                      {(profile.addOns ?? []).map((addOn) => (
                        <li
                          key={addOn.id}
                          className="rounded-lg border border-border bg-muted/30 px-3 py-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-medium">
                              {addOn.name}
                            </span>
                            <span className="shrink-0 text-sm font-semibold">
                              {formatINR(Number(addOn.priceAmount) || 0)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">
                      No add-ons configured.
                    </p>
                  )}
                </div>

                {packageEarningsPreview ? (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5 text-sm">
                    <p className="text-muted-foreground">
                      Order value
                      {packageEarningsPreview.addOnsTotal > 0
                        ? " (package + add-ons)"
                        : ""}
                      :{" "}
                      <span className="font-medium text-foreground">
                        {formatINR(packageEarningsPreview.orderTotal)}
                      </span>
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      GoCollab fee ({platformFeePercent}%):{" "}
                      <span className="font-medium text-foreground">
                        {formatINR(packageEarningsPreview.platformFee)}
                      </span>
                    </p>
                    <p className="mt-2 text-foreground">
                      Estimated payout:{" "}
                      <strong className="text-base">
                        {formatINR(packageEarningsPreview.creatorEarnings)}
                      </strong>
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Set a valid package price to see your estimated payout.
                  </p>
                )}

                <Button variant="outline" size="sm" className="w-full" asChild>
                  <Link href="/creator/settings/profile">Edit package</Link>
                </Button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-muted-foreground">
                  No package configured yet.
                </p>
                <Button variant="outline" size="sm" className="w-full" asChild>
                  <Link href="/creator/settings/profile">Set up package</Link>
                </Button>
              </div>
            )}
          </motion.section>

          <motion.section
            variants={fadeInUp}
            className="relative rounded-lg border border-border bg-card p-5 shadow-sm opacity-50 pointer-events-none select-none"
            aria-label="Social media links"
            aria-disabled="true"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Social Links</h3>
              {/* <Badge variant="secondary" className="text-xs font-medium">Coming Soon</Badge> */}
            </div>

            <nav className="mt-4 space-y-4" aria-label="Social profiles">
              {socialLinksData.map((link) => {
                const Wrapper = link.url ? "a" : "div";
                return (
                  <Wrapper
                    key={link.platform}
                    href={link.url}
                    target={link.url ? "_blank" : undefined}
                    rel={link.url ? "noreferrer" : undefined}
                    className={cn(
                      "group flex items-center gap-3",
                      !link.url && "opacity-50",
                    )}
                    aria-label={`${link.platform}: ${link.handle}`}
                  >
                    <span
                      className={cn(
                        "flex size-8 items-center justify-center rounded-lg text-white",
                        link.bgColor,
                      )}
                      aria-hidden="true"
                    >
                      {link.platform === "Snapchat" ? (
                        <SnapchatIcon className="size-4" />
                      ) : (
                        link.icon
                      )}
                    </span>
                    <span className="text-sm text-muted-foreground transition-colors group-hover:text-foreground">
                      {link.handle}
                    </span>
                  </Wrapper>
                );
              })}
            </nav>
          </motion.section>

          <motion.section
            variants={fadeInUp}
            className="rounded-lg border border-border bg-card p-5 shadow-sm"
            aria-label="Selected categories"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                My Categories{" "}
                {/* <span className="font-normal text-muted-foreground">
                  ({contentCategories.length})
                </span> */}
              </h3>
            </div>

            {contentCategories.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2.5">
                {contentCategories.map((cat) => (
                  <div
                    key={cat.id || cat.slug}
                    className="flex items-center gap-3 rounded-2xl border border-border bg-background px-4 py-2.5 transition-colors hover:border-blue-200 hover:bg-blue-50/50 shadow-sm"
                  >
                    <GreenCheck size="sm" />
                    <span className="text-sm font-semibold text-foreground">
                      {cat.label.replace(/\s*\/\s*/g, " & ")}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-8 bg-muted/30">
                <ClipboardList className="size-6 text-muted-foreground/40 mb-2" />
                <p className="text-sm font-medium text-foreground">
                  No categories
                </p>
                <p className="text-xs text-muted-foreground mt-1 text-center max-w-[200px]">
                  Select categories to show brands what you create.
                </p>
              </div>
            )}
          </motion.section>
        </motion.aside>
      </div>

      <CreatorAvailabilityDialog
        open={availabilityOpen}
        onOpenChange={setAvailabilityOpen}
      />
    </motion.div>
  );
}
