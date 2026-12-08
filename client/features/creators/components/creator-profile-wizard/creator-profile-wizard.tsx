"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  Lightbulb,
  RotateCcw,
  Clock,
  Send,
} from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import {
  CwBtn,
  CwFoot,
  CwFootActions,
  CwFootNote,
  CwLayout,
  CwMobileNav,
  CwMobileSegment,
  CwMobileSegments,
  CwMobileStepper,
  CwMobileStepperCopy,
  CwMobileStepperMeta,
  CwMobileStepperRow,
  CwMobileStepperTitle,
  CwPane,
  CwPaneHead,
  CwPaneIcon,
  CwPaneTag,
  CwPaneTitle,
  CwRail,
  CwRailSub,
  CwRailTitle,
  CwReviewBanner,
  CwReviewBannerCopy,
  CwReviewBannerText,
  CwReviewBannerTitle,
  CwRoot,
  CwStep,
  CwStepDot,
  CwStepLabel,
  CwSteps,
  CwStrength,
  CwStrengthHead,
  CwStrengthHint,
  CwStrengthPct,
  CwStrengthTrack,
  CwTip,
} from "./wizard-ui";

import type { CreatorProfileItemApi } from "@/features/creators/api/types";
import type { PortfolioVideoApi } from "@/features/creator-portfolio/api/types";
import type {
  CreatorFacetSelectionPayload,
  CreatorGender,
  CreatorProfileLanguagePayload,
} from "@/features/creators/api/create-creator-profile";
import type { UpdateCreatorProfilePayload } from "@/features/creators/api/update-creator-profile";

import { useCreatorProfileImage } from "@/features/creators/hooks/use-creator-profile-image";
import { useCreatorIntroVideo } from "@/features/creators/hooks/use-creator-intro-video";
import { useCreatorVoiceSample } from "@/features/creators/hooks/use-creator-voice-sample";
import { useCreatorPayoutForm } from "@/features/creators/hooks/use-creator-payout-form";
import { useCreatorLocationForm } from "@/features/creators/hooks/use-creator-location-form";
import { useCreatorFacetsForm } from "@/features/creators/hooks/use-creator-facets-form";
import { useCreatorPackagesForm } from "@/features/creators/hooks/use-creator-packages-form";
import { useCreatorAddOnsForm } from "@/features/creators/hooks/use-creator-add-ons-form";
import { useSocialConnectionsQuery } from "@/features/creators/hooks/use-social-connections";
import { usePublicInstagramInsightsQuery } from "@/features/creators/hooks/use-public-instagram-insights";
import {
  useSubmitCreatorProfileMutation,
  useWithdrawCreatorProfileMutation,
  useGenerateCreatorBioMutation,
  useResolveFacetOtherMutation,
} from "@/features/creators/hooks/use-creator-profile-form-mutation";
import type { OtherNotices } from "./steps/identity-step";
import type { CreatorFacetDimension } from "@/features/creators/api/get-creator-facet-options";
import type { ResolveFacetOtherResponse } from "@/features/creators/api/resolve-facet-other";
import { useMyPortfolioVideosQuery } from "@/features/creator-portfolio/hooks/use-my-portfolio-videos-query";
import { useRetryPortfolioMirrorMutation } from "@/features/creator-portfolio/hooks/use-retry-portfolio-mirror-mutation";
import { useAdminPortfolioRealtime } from "@/features/creator-portfolio/hooks/use-admin-portfolio-realtime";
import { useAdminPortfolioVideosQuery } from "@/features/creator-portfolio/hooks/use-admin-portfolio-videos-query";
import { useCreatePortfolioVideoFlowMutation } from "@/features/creator-portfolio/hooks/use-create-portfolio-video-flow-mutation";
import { useReplacePortfolioVideoFlowMutation } from "@/features/creator-portfolio/hooks/use-replace-portfolio-video-flow-mutation";
import { useDeletePortfolioVideoMutation } from "@/features/creator-portfolio/hooks/use-delete-portfolio-video-mutation";
import { getInstagramConnectUrl } from "@/features/creators/api/social-connections";
import { useAuth } from "@/providers/auth-provider";
import {
  facetSections,
  getInitialCreatorName,
  PACKAGE_MIN_DELIVERY_DAYS,
  PACKAGE_MAX_DELIVERY_DAYS,
  type PackageDraft,
} from "@/features/creators/hooks/creator-profile-form-utils";
import {
  computeGoLiveMissing,
  MIN_PORTFOLIO_VIDEOS,
  REQUIRED_SECONDARY_NICHES,
  type GoLiveSnapshot,
} from "@/features/creators/lib/go-live-requirements";
import { PortfolioFileDrawer } from "@/features/creators/components/creator-profile-update/portfolio-components";
import { AddReelSourceSheet } from "@/features/instagram-import/components/add-reel-source-sheet";
import { InstagramReelGallery } from "@/features/instagram-import/components/instagram-reel-gallery";
import {
  areAllGoLivePoliciesAccepted,
  createEmptyGoLivePolicyAcceptance,
  type GoLivePolicyAcceptanceState,
} from "@/features/creators/components/creator-profile-update/go-live-policy-acceptance";

import {
  WIZARD_STEPS,
  computeProfileStrength,
  BIO_MIN_CHARS,
  BIO_MAX_CHARS,
  OPEN_TO_OPTIONS,
  type WizardStepId,
} from "./wizard-config";
import {
  isValidE164Phone,
  normalizeE164Phone,
} from "@/features/auth/lib/phone-country-codes";
import { AboutYouStep } from "./steps/about-you-step";
import { YourBaseStep } from "./steps/your-base-step";
import { IdentityStep } from "./steps/identity-step";
import { IntroVideoStep } from "./steps/intro-video-step";
import {
  AdminPayoutDetailsStep,
  PayoutDetailsStep,
} from "./steps/payout-details-step";
import { PortfolioStep } from "./steps/portfolio-step";
import { PricingStep } from "./steps/pricing-step";
import { ReviewStep, type ReviewRow } from "./steps/review-step";
import { GoLiveStep } from "./steps/go-live-step";

export type CreatorProfileWizardProps = {
  profileId: string;
  initialProfile: CreatorProfileItemApi;
  /** Admin editing a creator on their behalf. */
  adminMode?: boolean;
  onExit?: () => void;
};

/** Steps to drop once the profile is already listed (live & approved). */
const LISTED_HIDDEN_STEPS = new Set<WizardStepId>(["review", "go-live"]);

/**
 * Steps that only matter once a creator is listed, so they are dropped from the
 * onboarding funnel entirely and shown only after the profile is listed (live &
 * approved), where they become the last two steps: the payout details we send
 * their earnings to, then the optional intro video.
 */
const LISTED_ONLY_STEPS = new Set<WizardStepId>(["payouts", "intro-video"]);

/**
 * The steps this profile actually walks through. Once a profile is listed
 * (live & approved) there is nothing to re-submit — the wizard is just an
 * editor — so Review and Go Live drop out and the listed-only steps appear.
 */
function visibleWizardSteps(isListed: boolean) {
  return isListed
    ? WIZARD_STEPS.filter((step) => !LISTED_HIDDEN_STEPS.has(step.id))
    : WIZARD_STEPS.filter((step) => !LISTED_ONLY_STEPS.has(step.id));
}

/**
 * `?step=<id>` deep-links into one step — the payout banner's "Configure
 * payouts" uses it. Only honoured on a profile whose steps are all reachable
 * anyway (listed, admin or withdrawn); during first-time onboarding the funnel
 * order is the point, so an unknown or out-of-reach step just starts at the
 * beginning.
 */
function initialStepIndex(params: {
  requestedStepId: string | null;
  isListed: boolean;
  canEditFreely: boolean;
}): number {
  const { requestedStepId, isListed, canEditFreely } = params;
  if (!requestedStepId || !canEditFreely) return 0;
  const index = visibleWizardSteps(isListed).findIndex(
    (step) => step.id === requestedStepId,
  );
  return index >= 0 ? index : 0;
}

// Package price rule mirrored from the long form (>= ₹500, steps of ₹500).
function validatePackagePrice(value: string): string | undefined {
  const price = Number(value);
  if (!Number.isInteger(price) || price < 500 || price % 500 !== 0) {
    return "Package price must be at least ₹500 and in steps of ₹500.";
  }
  return undefined;
}

export function CreatorProfileWizard({
  profileId,
  initialProfile,
  adminMode = false,
  onExit,
}: CreatorProfileWizardProps) {
  const { user } = useAuth();
  const [contactEmail, setContactEmail] = useState(
    () =>
      initialProfile.contactEmail?.trim() ||
      (adminMode ? "" : (user?.email ?? "")),
  );

  const searchParams = useSearchParams();
  const [activeIndex, setActiveIndex] = useState(() =>
    initialStepIndex({
      requestedStepId: searchParams.get("step"),
      isListed: Boolean(initialProfile.isListed),
      // `canEditFreely` is derived below from the same three facts; inlined
      // here because state initializers run before it exists.
      canEditFreely:
        adminMode ||
        Boolean(initialProfile.completeProfile) ||
        initialProfile.approvalStatus === "WITHDRAWN",
    }),
  );
  const [triedContinue, setTriedContinue] = useState<
    Partial<Record<WizardStepId, boolean>>
  >({});
  const [completed, setCompleted] = useState<Set<WizardStepId>>(new Set());
  const [submitted, setSubmitted] = useState(() =>
    Boolean(initialProfile.completeProfile),
  );

  // A profile the creator withdrew from review to edit. It behaves like a live
  // profile (free editor, "Save changes" per step) and resubmits from the
  // Review step, rather than walking the first-time onboarding funnel again.
  //
  // The WITHDRAWN status is the only source of truth here: the withdraw
  // endpoint sets it, so the wizard and the admin Withdrawn tab always agree.
  // There used to be a fallback that inferred a withdrawal from "Go-Live
  // policies accepted but still incomplete and unlisted". That guess fired on
  // profiles that were never withdrawn — a Go Live the server declined stamped
  // the acceptance anyway — showing "you've reopened your profile" to creators
  // sitting in Building profile, where no admin queue could see them.
  const withdrawnEditing = initialProfile.approvalStatus === "WITHDRAWN";

  // A withdrawn profile being edited (and not yet resubmitted this session).
  // Drives the resubmit UX: a single Submit action (no per-step Save, which is
  // misleading since Submit persists every edit anyway).
  const showResubmit = withdrawnEditing && !submitted;

  // An already-live (or admin-edited) profile behaves like a free editor:
  // every step is reachable from the rail, filled steps show as done, and each
  // step is saved on its own instead of walking the onboarding funnel.
  const canEditFreely =
    adminMode || Boolean(initialProfile.completeProfile) || withdrawnEditing;
  // Tracks unsaved edits on the current step so we can warn before navigating.
  const [dirty, setDirty] = useState(false);
  const markDirty = useCallback(() => setDirty(true), []);
  const confirmLeaveIfDirty = useCallback((): boolean => {
    if (!dirty) return true;
    if (typeof window === "undefined") return true;
    return window.confirm(
      "You have unsaved changes on this step. Leave without saving?",
    );
  }, [dirty]);

  // ---- Field state ----
  const [displayName, setDisplayName] = useState(
    () => initialProfile.displayName ?? getInitialCreatorName(user),
  );
  const [gender, setGender] = useState<CreatorGender | "">(
    () => (initialProfile.gender as CreatorGender | undefined) ?? "",
  );
  const [dateOfBirth, setDateOfBirth] = useState(
    () => initialProfile.dateOfBirth?.trim() ?? "",
  );
  const [bio, setBio] = useState(() => initialProfile.bio?.trim() ?? "");
  const [shippingAddress, setShippingAddress] = useState(
    () => initialProfile.shippingAddress?.trim() ?? "",
  );
  // Full E.164 (e.g. +9198…). Legacy national-only values are treated as +91,
  // and a stored value carrying a national trunk prefix (`+9108122064860`) is
  // parsed back to the number it stands for so the field shows the real one.
  const [phone, setPhone] = useState(() => {
    const raw = initialProfile.phone?.trim() ?? "";
    if (!raw) return "";
    const joined = raw.startsWith("+") ? raw : `+91${raw.replace(/\D/g, "")}`;
    return normalizeE164Phone(joined) ?? joined;
  });
  // Phone OTP: verified only when both flags are set (matches admin listed completeness).
  const [phoneVerified, setPhoneVerified] = useState(
    () =>
      Boolean(initialProfile.phoneVerified) &&
      initialProfile.phoneOtpLastStatus === "approved",
  );

  const enabled = adminMode || Boolean(user);
  const profileImage = useCreatorProfileImage({
    mode: "update",
    profileId,
    initialProfile,
  });
  const introVideo = useCreatorIntroVideo({
    mode: "update",
    profileId,
    initialProfile,
  });
  const voiceSample = useCreatorVoiceSample({
    mode: "update",
    profileId,
    initialProfile,
  });
  // Payout details live on their own endpoint and are only reachable by the
  // signed-in creator, so the query stays disabled in admin mode.
  const payout = useCreatorPayoutForm({
    enabled: !adminMode && Boolean(user) && Boolean(initialProfile.isListed),
  });
  const location = useCreatorLocationForm({ initialProfile, adminMode });
  // Stable reference so the step validator does not depend on the whole form.
  const payoutValidate = payout.validate;
  const facets = useCreatorFacetsForm({ initialProfile, enabled });
  const packages = useCreatorPackagesForm({ initialProfile });
  const addOns = useCreatorAddOnsForm({
    initialProfile,
    enabled,
  });

  const myPortfolioQuery = useMyPortfolioVideosQuery({
    enabled: !adminMode && Boolean(user),
    staleTime: 2 * 60_000,
  });
  const adminPortfolioQuery = useAdminPortfolioVideosQuery({
    creatorId: profileId,
    enabled: adminMode,
    staleTime: 2 * 60_000,
  });
  const portfolioQuery = adminMode ? adminPortfolioQuery : myPortfolioQuery;
  const createPortfolioMutation = useCreatePortfolioVideoFlowMutation({
    preventRedirect: true,
  });
  const replacePortfolioMutation = useReplacePortfolioVideoFlowMutation();
  const deletePortfolioMutation = useDeletePortfolioVideoMutation();
  const retryMirrorMutation = useRetryPortfolioMirrorMutation(
    adminMode ? { adminCreatorId: profileId } : undefined,
  );

  // An admin watches a portfolio that is not their own, so they have to join
  // that creator's room to receive its asset updates.
  useAdminPortfolioRealtime(adminMode ? profileId : undefined);

  // An active Instagram connection is required to go live. The connections
  // endpoint returns the signed-in user's own accounts, so only gate on it for
  // creators editing their own profile — admins can't connect on a creator's
  // behalf, and the server enforces the requirement per-creator regardless.
  const socialConnectionsQuery = useSocialConnectionsQuery({
    enabled: !adminMode && Boolean(user),
  });
  // Admins can't read a creator's own /social/connections (that endpoint returns
  // the signed-in user's accounts), so read the creator's REAL Instagram state
  // from the public insights endpoint instead. Previously admin mode hardcoded
  // `instagramConnected = true`, which wrongly counted the Instagram weight in
  // Profile Strength (showing 100% for a creator with no Instagram).
  const adminInstagramInsightsQuery = usePublicInstagramInsightsQuery(
    profileId,
    { enabled: adminMode },
  );
  const instagramConnected = adminMode
    ? Boolean(adminInstagramInsightsQuery.data?.connected)
    : (socialConnectionsQuery.data ?? []).some(
        (connection) =>
          connection.platform === "INSTAGRAM" && connection.status === "ACTIVE",
      );
  const instagramFollowers = adminMode
    ? (adminInstagramInsightsQuery.data?.followers ?? null)
    : ((socialConnectionsQuery.data ?? []).find(
        (connection) =>
          connection.platform === "INSTAGRAM" && connection.status === "ACTIVE",
      )?.followersCount ?? null);

  /**
   * Drives the Instagram option in the add-reel chooser. Admin mode always
   * reports "connected" here — not because a connection exists, but because
   * admin never runs the connect flow (there is no creator to OAuth as), and
   * the connections query above is disabled for admins anyway. Reporting
   * anything else would route the click to onConnectInstagram, which starts
   * the OAuth flow for the *admin's* account and 400s with "Creator profile
   * not found". Sending admin straight to the gallery instead is safe: it
   * reads this creator's real connection status server-side and shows its own
   * "not connected" state correctly if there truly is none.
   */
  const instagramChooserState:
    | "connected"
    | "not_connected"
    | "reconnect_required" = (() => {
    if (adminMode) return "connected";
    const connection = (socialConnectionsQuery.data ?? []).find(
      (c) => c.platform === "INSTAGRAM",
    );
    if (!connection) return "not_connected";
    return connection.status === "ACTIVE" ? "connected" : "reconnect_required";
  })();

  const [connectingInstagram, setConnectingInstagram] = useState(false);
  const startInstagramConnect = useCallback(async () => {
    setConnectingInstagram(true);
    try {
      // Come back to this page, not settings, so the creator keeps their place.
      const url = await getInstagramConnectUrl(
        `${window.location.pathname}${window.location.search}`,
      );
      window.location.href = url;
    } catch {
      toast.error("Could not start the Instagram connection");
      setConnectingInstagram(false);
    }
  }, []);

  const selectedLanguages = facets.selectedLanguages;
  // "Open to" opt-ins are stored as restrictions. Only surface values that are
  // still part of the current catalog — legacy/stale rows on existing creators
  // would otherwise inflate the count and be re-saved on the next update.
  const [selectedRestrictions, setSelectedRestrictions] = useState<string[]>(
    () =>
      (initialProfile.restrictions ?? [])
        .map((row) => row.restriction)
        .filter((name) =>
          (OPEN_TO_OPTIONS as readonly string[]).includes(name),
        ),
  );
  const toggleRestriction = useCallback((name: string) => {
    setSelectedRestrictions((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name],
    );
  }, []);
  const setAllRestrictions = useCallback((selected: boolean) => {
    setSelectedRestrictions(selected ? [...OPEN_TO_OPTIONS] : []);
  }, []);
  const [languageConfirmed, setLanguageConfirmed] = useState<boolean>(
    () => (initialProfile.profileLanguages ?? []).length > 0,
  );
  const [introConfirmed, setIntroConfirmed] = useState<boolean>(() =>
    Boolean(introVideo.introVideoPreviewUrl),
  );
  const [packageDefaultsConfirmed, setPackageDefaultsConfirmed] = useState(
    () => Boolean(initialProfile.completeProfile) || adminMode,
  );
  const [portfolioConfirmed, setPortfolioConfirmed] = useState(
    () => Boolean(initialProfile.completeProfile) || adminMode,
  );
  const [addonsReviewed, setAddonsReviewed] = useState(
    () => Boolean(initialProfile.completeProfile) || adminMode,
  );
  const markAddonsReviewed = useCallback(() => setAddonsReviewed(true), []);
  // Policy acceptance reflects the creator's OWN persisted consent
  // (acceptedGoLivePolicies, set server-side on Go Live). It must not be
  // inferred from completeProfile or forced true in admin mode — an admin
  // viewing a creator who never accepted would otherwise see the boxes ticked,
  // falsely implying consent.
  const [goLivePolicies, setGoLivePolicies] =
    useState<GoLivePolicyAcceptanceState>(() =>
      createEmptyGoLivePolicyAcceptance(
        Boolean(initialProfile.acceptedGoLivePolicies),
      ),
    );
  const [packageErrors, setPackageErrors] = useState<{
    priceAmount?: string;
    deliveryDays?: string;
    videoLengthSeconds?: string;
  }>({});

  // ---- Portfolio drawer ----
  const [pfDrawerOpen, setPfDrawerOpen] = useState(false);
  // "Add reel" now asks where the video is coming from before opening either
  // the file drawer or the Instagram gallery.
  const [pfSourceOpen, setPfSourceOpen] = useState(false);
  const [pfGalleryOpen, setPfGalleryOpen] = useState(false);
  const [pfEditingVideo, setPfEditingVideo] =
    useState<PortfolioVideoApi | null>(null);
  const pfVideoInputRef = useRef<HTMLInputElement | null>(null);
  const pfThumbInputRef = useRef<HTMLInputElement | null>(null);
  const [pfPendingVideoFile, setPfPendingVideoFile] = useState<File | null>(
    null,
  );
  const [pfPendingThumbFile, setPfPendingThumbFile] = useState<File | null>(
    null,
  );

  const openPortfolioDrawer = useCallback((video: PortfolioVideoApi | null) => {
    setPfEditingVideo(video);
    setPfPendingVideoFile(null);
    setPfPendingThumbFile(null);
    setPfDrawerOpen(true);
  }, []);

  const selectedLanguageCount = selectedLanguages.length;

  // ---- Save mutation ----
  const pendingActionRef = useRef<{
    completeId: WizardStepId;
    nextIndex: number;
    goLive?: boolean;
  } | null>(null);
  const submitMutation = useSubmitCreatorProfileMutation({
    mode: "update",
    profileId,
    adminMode,
    onSuccess: (result) => {
      // Re-seed facet state from the saved profile so an "Other" value that the
      // server just turned into a real catalog option shows as that option
      // (not "Other") — and drop the now-stale "we'll add on save" notices.
      if (result.status === "updated" && result.profile) {
        facets.resetFromProfile(result.profile);
        setOtherNotices({});
      }
      const action = pendingActionRef.current;
      pendingActionRef.current = null;
      if (!action) return;
      setCompleted((prev) => new Set(prev).add(action.completeId));
      setDirty(false);
      if (action.goLive) setSubmitted(true);
      setActiveIndex(action.nextIndex);
      if (typeof window !== "undefined")
        window.scrollTo({ top: 0, behavior: "smooth" });
    },
  });
  const pending = submitMutation.isPending;

  // "Awaiting review" = submitted but not yet approved/rejected. In these two
  // states (Self complete, or Awaiting review) the profile is locked: Submit is
  // disabled and the only action is Withdraw. Derived from the live profile so
  // it stays correct across refresh and in both the creator and admin views.
  const awaitingReview =
    !initialProfile.isListed &&
    Boolean(initialProfile.completeProfile) &&
    (initialProfile.approvalStatus === "SELF_COMPLETED" ||
      initialProfile.approvalStatus === "PENDING");

  // While awaiting review every field is read-only — the profile is locked until
  // the creator explicitly Withdraws. `pending` also disables during a save.
  const fieldsDisabled = pending || awaitingReview;

  const withdrawMutation = useWithdrawCreatorProfileMutation({
    profileId,
    adminMode,
    onSuccess: () => {
      // Back to Building: let the freshly-reloaded profile drive the wizard.
      setSubmitted(false);
      if (typeof window !== "undefined")
        window.scrollTo({ top: 0, behavior: "smooth" });
    },
  });
  const withdrawing = withdrawMutation.isPending;

  const handleWithdraw = useCallback(() => {
    if (withdrawing) return;
    if (typeof window !== "undefined") {
      const ok = window.confirm(
        "Withdraw your profile for editing? It will leave the review queue and you'll need to resubmit once you're done.",
      );
      if (!ok) return;
    }
    withdrawMutation.mutate();
  }, [withdrawMutation, withdrawing]);

  // ---- AI bio generation ----
  const generateBioMutation = useGenerateCreatorBioMutation();
  const [showBioAiNotice, setShowBioAiNotice] = useState(false);

  // ---- AI "Other" facet resolution ----
  type NonLangDim = Exclude<CreatorFacetDimension, "LANGUAGE">;
  const resolveOtherMutation = useResolveFacetOtherMutation();
  const [resolvingOtherDim, setResolvingOtherDim] = useState<NonLangDim | null>(
    null,
  );
  const [otherNotices, setOtherNotices] = useState<OtherNotices>({});

  const applyOtherResult = useCallback(
    async (dimension: NonLangDim, res: ResolveFacetOtherResponse) => {
      const selectCanonical = (slug: string) => {
        if (dimension === "CONTENT_CATEGORY") {
          if (facets.primaryNiche === "other") {
            facets.setPrimaryNiche(slug);
          } else {
            facets.removeFacetSlug("CONTENT_CATEGORY", "other");
            facets.toggleSecondaryNiche(slug);
          }
        } else {
          facets.selectSingleFacet(dimension, slug);
        }
        facets.setCustomFacetLabel(dimension, "");
      };

      if (res.action === "match" && res.option) {
        // Existing option — swap the "Other" selection for the real one now.
        selectCanonical(res.option.slug);
        markDirty();
        setOtherNotices((n) => ({
          ...n,
          [dimension]: { type: "info", message: res.message ?? "" },
        }));
      } else if (res.action === "new") {
        // Valid new value: keep "Other" selected and store the normalized label.
        // The catalog option is created server-side only when the creator saves.
        if (res.label) facets.setCustomFacetLabel(dimension, res.label);
        markDirty();
        setOtherNotices((n) => ({
          ...n,
          [dimension]: { type: "info", message: res.message ?? "" },
        }));
      } else if (res.action === "rejected") {
        facets.removeFacetSlug(dimension, "other");
        facets.setCustomFacetLabel(dimension, "");
        markDirty();
        setOtherNotices((n) => ({
          ...n,
          [dimension]: {
            type: "warning",
            message: res.message ?? "That entry can't be used.",
          },
        }));
      } else {
        // kept — the typed value stays as private custom text.
        setOtherNotices((n) => {
          const next = { ...n };
          delete next[dimension];
          return next;
        });
      }
    },
    [facets, markDirty],
  );

  const handleCommitOther = useCallback(
    async (dimension: NonLangDim) => {
      const text = (facets.customFacetLabels[dimension] ?? "").trim();
      if (text.length < 2 || resolvingOtherDim) return;
      setResolvingOtherDim(dimension);
      try {
        const res = await resolveOtherMutation.mutateAsync({ dimension, text });
        await applyOtherResult(dimension, res);
      } catch {
        // network/500 — leave the custom text as-is (kept behavior)
      } finally {
        setResolvingOtherDim(null);
      }
    },
    [facets, resolvingOtherDim, resolveOtherMutation, applyOtherResult],
  );

  const dismissOtherNotice = useCallback((dimension: NonLangDim) => {
    setOtherNotices((n) => {
      const next = { ...n };
      delete next[dimension];
      return next;
    });
  }, []);

  const facetLabelsFor = useCallback(
    (
      dimension:
        | "CONTENT_CATEGORY"
        | "CREATOR_TYPE"
        | "OCCUPATION"
        | "LANGUAGE",
    ) => {
      const options = facets.facetOptionsByDimension[dimension] ?? [];
      const bySlug = new Map(options.map((o) => [o.slug, o.label]));
      const slugs =
        dimension === "LANGUAGE"
          ? selectedLanguages
          : (facets.selectedFacets[dimension] ?? []);
      return slugs.map((slug) => bySlug.get(slug) ?? slug);
    },
    [facets.facetOptionsByDimension, facets.selectedFacets, selectedLanguages],
  );

  const canGenerateBio =
    (facets.selectedFacets.CONTENT_CATEGORY?.length ?? 0) > 0;

  const handleGenerateBio = useCallback(async () => {
    if (!canGenerateBio || generateBioMutation.isPending) return;
    try {
      const generated = await generateBioMutation.mutateAsync({
        niches: facetLabelsFor("CONTENT_CATEGORY"),
        creatorTypes: facetLabelsFor("CREATOR_TYPE"),
        occupations: facetLabelsFor("OCCUPATION"),
        languages: facetLabelsFor("LANGUAGE"),
        gender: gender || undefined,
        city: location.city.trim() || undefined,
        country: location.countryName || undefined,
        dateOfBirth: dateOfBirth || undefined,
      });
      setBio(generated.slice(0, BIO_MAX_CHARS));
      setShowBioAiNotice(true);
      markDirty();
    } catch {
      // toast handled in the mutation hook
    }
  }, [
    canGenerateBio,
    generateBioMutation,
    facetLabelsFor,
    gender,
    location.city,
    location.countryName,
    dateOfBirth,
    markDirty,
  ]);

  const steps = useMemo(
    () => visibleWizardSteps(Boolean(initialProfile.isListed)),
    [initialProfile.isListed],
  );
  /**
   * Steps shown in the stepper. Go Live is a destination, not a step the
   * creator works through — completing Review submits the profile and lands
   * them there — so it is kept navigable in `steps` but hidden from the rail,
   * the progress segments and the step counter.
   *
   * Go Live is last in `steps`, so filtering it leaves every remaining index
   * aligned with `steps` and `goToStep` keeps working unchanged.
   */
  const navSteps = useMemo(
    () => steps.filter((step) => step.id !== "go-live"),
    [steps],
  );

  const stepIndex = useMemo(() => {
    const map = {} as Record<WizardStepId, number>;
    steps.forEach((step, index) => {
      map[step.id] = index;
    });
    return map;
  }, [steps]);

  const activeStep = steps[Math.min(activeIndex, steps.length - 1)];
  const ActiveIcon = activeStep.icon;

  // ---- Derived ----
  const languageLabelBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of facets.facetOptionsByDimension.LANGUAGE ?? [])
      map.set(opt.slug, opt.label);
    return map;
  }, [facets.facetOptionsByDimension.LANGUAGE]);

  const publicPortfolioCount = useMemo(
    () =>
      (portfolioQuery.data ?? []).filter((v) => v.visibilityStatus === "public")
        .length,
    [portfolioQuery.data],
  );

  const selectedFacets = facets.selectedFacets;
  const facetCount = useCallback(
    (dimension: string) =>
      (selectedFacets[dimension as keyof typeof selectedFacets] ?? []).length,
    [selectedFacets],
  );

  // An "Other" chip is selected but its custom text is still blank.
  const identityHasBlankOther = useMemo(() => {
    const dims = [
      "CONTENT_CATEGORY",
      "CREATOR_TYPE",
      "OCCUPATION",
      "APPEARANCE",
    ] as const;
    return dims.some((dim) => {
      const slugs = facets.selectedFacets[dim] ?? [];
      return (
        slugs.includes("other") && !(facets.customFacetLabels[dim] ?? "").trim()
      );
    });
  }, [facets.selectedFacets, facets.customFacetLabels]);

  const identityComplete =
    Boolean(facets.primaryNiche) &&
    facets.secondaryNiches.length >= REQUIRED_SECONDARY_NICHES &&
    facetCount("CREATOR_TYPE") > 0 &&
    facetCount("OCCUPATION") > 0 &&
    facetCount("APPEARANCE") > 0 &&
    !identityHasBlankOther;

  const goLiveSnapshot = useMemo<GoLiveSnapshot>(() => {
    const selectedFacetDimensions = Object.entries(facets.selectedFacets)
      .filter(([, values]) => Array.isArray(values) && values.length > 0)
      .map(([dimension]) => dimension);
    const pkg = packages.packageDraft;
    const hasPackage =
      pkg.priceAmount.trim() !== "" &&
      Number(pkg.videoLengthSeconds) > 0 &&
      Number(pkg.deliveryDays) > 0;
    return {
      hasPhoto: Boolean(profileImage.profileImagePreviewUrl),
      displayName,
      contactEmail,
      bio,
      countryName: location.countryName ?? "",
      stateName: location.stateName ?? "",
      city: location.city ?? "",
      gender,
      dateOfBirth,
      shippingAddress: shippingAddress,
      selectedFacetDimensions,
      nichePrimaryCount: facets.primaryNiche ? 1 : 0,
      nicheSecondaryCount: facets.secondaryNiches.length,
      restrictionCount: selectedRestrictions.length,
      languageCount: selectedLanguageCount,
      hasPackage,
      mandatoryAddOnsPriced: addOns.mandatoryAddOnsPriced,
      packageDefaultsConfirmed,
      publicVideoCount: publicPortfolioCount,
      policiesAccepted: areAllGoLivePoliciesAccepted(goLivePolicies),
      instagramConnected,
      // A just-recorded take counts: it is already in S3, and the step save
      // that follows carries its key.
      hasVoiceSample: Boolean(
        voiceSample.pendingVoiceSampleKey || initialProfile.voiceSampleUrl,
      ),
    };
  }, [
    facets.selectedFacets,
    facets.primaryNiche,
    facets.secondaryNiches,
    selectedRestrictions,
    packages.packageDraft,
    addOns.mandatoryAddOnsPriced,
    packageDefaultsConfirmed,
    profileImage.profileImagePreviewUrl,
    displayName,
    contactEmail,
    bio,
    location.countryName,
    location.stateName,
    location.city,
    gender,
    dateOfBirth,
    shippingAddress,
    selectedLanguageCount,
    publicPortfolioCount,
    goLivePolicies,
    instagramConnected,
    voiceSample.pendingVoiceSampleKey,
    initialProfile.voiceSampleUrl,
  ]);

  /**
   * Whether the Portfolio step's voice sample requirement is met: a clip saved
   * on the profile, or a fresh take already uploaded and waiting for this
   * step's save to attach it.
   */
  const hasSavedOrPendingVoiceSample = Boolean(
    voiceSample.pendingVoiceSampleKey || initialProfile.voiceSampleUrl,
  );

  const goLiveMissing = useMemo(
    () => computeGoLiveMissing(goLiveSnapshot),
    [goLiveSnapshot],
  );

  // Profile Strength is derived from the same go-live snapshot as the checklist,
  // so a pre-listing profile reads 100% only when there are zero go-live items
  // left. Payout details and the intro video are the two items beyond go-live:
  // they split the final few percent once the creator is listed (a listed
  // profile with neither reads 96%), and are excluded before listing.
  const strength = useMemo(
    () =>
      computeProfileStrength(goLiveSnapshot, {
        listed: Boolean(initialProfile.isListed),
        hasIntroVideo: Boolean(introVideo.introVideoPreviewUrl),
        // Admins can't read a creator's payout details, so don't dock them for
        // it in the admin view — only a creator sees this part of the score.
        hasPayoutDetails: adminMode ? true : payout.configured,
      }),
    [
      goLiveSnapshot,
      initialProfile.isListed,
      introVideo.introVideoPreviewUrl,
      adminMode,
      payout.configured,
    ],
  );

  // Whether a step's requirements are already met by the current data. Drives
  // the rail check-marks so a filled/live profile shows its progress on load,
  // not only after clicking through each step this session.
  const stepFilled = useCallback(
    (id: WizardStepId): boolean => {
      switch (id) {
        case "about":
          return (
            displayName.trim().length > 0 &&
            Boolean(dateOfBirth) &&
            Boolean(gender) &&
            instagramConnected
          );
        case "base":
          return (
            location.city.trim().length > 0 &&
            shippingAddress.trim().length > 0 &&
            selectedLanguageCount > 0 &&
            languageConfirmed
          );
        case "identity":
          return identityComplete;
        case "pricing":
          return (
            validatePackagePrice(packages.packageDraft.priceAmount) ===
              undefined && addOns.mandatoryAddOnsPriced
          );
        case "portfolio":
          return (
            publicPortfolioCount >= MIN_PORTFOLIO_VIDEOS &&
            bio.trim().length >= BIO_MIN_CHARS &&
            hasSavedOrPendingVoiceSample &&
            portfolioConfirmed
          );
        case "intro-video":
          return Boolean(introVideo.introVideoPreviewUrl);
        case "payouts":
          // Admin mode never loads the creator's payout details up front (they
          // sit behind a reveal), so there is nothing to tick off against —
          // showing the step as unfinished would read as "creator has none".
          return adminMode || payout.configured;
        case "review":
          return goLiveMissing.length === 0;
        case "go-live":
          return submitted || Boolean(initialProfile.completeProfile);
        default:
          return false;
      }
    },
    [
      displayName,
      dateOfBirth,
      gender,
      location.city,
      shippingAddress,
      selectedLanguageCount,
      instagramConnected,
      languageConfirmed,
      identityComplete,
      packages.packageDraft.priceAmount,
      addOns.mandatoryAddOnsPriced,
      publicPortfolioCount,
      portfolioConfirmed,
      hasSavedOrPendingVoiceSample,
      bio,
      introVideo.introVideoPreviewUrl,
      payout.configured,
      adminMode,
      goLiveMissing,
      submitted,
      initialProfile.completeProfile,
    ],
  );

  // ---- Payload + persistence ----
  const buildPayload = useCallback(
    (includePackages: boolean): UpdateCreatorProfilePayload | null => {
      const facetSelections: CreatorFacetSelectionPayload[] = [];
      for (const section of facetSections) {
        const slugs = facets.selectedFacets[section.dimension] ?? [];
        const customLabel = facets.customFacetLabels[section.dimension]?.trim();
        slugs.forEach((slug, index) => {
          facetSelections.push({
            dimension: section.dimension,
            slug,
            // CONTENT_CATEGORY is ordered: index 0 = primary, rest = secondary.
            ...(section.dimension === "CONTENT_CATEGORY"
              ? { rank: index }
              : {}),
            ...(slug === "other" && customLabel ? { customLabel } : {}),
          });
        });
      }
      const profileLanguages: CreatorProfileLanguagePayload[] =
        selectedLanguages.map((slug) => ({ slug }));

      const payload: UpdateCreatorProfilePayload = {
        displayName: displayName.trim(),
        gender: gender || undefined,
        dateOfBirth: dateOfBirth || undefined,
        countryName: location.countryName || undefined,
        stateName: location.stateName || undefined,
        city: location.city.trim() || undefined,
        bio: bio.trim() || undefined,
        shippingAddress: shippingAddress.trim() || undefined,
        contactEmail: contactEmail || undefined,
        facetSelections,
        profileLanguages,
        restrictions: selectedRestrictions,
        ...(phone
          ? {
              phone: (() => {
                const joined = phone.startsWith("+")
                  ? phone
                  : `+91${phone.replace(/\D/g, "")}`;
                // The server parses and canonicalizes too; doing it here keeps
                // the value we send identical to the value it stores.
                return normalizeE164Phone(joined) ?? joined;
              })(),
            }
          : {}),
        ...(profileImage.profileImageRemoved
          ? { profileImageKey: "" }
          : profileImage.pendingProfileImageKey
            ? { profileImageKey: profileImage.pendingProfileImageKey }
            : {}),
        ...(introVideo.pendingIntroVideoKey
          ? { introVideoKey: introVideo.pendingIntroVideoKey }
          : introVideo.introVideoRemoved
            ? { introVideoKey: "" }
            : {}),
        // Only sent when there is a NEW take. The script id and duration
        // travel with the key because the server stamps all three together —
        // they describe that recording, not the profile.
        ...(voiceSample.pendingVoiceSampleKey
          ? {
              voiceSampleKey: voiceSample.pendingVoiceSampleKey,
              voiceSampleScriptId: voiceSample.scriptId,
              ...(voiceSample.durationSeconds
                ? { voiceSampleDurationSeconds: voiceSample.durationSeconds }
                : {}),
            }
          : {}),
      };

      if (includePackages) {
        const builtPackages = packages.buildPackages();
        const builtAddOns = addOns.buildAddOns();
        if (!builtPackages || !builtAddOns) return null;
        payload.packages = builtPackages;
        payload.addOns = builtAddOns;
      }
      return payload;
    },
    [
      facets.selectedFacets,
      facets.customFacetLabels,
      selectedLanguages,
      selectedRestrictions,
      displayName,
      gender,
      dateOfBirth,
      location.countryName,
      location.stateName,
      location.city,
      bio,
      shippingAddress,
      contactEmail,
      adminMode,
      phone,
      profileImage.profileImageRemoved,
      profileImage.pendingProfileImageKey,
      introVideo.pendingIntroVideoKey,
      introVideo.introVideoRemoved,
      voiceSample.pendingVoiceSampleKey,
      voiceSample.scriptId,
      voiceSample.durationSeconds,
      packages,
      addOns,
    ],
  );

  // ---- Per-step validation ----
  const validateStep = useCallback(
    (id: WizardStepId): string[] => {
      const missing: string[] = [];
      if (id === "about") {
        if (!profileImage.profileImagePreviewUrl)
          missing.push("a profile photo");
        if (!displayName.trim()) missing.push("your full name");
        if (!contactEmail.trim()) missing.push("your contact email");
        else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail.trim()))
          missing.push("a valid contact email");
        if (!dateOfBirth) missing.push("date of birth");
        if (!gender) missing.push("gender");
        if (!adminMode && !phoneVerified)
          missing.push("a verified phone number");
        // Admins edit the number directly with no OTP round trip, so nothing
        // else would catch a malformed one before the save is rejected.
        if (adminMode && phone.trim() && !isValidE164Phone(phone.trim()))
          missing.push("a valid phone number");
        if (!instagramConnected) missing.push("an Instagram connection");
      } else if (id === "base") {
        if (!location.city.trim()) missing.push("city");
        if (!shippingAddress.trim()) missing.push("your shipping address");
        if (selectedLanguageCount === 0) missing.push("at least one language");
        if (selectedLanguageCount > 0 && !languageConfirmed)
          missing.push("the language confirmation");
      } else if (id === "identity") {
        if (!facets.primaryNiche) missing.push("your primary niche");
        if (facets.secondaryNiches.length < REQUIRED_SECONDARY_NICHES)
          missing.push(`${REQUIRED_SECONDARY_NICHES} secondary niches`);
        if (facetCount("CREATOR_TYPE") === 0) missing.push("your creator type");
        if (facetCount("OCCUPATION") === 0) missing.push("your occupation");
        if (facetCount("APPEARANCE") === 0) missing.push("your appearance");
        if (identityHasBlankOther)
          missing.push('a value for your "Other" selection');
      } else if (id === "portfolio") {
        if (bio.trim().length < BIO_MIN_CHARS)
          missing.push(`a bio of at least ${BIO_MIN_CHARS} characters`);
        // The recording is uploaded the moment it is captured, so "still
        // uploading" is a real state the creator can try to save through.
        if (voiceSample.uploadingVoiceSample)
          missing.push("your voice sample to finish uploading");
        else if (!hasSavedOrPendingVoiceSample)
          missing.push("a recording of your voice");
        if (!portfolioConfirmed)
          missing.push("the portfolio video confirmation");
      } else if (id === "intro-video") {
        // The intro video is optional — a creator can save this step without
        // one. Only ask for the confirmation once a video has been added.
        if (introVideo.introVideoPreviewUrl && !introConfirmed)
          missing.push("the intro video confirmation");
      } else if (id === "payouts") {
        // Required once listed: a creator with no bank/UPI on file cannot be
        // paid. Already-saved details satisfy it without retyping anything.
        // Admins only read this step, so there is nothing to ask them for.
        if (!adminMode) missing.push(...payoutValidate());
      } else if (id === "pricing") {
        const priceErr = validatePackagePrice(
          packages.packageDraft.priceAmount,
        );
        if (priceErr) missing.push("a valid starting price");
        if (!packageDefaultsConfirmed)
          missing.push("confirmation of the package defaults");
        if (!addOns.mandatoryAddOnsPriced)
          missing.push("prices for the required add-ons");
      }
      return missing;
    },
    [
      profileImage.profileImagePreviewUrl,
      displayName,
      contactEmail,
      dateOfBirth,
      phone,
      gender,
      adminMode,
      phoneVerified,
      location.city,
      shippingAddress,
      selectedLanguageCount,
      languageConfirmed,
      instagramConnected,
      facetCount,
      facets.primaryNiche,
      facets.secondaryNiches,
      identityHasBlankOther,
      bio,
      hasSavedOrPendingVoiceSample,
      voiceSample.uploadingVoiceSample,
      portfolioConfirmed,
      introVideo.introVideoPreviewUrl,
      introConfirmed,
      payoutValidate,
      packageDefaultsConfirmed,
      packages.packageDraft.priceAmount,
      addOns.mandatoryAddOnsPriced,
    ],
  );

  const isEighteenPlus = useMemo(() => {
    if (!dateOfBirth) return true;
    const dob = new Date(dateOfBirth);
    if (Number.isNaN(dob.getTime())) return true;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 18);
    return dob <= cutoff;
  }, [dateOfBirth]);

  // Structured per-field errors for inline banners — only active after the
  // user first pressed "Continue" on that step.
  const stepErrors = useMemo(() => {
    const tried = triedContinue;
    return {
      about: tried.about
        ? {
            photo: !profileImage.profileImagePreviewUrl
              ? "Upload a profile photo — brands need to see you."
              : undefined,
            displayName: !displayName.trim()
              ? "Please enter your full name."
              : undefined,
            dateOfBirth: !dateOfBirth
              ? "Please add your date of birth."
              : !isEighteenPlus
                ? "Creators must be at least 18 years old."
                : undefined,
            gender: !gender ? "Please select your gender." : undefined,
            phone:
              !adminMode && !phoneVerified
                ? "Verify your mobile number with OTP to continue."
                : adminMode && phone.trim() && !isValidE164Phone(phone.trim())
                  ? "Enter a valid phone number, starting with the country code."
                  : undefined,
            instagram: !instagramConnected
              ? "Connect your Instagram account to continue."
              : undefined,
          }
        : {},
      base: tried.base
        ? {
            city: !location.city.trim()
              ? "Please select your city."
              : undefined,
            shippingAddress: !shippingAddress.trim()
              ? "Add your shipping address so brands can send products to you."
              : undefined,
            language:
              selectedLanguageCount === 0
                ? "Add at least one language."
                : undefined,
            languageConfirmed:
              selectedLanguageCount > 0 && !languageConfirmed
                ? "Please confirm your languages."
                : undefined,
          }
        : {},
      identity: tried.identity
        ? {
            primaryNiche: !facets.primaryNiche
              ? "Choose your primary niche."
              : undefined,
            secondaryNiches:
              facets.secondaryNiches.length < REQUIRED_SECONDARY_NICHES
                ? `Pick ${REQUIRED_SECONDARY_NICHES} secondary niches.`
                : undefined,
            creatorType:
              facetCount("CREATOR_TYPE") === 0
                ? "Select your creator type."
                : undefined,
            occupation:
              facetCount("OCCUPATION") === 0
                ? "Select your occupation."
                : undefined,
            appearance:
              facetCount("APPEARANCE") === 0
                ? "Select your appearance."
                : undefined,
            blankOther: identityHasBlankOther
              ? 'Fill in your "Other" selection.'
              : undefined,
          }
        : {},
      portfolio: tried.portfolio
        ? {
            bio:
              bio.trim().length < BIO_MIN_CHARS
                ? `Your bio needs at least ${BIO_MIN_CHARS} characters (${bio.trim().length} so far).`
                : undefined,
            confirmed: !portfolioConfirmed
              ? "Confirm your portfolio videos meet the requirements."
              : undefined,
            voiceSample: voiceSample.uploadingVoiceSample
              ? "Your recording is still uploading — give it a moment."
              : !hasSavedOrPendingVoiceSample
                ? "Record yourself reading one of the scripts above."
                : undefined,
          }
        : {},
      "intro-video": tried["intro-video"]
        ? {
            // The intro video itself is optional; only the confirmation is
            // required once a video has actually been added.
            confirmed:
              introVideo.introVideoPreviewUrl && !introConfirmed
                ? "Confirm your video meets the requirements."
                : undefined,
          }
        : {},
      payouts: tried.payouts ? payout.fieldErrors : {},
      pricing: tried.pricing
        ? {
            deliveryDays: (() => {
              const d = Number(packages.packageDraft.deliveryDays);
              if (
                !packages.packageDraft.deliveryDays ||
                !Number.isInteger(d) ||
                d < PACKAGE_MIN_DELIVERY_DAYS ||
                d > PACKAGE_MAX_DELIVERY_DAYS
              )
                return `Delivery must be between ${PACKAGE_MIN_DELIVERY_DAYS} and ${PACKAGE_MAX_DELIVERY_DAYS} days.`;
              return undefined;
            })(),
            defaultsConfirmed: !packageDefaultsConfirmed
              ? "Confirm you can deliver the package defaults."
              : undefined,
            addOnPrices: !addOns.mandatoryAddOnsPriced
              ? "Enter prices for the required add-ons."
              : undefined,
          }
        : {},
    };
  }, [
    triedContinue,
    profileImage.profileImagePreviewUrl,
    displayName,
    dateOfBirth,
    isEighteenPlus,
    gender,
    adminMode,
    phone,
    phoneVerified,
    location.city,
    shippingAddress,
    selectedLanguageCount,
    languageConfirmed,
    instagramConnected,
    facets.primaryNiche,
    facets.secondaryNiches,
    facetCount,
    identityHasBlankOther,
    bio,
    portfolioConfirmed,
    hasSavedOrPendingVoiceSample,
    voiceSample.uploadingVoiceSample,
    introVideo.introVideoPreviewUrl,
    introConfirmed,
    payout.fieldErrors,
    packages.packageDraft.deliveryDays,
    packageDefaultsConfirmed,
    addOns.mandatoryAddOnsPriced,
  ]);

  const persist = useCallback(
    (opts: {
      completeId: WizardStepId;
      nextIndex: number;
      includePackages?: boolean;
      goLive?: boolean;
    }) => {
      if (awaitingReview) {
        toast.error("Withdraw your profile first to make changes.");
        return;
      }
      if (
        introVideo.uploadingIntroVideo ||
        profileImage.uploadingProfileImage
      ) {
        toast.error("Hang on — an upload is still finishing.");
        return;
      }
      const payload = buildPayload(
        Boolean(opts.includePackages) || Boolean(opts.goLive),
      );
      if (!payload) {
        toast.error("Check your pricing details before continuing.");
        return;
      }
      pendingActionRef.current = {
        completeId: opts.completeId,
        nextIndex: opts.nextIndex,
        goLive: opts.goLive,
      };
      submitMutation.mutate({
        payload: opts.goLive
          ? { ...payload, goLive: true, acceptedGoLivePolicies: true }
          : payload,
      });
    },
    [
      awaitingReview,
      buildPayload,
      introVideo.uploadingIntroVideo,
      profileImage.uploadingProfileImage,
      submitMutation,
    ],
  );

  /**
   * The Payouts step does not go through `persist`: payout details are written
   * by their own endpoint (bank/UPI never touch the profile payload), so this
   * saves them and then advances exactly like a persisted step would. When
   * nothing was retyped and details are already on file there is nothing to
   * send, so it just moves on.
   */
  const savePayoutStep = useCallback(() => {
    if (adminMode) {
      setActiveIndex((idx) => Math.min(idx + 1, steps.length - 1));
      return;
    }
    const missing = validateStep("payouts");
    if (missing.length > 0) {
      setTriedContinue((prev) => ({ ...prev, payouts: true }));
      toast.error(`Almost there — add ${missing.join(", ")}.`);
      return;
    }
    const advance = () => {
      setCompleted((prev) => new Set(prev).add("payouts"));
      setDirty(false);
      setActiveIndex((idx) => Math.min(idx + 1, steps.length - 1));
      if (typeof window !== "undefined")
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const payload = payout.buildPayload();
    if (!payload) {
      advance();
      return;
    }
    payout.save(payload, advance);
  }, [adminMode, validateStep, payout, steps.length]);

  const handleContinue = useCallback(() => {
    const id = activeStep.id;
    if (id === "go-live") {
      onExit?.();
      return;
    }

    const missing = validateStep(id);
    if (missing.length > 0) {
      setTriedContinue((prev) => ({ ...prev, [id]: true }));
      toast.error(`Almost there — add ${missing.join(", ")}.`);
      return;
    }
    if (id === "about" && !isEighteenPlus) {
      toast.error("Creators must be at least 18 years old.");
      return;
    }

    if (id === "review") {
      if (goLiveMissing.length > 0) {
        toast.error(`Still needed to go live: ${goLiveMissing.join(", ")}.`);
        return;
      }
      persist({
        completeId: "review",
        nextIndex: stepIndex["go-live"],
        includePackages: true,
        goLive: true,
      });
      return;
    }

    persist({
      completeId: id,
      nextIndex: Math.min(activeIndex + 1, steps.length - 1),
      includePackages: id === "pricing",
    });
  }, [
    activeStep.id,
    validateStep,
    isEighteenPlus,
    goLiveMissing,
    persist,
    activeIndex,
    onExit,
    steps.length,
    stepIndex,
  ]);

  // Edit mode: save the current step, then advance to the next one (clamped to
  // the last step, so saving the final step just stays put).
  const saveCurrentStep = useCallback(() => {
    const id = activeStep.id;
    const missing = validateStep(id);
    if (missing.length > 0) {
      setTriedContinue((prev) => ({ ...prev, [id]: true }));
      toast.error(`Almost there — add ${missing.join(", ")}.`);
      return;
    }
    if (id === "about" && !isEighteenPlus) {
      toast.error("Creators must be at least 18 years old.");
      return;
    }
    persist({
      completeId: id,
      nextIndex: Math.min(activeIndex + 1, steps.length - 1),
      includePackages: id === "pricing",
    });
  }, [
    activeStep.id,
    validateStep,
    isEighteenPlus,
    persist,
    activeIndex,
    steps.length,
  ]);

  // Submit (go live) from anywhere — the resubmit action for a withdrawn
  // profile. Persists all current edits and submits. If something required is
  // still missing, it jumps to Review so the creator can see the checklist.
  const submitForReview = useCallback(() => {
    if (goLiveMissing.length > 0) {
      toast.error(`Still needed to submit: ${goLiveMissing.join(", ")}.`);
      setActiveIndex(stepIndex.review);
      return;
    }
    persist({
      completeId: "review",
      nextIndex: stepIndex["go-live"],
      includePackages: true,
      goLive: true,
    });
  }, [goLiveMissing, persist, stepIndex]);

  // The primary footer button: in edit mode the editable steps save in place;
  // review/go-live keep their submit/exit behavior, and onboarding keeps its
  // save-and-advance flow.
  const onPrimaryAction = useCallback(() => {
    // Payouts save through their own endpoint, never the profile payload.
    if (activeStep.id === "payouts") {
      savePayoutStep();
      return;
    }
    // A withdrawn profile submits from wherever the creator is. The header
    // Submit button is hidden below 960px — the mobile stepper replaces that
    // whole bar — so the footer is the only action a phone can reach, and
    // without this it offered "Save changes": the one thing the resubmit flow
    // deliberately does not do, while the banner above told them to click a
    // Submit button that was not on the screen.
    if (showResubmit) {
      submitForReview();
      return;
    }
    if (
      canEditFreely &&
      activeStep.id !== "review" &&
      activeStep.id !== "go-live"
    ) {
      saveCurrentStep();
      return;
    }
    handleContinue();
  }, [
    showResubmit,
    submitForReview,
    canEditFreely,
    activeStep.id,
    savePayoutStep,
    saveCurrentStep,
    handleContinue,
  ]);

  const handleBack = useCallback(() => {
    const leavingWizard = activeIndex === 0;
    // A resubmitting profile has no per-step save; edits are kept in memory
    // across steps and persisted on Submit, so only warn when actually leaving
    // the wizard (where unsaved edits would be lost), not on step-to-step moves.
    if ((!showResubmit || leavingWizard) && !confirmLeaveIfDirty()) return;
    setDirty(false);
    if (leavingWizard) onExit?.();
    else setActiveIndex((idx) => Math.max(0, idx - 1));
  }, [confirmLeaveIfDirty, activeIndex, onExit, showResubmit]);

  const goToStep = useCallback(
    (index: number) => {
      const target = steps[index];
      if (!target || index === activeIndex) return;
      const reachable =
        canEditFreely ||
        target.ready ||
        completed.has(target.id) ||
        stepFilled(target.id) ||
        index <= activeIndex;
      if (!reachable) return;
      // When resubmitting, edits persist in memory across steps and are saved on
      // Submit, so moving between steps never loses work — skip the dirty prompt.
      if (!showResubmit && !confirmLeaveIfDirty()) return;
      setDirty(false);
      setActiveIndex(index);
    },
    [
      steps,
      activeIndex,
      completed,
      canEditFreely,
      stepFilled,
      confirmLeaveIfDirty,
      showResubmit,
    ],
  );

  const handleMobileNext = useCallback(() => {
    const next = activeIndex + 1;
    if (next >= steps.length) return;
    const target = steps[next];
    const reachable =
      canEditFreely ||
      target.ready ||
      completed.has(target.id) ||
      stepFilled(target.id);
    if (reachable) {
      goToStep(next);
      return;
    }
    onPrimaryAction();
  }, [
    activeIndex,
    steps,
    canEditFreely,
    completed,
    stepFilled,
    goToStep,
    onPrimaryAction,
  ]);

  // Package editor onChange with live price validation (mirrors the long form).
  const onPackageChange = useCallback(
    (draft: PackageDraft) => {
      packages.setPackageDraft(draft);
      setPackageErrors((prev) => ({
        ...prev,
        priceAmount: validatePackagePrice(draft.priceAmount),
      }));
    },
    [packages],
  );

  // ---- Review rows ----
  const reviewRows = useMemo<ReviewRow[]>(() => {
    const languageSummary = selectedLanguages
      .map((slug) => languageLabelBySlug.get(slug) ?? slug)
      .join(", ");
    const locationSummary = [
      location.city,
      location.stateName,
      location.countryName,
    ]
      .filter(Boolean)
      .join(", ");

    const aboutOk = displayName.trim() && dateOfBirth && gender;
    const baseOk =
      location.city.trim() &&
      shippingAddress.trim() &&
      selectedLanguageCount > 0 &&
      languageConfirmed;
    const identityOk = identityComplete;
    const bioOk = bio.trim().length >= BIO_MIN_CHARS;
    const pricingOk =
      validatePackagePrice(packages.packageDraft.priceAmount) === undefined &&
      packageDefaultsConfirmed &&
      addOns.mandatoryAddOnsPriced;
    const addOnCount = addOns.selectedAddOnSlugs.length;

    return [
      {
        stepId: "about",
        title: "About You",
        status: aboutOk ? "complete" : "incomplete",
        details: [{ label: "Name", value: displayName.trim() || "—" }],
      },
      {
        stepId: "base",
        title: "Your Base",
        status: baseOk ? "complete" : "incomplete",
        details: [
          { label: "Location", value: locationSummary || "—" },
          { label: "Languages", value: languageSummary || "—" },
        ],
      },
      {
        stepId: "identity",
        title: "Creator Identity & Discovery",
        status: identityOk ? "complete" : "incomplete",
      },
      {
        stepId: "pricing",
        title: "Pricing, Delivery & Add-ons",
        status: pricingOk ? "complete" : "incomplete",
        summary: pricingOk
          ? `₹${Number(packages.packageDraft.priceAmount).toLocaleString("en-IN")} base · ${packages.packageDraft.deliveryDays}-day delivery${addOnCount > 0 ? ` · ${addOnCount} add-on${addOnCount > 1 ? "s" : ""} on` : ""}`
          : "Set your starting price to continue.",
      },
      {
        stepId: "portfolio",
        title: "Portfolio",
        status: !bioOk
          ? "incomplete"
          : publicPortfolioCount >= 3
            ? "complete"
            : "improve",
        summary: !bioOk
          ? "Add your creator story to continue."
          : `${publicPortfolioCount} of 10 videos. ${
              publicPortfolioCount >= 3
                ? "Great range — add more to boost visibility."
                : "Add more to raise your profile completion."
            }`,
      },
    ];
  }, [
    selectedLanguages,
    languageLabelBySlug,
    location.city,
    location.stateName,
    location.countryName,
    displayName,
    dateOfBirth,
    gender,
    shippingAddress,
    selectedLanguageCount,
    languageConfirmed,
    identityComplete,
    bio,
    packages.packageDraft,
    addOns.selectedAddOnSlugs.length,
    addOns.mandatoryAddOnsPriced,
    packageDefaultsConfirmed,
    publicPortfolioCount,
  ]);

  const continueLabel = useMemo(() => {
    // Read-only for admins — there is nothing to save here.
    if (adminMode && activeStep.id === "payouts") return "Continue";
    // Same words the reopened-for-editing banner tells them to look for.
    if (showResubmit) return "Submit for review";
    if (activeStep.id === "review") return "Submit my profile";
    if (activeStep.id === "go-live") return "Go to dashboard";
    if (canEditFreely) return "Save changes";
    const labelMap: Partial<Record<WizardStepId, string>> = {
      about: "Save & Set Your Base",
      base: "Save & Set Your Identity",
      identity: "Save & Set Your Pricing",
      pricing: "Save & Build Portfolio",
      portfolio: "Save & Review Profile",
    };
    return labelMap[activeStep.id] ?? "Continue";
  }, [activeStep.id, canEditFreely, showResubmit, adminMode]);

  // In editor mode, editable steps get a "save this step" reminder + a Save
  // button in the header (in addition to the footer one).
  const showStepSave =
    canEditFreely &&
    !awaitingReview &&
    activeStep.id !== "review" &&
    activeStep.id !== "go-live" &&
    // The admin payout view saves nothing, so don't tell them to save it.
    !(adminMode && activeStep.id === "payouts");
  const isLastStep = activeIndex >= steps.length - 1;
  const uploadingMedia =
    profileImage.uploadingProfileImage || introVideo.uploadingIntroVideo;
  /** Any save in flight — the profile payload one, or the payout one. */
  const savingAnything = pending || payout.saving;

  return (
    <CwRoot>
      <CwMobileStepper>
        <CwMobileStepperRow>
          <CwMobileNav
            disabled={savingAnything}
            onClick={handleBack}
            aria-label={activeIndex === 0 ? "Exit" : "Previous step"}
          >
            <ChevronLeft size={20} strokeWidth={2.25} />
          </CwMobileNav>
          <CwMobileStepperCopy>
            <CwMobileStepperMeta>
              {activeStep.id === "go-live"
                ? `${strength.pct}% complete`
                : `Step ${activeIndex + 1} of ${navSteps.length} · ${strength.pct}% complete`}
            </CwMobileStepperMeta>
            <CwMobileStepperTitle>{activeStep.title}</CwMobileStepperTitle>
          </CwMobileStepperCopy>
          <CwMobileNav
            disabled={
              savingAnything ||
              uploadingMedia ||
              activeIndex >= steps.length - 1
            }
            onClick={handleMobileNext}
            aria-label="Next step"
          >
            <ChevronRight size={20} strokeWidth={2.25} />
          </CwMobileNav>
        </CwMobileStepperRow>
        <CwMobileSegments>
          {navSteps.map((step, index) => (
            <CwMobileSegment key={step.id} filled={index <= activeIndex} />
          ))}
        </CwMobileSegments>

        {/* Resubmit lives here on a phone, under the stepper and above the
            form, because the desktop header that normally carries it is
            display:none below 960px — so a withdrawn profile had no Submit on
            screen at all while the banner right below told the creator to
            click one. Reachable from any step without scrolling to the end of
            a long form, which is the point: Submit persists every edit. */}
        {showResubmit ? (
          <CwBtn
            variant="primary"
            className="mt-3 w-full"
            onClick={submitForReview}
            disabled={pending || uploadingMedia}
          >
            {pending ? (
              <>
                <Spinner className="size-4" aria-hidden />
                Submitting…
              </>
            ) : (
              <>
                <Send size={16} />
                Submit for review
              </>
            )}
          </CwBtn>
        ) : null}
      </CwMobileStepper>

      <CwLayout>
        {/* ---- Left rail ---- */}
        <CwRail>
          <div>
            <CwRailTitle>Complete Your Creator Profile</CwRailTitle>
            <CwRailSub>
              Build a profile that helps brands discover and trust you.
            </CwRailSub>
          </div>

          {/* Labelled "Profile Complete" while the value behind it is still
              computeProfileStrength / `strength` — the number did not change,
              only what creators are told it means. Renaming the whole chain
              would touch the go-live step, the CSS and the snapshot types for
              no behaviour difference. */}
          <CwStrength>
            <CwStrengthHead>
              <Flame size={16} aria-hidden />
              <span>Profile Complete</span>
            </CwStrengthHead>
            <CwStrengthPct>{strength.pct}%</CwStrengthPct>
            <CwStrengthTrack>
              <motion.div
                className="h-full rounded-full bg-primary"
                initial={false}
                animate={{ width: `${strength.pct}%` }}
                transition={{ type: "spring", stiffness: 160, damping: 26 }}
              />
            </CwStrengthTrack>
            <CwStrengthHint>{strength.hint}</CwStrengthHint>
          </CwStrength>

          <CwSteps aria-label="Onboarding steps">
            {navSteps.map((step, index) => {
              const isActive = index === activeIndex;
              const isDone = completed.has(step.id) || stepFilled(step.id);
              const isReachable =
                canEditFreely || step.ready || isDone || index <= activeIndex;
              return (
                <CwStep
                  key={step.id}
                  active={isActive}
                  done={isDone}
                  showConnector={index < navSteps.length - 1}
                  disabled={!isReachable}
                  aria-current={isActive ? "step" : undefined}
                  onClick={() => goToStep(index)}
                >
                  <CwStepDot active={isActive} done={isDone}>
                    {isDone ? <Check size={12} strokeWidth={3} /> : index + 1}
                  </CwStepDot>
                  <CwStepLabel active={isActive} done={isDone}>
                    {step.label}
                  </CwStepLabel>
                </CwStep>
              );
            })}
          </CwSteps>

          <CwTip>
            <Lightbulb size={14} aria-hidden />
            <p>Creators with 10+ portfolio pieces get 3× more orders.</p>
          </CwTip>
        </CwRail>

        {/* ---- Content pane ---- */}
        <CwPane>
          <CwPaneHead>
            <CwPaneIcon>
              <ActiveIcon size={22} />
            </CwPaneIcon>
            <div>
              <CwPaneTitle>{activeStep.title}</CwPaneTitle>
              {showResubmit ? (
                <CwPaneTag>{activeStep.tagline}</CwPaneTag>
              ) : showStepSave ? (
                <CwPaneTag className="font-semibold text-[#b45309]">
                  Please save your changes at each step before moving on.
                </CwPaneTag>
              ) : (
                <CwPaneTag>{activeStep.tagline}</CwPaneTag>
              )}
            </div>
            {showResubmit ? (
              // Withdrawn profile: a single Submit action. No per-step Save —
              // Submit persists every edit, so a separate Save is misleading.
              <CwBtn
                variant="primary"
                className="ml-auto self-center"
                onClick={submitForReview}
                disabled={pending || uploadingMedia}
              >
                {pending ? (
                  <>
                    <Spinner className="size-4" aria-hidden />
                    Submitting…
                  </>
                ) : (
                  <>
                    <Send size={16} />
                    Submit for review
                  </>
                )}
              </CwBtn>
            ) : showStepSave ? (
              <CwBtn
                variant="primary"
                className="ml-auto self-center"
                onClick={onPrimaryAction}
                disabled={pending || uploadingMedia}
              >
                {pending ? (
                  <>
                    <Spinner className="size-4" aria-hidden />
                    Saving…
                  </>
                ) : (
                  <>
                    {continueLabel}
                    {isLastStep ? null : <ArrowRight size={16} />}
                  </>
                )}
              </CwBtn>
            ) : null}
          </CwPaneHead>

          {awaitingReview ? (
            <CwReviewBanner>
              <CwReviewBannerCopy>
                <Clock
                  size={18}
                  aria-hidden
                  className="mt-0.5 shrink-0 text-primary"
                />
                <div>
                  <CwReviewBannerTitle>
                    Your profile is submitted and under review.
                  </CwReviewBannerTitle>
                  <CwReviewBannerText>
                    Withdraw it to make changes, then resubmit.
                  </CwReviewBannerText>
                </div>
              </CwReviewBannerCopy>
              <CwBtn
                variant="ghost"
                onClick={handleWithdraw}
                disabled={withdrawing}
              >
                {withdrawing ? (
                  <>
                    <Spinner className="size-4" aria-hidden />
                    Withdrawing…
                  </>
                ) : (
                  <>
                    <RotateCcw size={16} />
                    Withdraw to edit
                  </>
                )}
              </CwBtn>
            </CwReviewBanner>
          ) : null}

          {showResubmit ? (
            <CwReviewBanner>
              <CwReviewBannerCopy>
                <RotateCcw
                  size={18}
                  aria-hidden
                  className="mt-0.5 shrink-0 text-primary"
                />
                <div>
                  <CwReviewBannerTitle>
                    You&apos;ve reopened your profile for editing.
                  </CwReviewBannerTitle>
                  <CwReviewBannerText>
                    Make your changes across the steps, then click{" "}
                    <strong>Submit for review</strong> — it saves everything and
                    sends your profile back. Your edits aren&apos;t live until
                    you submit.
                  </CwReviewBannerText>
                </div>
              </CwReviewBannerCopy>
            </CwReviewBanner>
          ) : null}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeStep.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              onChangeCapture={markDirty}
            >
              {activeStep.id === "about" ? (
                <AboutYouStep
                  disabled={fieldsDisabled}
                  profileId={profileId}
                  adminMode={adminMode}
                  phone={phone}
                  onPhoneChange={setPhone}
                  phoneVerified={phoneVerified}
                  onPhoneVerifiedChange={setPhoneVerified}
                  displayName={displayName}
                  onDisplayNameChange={setDisplayName}
                  contactEmail={contactEmail}
                  onContactEmailChange={setContactEmail}
                  profileImagePreviewUrl={profileImage.profileImagePreviewUrl}
                  uploadingProfileImage={profileImage.uploadingProfileImage}
                  profileImageInputRef={profileImage.profileImageInputRef}
                  onSelectProfileImage={(file) =>
                    void profileImage.handleProfileImageSelected(file)
                  }
                  dateOfBirth={dateOfBirth}
                  onDateOfBirthChange={setDateOfBirth}
                  gender={gender}
                  onGenderChange={setGender}
                  errors={stepErrors.about}
                />
              ) : activeStep.id === "base" ? (
                <YourBaseStep
                  disabled={fieldsDisabled}
                  adminMode={adminMode}
                  countryCode={location.countryCode}
                  countries={location.countries}
                  onCountryChange={(value) => {
                    location.setCountryCode(value);
                    location.setStateCode("");
                    location.setCity("");
                  }}
                  stateCode={location.stateCode}
                  states={location.states}
                  onStateChange={(value) => {
                    location.setStateCode(value);
                    location.setCity("");
                  }}
                  city={location.city}
                  cities={location.cities}
                  onCityChange={location.setCity}
                  shippingAddress={shippingAddress}
                  onShippingAddressChange={setShippingAddress}
                  languageOptions={
                    facets.facetOptionsByDimension.LANGUAGE ?? []
                  }
                  selectedLanguages={selectedLanguages}
                  languagesLoading={facets.facetOptionsQuery.isLoading}
                  onToggleLanguage={(slug) => {
                    markDirty();
                    facets.toggleLanguage(slug);
                    setLanguageConfirmed(false);
                  }}
                  languageConfirmed={languageConfirmed}
                  onLanguageConfirmedChange={setLanguageConfirmed}
                  errors={stepErrors.base}
                />
              ) : activeStep.id === "identity" ? (
                <IdentityStep
                  disabled={fieldsDisabled}
                  optionsByDimension={facets.facetOptionsByDimension}
                  selectedFacets={facets.selectedFacets}
                  onSelectSingleFacet={(dimension, slug) => {
                    markDirty();
                    facets.selectSingleFacet(dimension, slug);
                  }}
                  primaryNiche={facets.primaryNiche}
                  secondaryNiches={facets.secondaryNiches}
                  onSetPrimaryNiche={(slug) => {
                    markDirty();
                    facets.setPrimaryNiche(slug);
                  }}
                  onToggleSecondaryNiche={(slug) => {
                    markDirty();
                    facets.toggleSecondaryNiche(slug);
                  }}
                  customFacetLabels={facets.customFacetLabels}
                  onCustomFacetLabelChange={(dimension, value) => {
                    markDirty();
                    facets.setCustomFacetLabel(dimension, value);
                    if (otherNotices[dimension]) dismissOtherNotice(dimension);
                  }}
                  onCommitOther={(dimension) =>
                    void handleCommitOther(dimension)
                  }
                  resolvingOtherDim={resolvingOtherDim}
                  otherNotices={otherNotices}
                  onDismissOtherNotice={dismissOtherNotice}
                  selectedRestrictions={selectedRestrictions}
                  onToggleRestriction={(name) => {
                    markDirty();
                    toggleRestriction(name);
                  }}
                  onSetAllRestrictions={(selected) => {
                    markDirty();
                    setAllRestrictions(selected);
                  }}
                  errors={stepErrors.identity}
                />
              ) : activeStep.id === "intro-video" ? (
                <IntroVideoStep
                  disabled={fieldsDisabled}
                  videoPreviewUrl={introVideo.introVideoPreviewUrl}
                  uploading={introVideo.uploadingIntroVideo}
                  fileInputRef={introVideo.introVideoInputRef}
                  onSelectFile={(file) =>
                    void introVideo.handleIntroVideoSelected(file)
                  }
                  confirmed={introConfirmed}
                  onConfirmedChange={setIntroConfirmed}
                  errors={stepErrors["intro-video"]}
                />
              ) : activeStep.id === "payouts" ? (
                // Payout details are written through a self-scoped endpoint an
                // admin cannot call for a creator (it would write the admin's
                // own payout row), so admin mode reads them instead.
                adminMode ? (
                  <AdminPayoutDetailsStep creatorId={profileId} />
                ) : (
                  <PayoutDetailsStep
                    disabled={fieldsDisabled || payout.saving}
                    loading={payout.query.isLoading}
                    error={payout.query.isError}
                    onRetry={() => void payout.query.refetch()}
                    details={payout.details}
                    method={payout.method}
                    onMethodChange={(next) => {
                      markDirty();
                      payout.setMethod(next);
                    }}
                    accountHolderName={payout.accountHolderName}
                    onAccountHolderNameChange={(v) => {
                      markDirty();
                      payout.setAccountHolderName(v);
                    }}
                    accountNumber={payout.accountNumber}
                    onAccountNumberChange={(v) => {
                      markDirty();
                      payout.setAccountNumber(v);
                    }}
                    confirmAccountNumber={payout.confirmAccountNumber}
                    onConfirmAccountNumberChange={(v) => {
                      markDirty();
                      payout.setConfirmAccountNumber(v);
                    }}
                    ifsc={payout.ifsc}
                    onIfscChange={(v) => {
                      markDirty();
                      payout.setIfsc(v);
                    }}
                    upiId={payout.upiId}
                    onUpiIdChange={(v) => {
                      markDirty();
                      payout.setUpiId(v);
                    }}
                    confirmed={payout.confirmed}
                    onConfirmedChange={payout.setConfirmed}
                    errors={stepErrors.payouts}
                  />
                )
              ) : activeStep.id === "portfolio" ? (
                <PortfolioStep
                  loading={portfolioQuery.isLoading}
                  error={portfolioQuery.isError}
                  onRetry={() => void portfolioQuery.refetch()}
                  videos={portfolioQuery.data ?? []}
                  onAdd={() => {
                    if (awaitingReview) return;
                    setPfSourceOpen(true);
                  }}
                  onReplace={(video) => {
                    if (awaitingReview) return;
                    openPortfolioDrawer(video);
                  }}
                  onDelete={(video) => {
                    if (awaitingReview) return;
                    deletePortfolioMutation.mutate({
                      videoId: video.id,
                      ...(adminMode ? { adminCreatorId: profileId } : {}),
                    });
                  }}
                  onRetryFailed={(videoIds) =>
                    retryMirrorMutation.mutate(videoIds)
                  }
                  retryingFailed={retryMirrorMutation.isPending}
                  // Admins cannot connect for a creator, so no offer there.
                  instagramConnected={adminMode ? true : instagramConnected}
                  onConnectInstagram={
                    adminMode || awaitingReview
                      ? undefined
                      : () => void startInstagramConnect()
                  }
                  connectingInstagram={connectingInstagram}
                  disabled={fieldsDisabled}
                  bio={bio}
                  onBioChange={(v) => {
                    setBio(v.slice(0, BIO_MAX_CHARS));
                    if (showBioAiNotice) setShowBioAiNotice(false);
                  }}
                  onGenerateBio={() => void handleGenerateBio()}
                  generatingBio={generateBioMutation.isPending}
                  canGenerateBio={canGenerateBio}
                  showAiNotice={showBioAiNotice}
                  onDismissAiNotice={() => setShowBioAiNotice(false)}
                  confirmed={portfolioConfirmed}
                  onConfirmedChange={setPortfolioConfirmed}
                  voiceSampleScriptId={voiceSample.scriptId}
                  onVoiceSampleScriptIdChange={voiceSample.setScriptId}
                  voiceSampleUrl={voiceSample.voiceSampleUrl}
                  voiceSampleDurationSeconds={voiceSample.durationSeconds}
                  uploadingVoiceSample={voiceSample.uploadingVoiceSample}
                  onVoiceSampleRecorded={voiceSample.handleRecorded}
                  errors={stepErrors.portfolio}
                />
              ) : activeStep.id === "pricing" ? (
                <PricingStep
                  disabled={fieldsDisabled}
                  countryName={location.countryName}
                  instagramFollowers={instagramFollowers}
                  packageDraft={packages.packageDraft}
                  onPackageChange={onPackageChange}
                  packageErrors={{
                    ...packageErrors,
                    deliveryDays:
                      packageErrors.deliveryDays ??
                      stepErrors.pricing?.deliveryDays,
                  }}
                  addOnOptions={addOns.addOnOptions}
                  selectedAddOnSlugs={addOns.selectedAddOnSlugs}
                  addOnDrafts={addOns.addOnDrafts}
                  unmatchedNames={addOns.hydratedAddOns.unmatchedNames}
                  addOnsLoading={addOns.addOnOptionsQuery.isLoading}
                  addOnsError={addOns.addOnOptionsQuery.isError}
                  onAddOnsRetry={() => void addOns.addOnOptionsQuery.refetch()}
                  onToggleAddOn={(option) => addOns.toggleAddOn(option)}
                  onAddOnDraftChange={(slug, patch) =>
                    addOns.updateAddOnDraft(slug, patch)
                  }
                  defaultsConfirmed={packageDefaultsConfirmed}
                  onDefaultsConfirmedChange={setPackageDefaultsConfirmed}
                  addonsReviewed={addonsReviewed}
                  onAddonsReviewed={markAddonsReviewed}
                  errors={stepErrors.pricing}
                />
              ) : activeStep.id === "review" ? (
                <ReviewStep
                  rows={reviewRows}
                  onEditStep={(stepId) => goToStep(stepIndex[stepId])}
                  policies={goLivePolicies}
                  onPoliciesChange={setGoLivePolicies}
                  policiesDisabled={Boolean(
                    initialProfile.acceptedGoLivePolicies,
                  )}
                  missingItems={goLiveMissing}
                />
              ) : (
                <GoLiveStep
                  submitted={submitted}
                  strengthPct={strength.pct}
                  strengthHint={strength.hint}
                  onUploadMore={() => setActiveIndex(stepIndex.portfolio)}
                  onGoToDashboard={() => onExit?.()}
                />
              )}
            </motion.div>
          </AnimatePresence>

          {/* Footer */}
          {activeStep.id !== "go-live" ? (
            <CwFoot>
              {canEditFreely && !awaitingReview && !showResubmit ? (
                <CwFootNote>Save each step after you edit it.</CwFootNote>
              ) : null}
              <CwFootActions>
                <CwBtn
                  variant="ghost"
                  disabled={savingAnything || withdrawing}
                  onClick={handleBack}
                >
                  <ArrowLeft size={16} />
                  {activeIndex === 0 ? "Exit" : "Back"}
                </CwBtn>
                <CwBtn
                  variant="primary"
                  onClick={onPrimaryAction}
                  disabled={
                    awaitingReview ||
                    savingAnything ||
                    withdrawing ||
                    profileImage.uploadingProfileImage ||
                    introVideo.uploadingIntroVideo
                  }
                >
                  {awaitingReview ? (
                    "Submitted — under review"
                  ) : savingAnything ? (
                    <>
                      <Spinner className="size-4" aria-hidden />
                      {activeStep.id === "review" ? "Submitting…" : "Saving…"}
                    </>
                  ) : (
                    <>
                      {continueLabel}
                      {isLastStep ? null : <ArrowRight size={16} />}
                    </>
                  )}
                </CwBtn>
              </CwFootActions>
            </CwFoot>
          ) : null}
        </CwPane>
      </CwLayout>

      <AddReelSourceSheet
        open={pfSourceOpen}
        onOpenChange={setPfSourceOpen}
        instagramState={instagramChooserState}
        onUploadFromDevice={() => {
          setPfSourceOpen(false);
          openPortfolioDrawer(null);
        }}
        onChooseFromInstagram={() => {
          setPfSourceOpen(false);
          setPfGalleryOpen(true);
        }}
        onConnectInstagram={() => {
          setPfSourceOpen(false);
          // Comes back to this step rather than settings, so the creator does
          // not lose their place mid-wizard.
          void startInstagramConnect();
        }}
        connecting={connectingInstagram}
      />

      <InstagramReelGallery
        open={pfGalleryOpen}
        onOpenChange={setPfGalleryOpen}
        adminCreatorId={adminMode ? profileId : undefined}
        onImported={() => void portfolioQuery.refetch()}
      />

      {/* Portfolio file drawer — add a reel, or replace an existing one */}
      <PortfolioFileDrawer
        video={pfEditingVideo}
        open={pfDrawerOpen}
        onClose={() => setPfDrawerOpen(false)}
        videoFile={pfPendingVideoFile}
        thumbFile={pfPendingThumbFile}
        videoInputRef={pfVideoInputRef}
        thumbInputRef={pfThumbInputRef}
        onSelectVideoFile={setPfPendingVideoFile}
        onSelectThumbFile={setPfPendingThumbFile}
        onSave={() => {
          if (!pfPendingVideoFile) {
            toast.error("Please select a video file first.");
            return;
          }
          const admin = adminMode ? { adminCreatorId: profileId } : {};
          if (pfEditingVideo) {
            replacePortfolioMutation.mutate(
              {
                videoId: pfEditingVideo.id,
                videoFile: pfPendingVideoFile,
                thumbnailFile: pfPendingThumbFile,
                ...admin,
              },
              { onSuccess: () => setPfDrawerOpen(false) },
            );
          } else {
            createPortfolioMutation.mutate(
              {
                videoFile: pfPendingVideoFile,
                thumbnailFile: pfPendingThumbFile,
                ...admin,
              },
              { onSuccess: () => setPfDrawerOpen(false) },
            );
          }
        }}
        onDelete={(video) => {
          deletePortfolioMutation.mutate({
            videoId: video.id,
            ...(adminMode ? { adminCreatorId: profileId } : {}),
          });
          setPfDrawerOpen(false);
        }}
        isSaving={
          createPortfolioMutation.isPending ||
          replacePortfolioMutation.isPending
        }
      />
    </CwRoot>
  );
}
