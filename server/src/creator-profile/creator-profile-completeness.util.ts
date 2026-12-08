import { CreatorFacetDimension, CreatorGender } from '@prisma/client';

/** Minimum number of public portfolio videos required to go live. */
export const MIN_PORTFOLIO_VIDEOS = 3;

/** Number of secondary niches required to go live (in addition to the primary). */
export const REQUIRED_SECONDARY_NICHES = 2;

/**
 * Single-select facet dimensions a creator must have a selection in before
 * going live. The niche (CONTENT_CATEGORY) is checked separately because it
 * requires a primary + a fixed number of secondary picks; languages are
 * checked separately too. "Open to" is optional.
 */
export const REQUIRED_FACET_DIMENSIONS: CreatorFacetDimension[] = [
  CreatorFacetDimension.CREATOR_TYPE,
  CreatorFacetDimension.OCCUPATION,
  CreatorFacetDimension.APPEARANCE,
];

const FACET_LABELS: Record<CreatorFacetDimension, string> = {
  CONTENT_CATEGORY: "Creator's category",
  CREATOR_TYPE: 'Creator type',
  OCCUPATION: 'Occupation',
  APPEARANCE: 'Appearance',
  LANGUAGE: 'Languages',
};

export interface ProfileCompletenessInput {
  profileImageUrl?: string | null;
  displayName?: string | null;
  contactEmail?: string | null;
  bio?: string | null;
  countryName?: string | null;
  stateName?: string | null;
  city?: string | null;
  gender?: CreatorGender | null;
  dateOfBirth?: Date | string | null;
  shippingAddress?: string | null;
  /** Facet dimensions the creator has at least one selection in. */
  selectedFacetDimensions: Iterable<CreatorFacetDimension>;
  /** CONTENT_CATEGORY selections with rank 0 (the primary niche). */
  nichePrimaryCount: number;
  /** CONTENT_CATEGORY selections with rank > 0 (secondary niches). */
  nicheSecondaryCount: number;
  /** Number of "Open to" (restriction) opt-ins. Optional — not required to go live. */
  restrictionCount: number;
  languageCount: number;
  packageCount: number;
  publicVideoCount: number;
  /**
   * Whether the creator has priced every mandatory add-on
   * (CreatorAddOnOption.mandatory). Required to go live.
   */
  mandatoryAddOnsPriced: boolean;
  /**
   * Whether the creator has an active Instagram connection (OAuth). Required to
   * go live so brands see a verified handle and reach.
   */
  instagramConnected: boolean;
  /**
   * Whether a portfolio voice sample is on file — the creator read one of the
   * platform scripts aloud (`CreatorProfile.voiceSampleKey`). Required to go
   * live: brands hear the voice they are booking, and a reviewing admin gets a
   * live-recorded artefact a resold or scraped profile cannot supply.
   */
  hasVoiceSample: boolean;
}

export interface ProfileCompletenessResult {
  complete: boolean;
  /** Human-readable labels for everything still required to go live. */
  missing: string[];
}

/** A single Go-Live requirement: a stable machine `key` and its `label`. */
export interface GoLiveRequirement {
  key: string;
  label: string;
}

/**
 * Ordered catalog of every Go-Live requirement. The `label` of each entry is
 * exactly the string `evaluateProfileCompleteness` pushes into `missing` when
 * that requirement is unmet, so analytics can tally `missing` labels back to a
 * stable key. Keep in lockstep with `evaluateProfileCompleteness` below.
 */
export const GO_LIVE_REQUIREMENTS: readonly GoLiveRequirement[] = [
  { key: 'profilePhoto', label: 'Profile photo' },
  { key: 'displayName', label: 'Display name' },
  { key: 'contactEmail', label: 'Contact email' },
  { key: 'bio', label: 'Bio' },
  { key: 'country', label: 'Country' },
  { key: 'state', label: 'State' },
  { key: 'city', label: 'City' },
  { key: 'gender', label: 'Gender' },
  { key: 'dateOfBirth', label: 'Date of birth' },
  { key: 'shippingAddress', label: 'Shipping address' },
  { key: 'primaryNiche', label: 'Primary niche' },
  {
    key: 'secondaryNiches',
    label: `${REQUIRED_SECONDARY_NICHES} secondary niches`,
  },
  {
    key: 'creatorType',
    label: FACET_LABELS[CreatorFacetDimension.CREATOR_TYPE],
  },
  { key: 'occupation', label: FACET_LABELS[CreatorFacetDimension.OCCUPATION] },
  { key: 'appearance', label: FACET_LABELS[CreatorFacetDimension.APPEARANCE] },
  { key: 'language', label: 'At least one language' },
  { key: 'package', label: 'At least one package' },
  { key: 'mandatoryAddOns', label: 'Priced mandatory add-ons' },
  {
    key: 'portfolioVideos',
    label: `At least ${MIN_PORTFOLIO_VIDEOS} portfolio videos`,
  },
  { key: 'voiceSample', label: 'Voice sample' },  // VOICE_SAMPLE_REQUIREMENT
  { key: 'instagram', label: 'Instagram connected' },
] as const;

export type IdentitySectionInput = {
  selectedFacetDimensions: Iterable<CreatorFacetDimension>;
  nichePrimaryCount: number;
  nicheSecondaryCount: number;
};

/**
 * Identity wizard step: primary niche + secondary niches + creator type,
 * occupation and appearance. Used for the listed-creators outreach export.
 */
export function isIdentitySectionComplete(
  input: IdentitySectionInput,
): boolean {
  if (input.nichePrimaryCount < 1) return false;
  if (input.nicheSecondaryCount < REQUIRED_SECONDARY_NICHES) return false;
  const selected = new Set<CreatorFacetDimension>(
    input.selectedFacetDimensions,
  );
  return REQUIRED_FACET_DIMENSIONS.every((dimension) =>
    selected.has(dimension),
  );
}

function hasText(value?: string | null): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Pure evaluation of the Go-Live checklist. Mirrored on the client
 * (`go-live-requirements.ts`); keep the two in sync when requirements change.
 */
export function evaluateProfileCompleteness(
  input: ProfileCompletenessInput,
): ProfileCompletenessResult {
  const missing: string[] = [];

  // Media. The intro video is intentionally not part of the Go-Live checklist:
  // it is optional before a creator is listed, and only surfaced (as the final
  // few percent of Profile Strength) once they are approved and listed.
  if (!hasText(input.profileImageUrl)) missing.push('Profile photo');

  // Basic details
  if (!hasText(input.displayName)) missing.push('Display name');
  if (!hasText(input.contactEmail)) missing.push('Contact email');
  if (!hasText(input.bio)) missing.push('Bio');

  // About you (contentVolume, on-location availability and travel radius excluded)
  if (!hasText(input.countryName)) missing.push('Country');
  if (!hasText(input.stateName)) missing.push('State');
  if (!hasText(input.city)) missing.push('City');
  if (!input.gender) missing.push('Gender');
  if (!input.dateOfBirth) missing.push('Date of birth');
  if (!hasText(input.shippingAddress)) missing.push('Shipping address');

  // Niche: one primary + a fixed number of secondary picks.
  if (input.nichePrimaryCount < 1) missing.push('Primary niche');
  if (input.nicheSecondaryCount < REQUIRED_SECONDARY_NICHES) {
    missing.push(`${REQUIRED_SECONDARY_NICHES} secondary niches`);
  }

  // Single-select content facets.
  const selected = new Set<CreatorFacetDimension>(
    input.selectedFacetDimensions,
  );
  for (const dimension of REQUIRED_FACET_DIMENSIONS) {
    if (!selected.has(dimension)) missing.push(FACET_LABELS[dimension]);
  }

  // "Open to" is optional — creators can go live with zero restriction opt-ins.

  if (input.languageCount < 1) missing.push('At least one language');

  // Packages
  if (input.packageCount < 1) missing.push('At least one package');
  if (!input.mandatoryAddOnsPriced) missing.push('Priced mandatory add-ons');

  // Portfolio
  if (input.publicVideoCount < MIN_PORTFOLIO_VIDEOS) {
    missing.push(`At least ${MIN_PORTFOLIO_VIDEOS} portfolio videos`);
  }

  if (!input.hasVoiceSample) missing.push(VOICE_SAMPLE_REQUIREMENT.label);

  // Connected accounts — an active Instagram connection is required to go live.
  if (!input.instagramConnected) missing.push('Instagram connected');

  return { complete: missing.length === 0, missing };
}

/**
 * Intro video label kept for the creator wizard's Profile Strength score
 * (`includeIntroVideo`). It is intentionally NOT part of listed-admin
 * completeness — missing intro videos still count as listed · complete.
 */
export const INTRO_VIDEO_REQUIREMENT: GoLiveRequirement = {
  key: 'introVideo',
  label: 'Intro video',
};

/**
 * The portfolio voice sample. A Go-Live requirement, and deliberately NOT part
 * of the LISTED re-evaluation below.
 *
 * It post-dates every creator already on the platform, so counting it there
 * would, on the day it ships, mark the entire listed base incomplete: the
 * admin "Listed · incomplete" segment would fill with creators who have no
 * real gap, and the creator-facing payout gate would put a new recording step
 * between a creator and money a brand has already approved. Neither is what a
 * new profile requirement is for.
 *
 * Instagram sits the other way round (it IS re-evaluated when listed) because
 * a connection can lapse after listing and genuinely go missing. A recording
 * on file does not lapse.
 */
export const VOICE_SAMPLE_REQUIREMENT: GoLiveRequirement = {
  key: 'voiceSample',
  label: 'Voice sample',
};

/** Listed-admin only: phone must have completed OTP (`User.phoneOtpLastStatus`). */
export const OTP_VERIFICATION_REQUIREMENT: GoLiveRequirement = {
  key: 'otpVerification',
  label: 'OTP verification',
};

/**
 * A bank account or UPI ID to pay the creator with.
 *
 * Deliberately not a Go-Live requirement — a creator should be able to get
 * listed and start receiving orders before sorting out their bank details.
 * It only becomes a gap once money is actually owed, which is why it is
 * opt-in per caller via {@link ListedCompletenessOptions.requirePayoutDetails}
 * rather than part of the checklist unconditionally.
 */
export const PAYOUT_DETAILS_REQUIREMENT: GoLiveRequirement = {
  key: 'payoutDetails',
  label: 'Payout details',
};

export interface ListedProfileCompletenessInput extends ProfileCompletenessInput {
  /**
   * `User.phoneOtpLastStatus`. Listed · complete requires `'approved'`;
   * anything else (null, pending, expired, …) counts as still missing OTP.
   */
  phoneOtpLastStatus?: string | null;
  /**
   * Whether `CreatorPayoutDetails` holds a payable method: a full bank account
   * (number + IFSC) or a UPI ID. Mirrors what the creator's own masked
   * endpoint reports as configured. Required, so a caller cannot forget it and
   * silently mark everyone as missing payouts.
   */
  hasPayoutDetails: boolean;
}

export interface ListedCompletenessOptions {
  /**
   * Whether a payout method counts toward completeness.
   *
   * The two callers are asking different questions and need different
   * answers, which is why this has no default — a new caller has to say which
   * one it means.
   *
   * `true` for the creator's own checklist. That one gates releasing money:
   * the brand has approved the work, and the payout cannot go out without an
   * account to send it to. A missing bank account genuinely blocks it.
   *
   * `false` for the admin "Listed · incomplete" segment. That segment asks
   * whether a creator's PROFILE is presentable to brands, and a bank account
   * says nothing about that — it is invisible to brands and does not stop a
   * creator being discovered, booked or delivering. Counting it there buried
   * the profiles with real gaps (no portfolio, no Instagram) under hundreds of
   * creators whose only omission was bank details they are not yet owed
   * anything against.
   */
  requirePayoutDetails: boolean;
}

/**
 * "Is this LISTED creator's profile actually finished?" — the Go-Live checklist
 * re-evaluated live, plus OTP verification on the linked user
 * (`phoneOtpLastStatus === 'approved'`), and optionally a payout method. Intro
 * video stays optional.
 *
 * Distinct from `evaluateProfileCompleteness` because
 * `CreatorProfile.completeProfile` is a one-way latch stamped at Go Live and
 * never revisited. A listed creator can therefore be `completeProfile = true`
 * and still be missing things here — videos deleted after listing, an Instagram
 * token that expired or was revoked, phone OTP never completed, or a
 * requirement that did not exist when they went live.
 *
 * That gap is the point: this is what drives the admin "listed, profile
 * incomplete" segment and the creator-facing payout gate.
 */
export function evaluateListedProfileCompleteness(
  input: ListedProfileCompletenessInput,
  options: ListedCompletenessOptions,
): ProfileCompletenessResult {
  // See VOICE_SAMPLE_REQUIREMENT: Go-Live only, never re-evaluated once
  // listed, so shipping it does not mark every existing creator incomplete.
  const missing = evaluateProfileCompleteness(input).missing.filter(
    (label) => label !== VOICE_SAMPLE_REQUIREMENT.label,
  );

  if (input.phoneOtpLastStatus !== 'approved') {
    missing.push(OTP_VERIFICATION_REQUIREMENT.label);
  }

  if (options.requirePayoutDetails && !input.hasPayoutDetails) {
    missing.push(PAYOUT_DETAILS_REQUIREMENT.label);
  }

  return { complete: missing.length === 0, missing };
}

/**
 * Resolves a label `evaluateListedProfileCompleteness` emitted back to its
 * catalog entry. Every label it can emit is in the catalog (a spec guards
 * that), so the fallback only exists to keep the return type total.
 */
export function requirementForLabel(label: string): GoLiveRequirement {
  return (
    LISTED_PROFILE_REQUIREMENTS.find((entry) => entry.label === label) ?? {
      key: 'unknown',
      label,
    }
  );
}

/**
 * Every requirement a LISTED creator can be measured against, in display
 * order. Still includes payout details: the creator-facing checklist emits
 * that label, and `requirementForLabel` has to resolve it.
 */
export const LISTED_PROFILE_REQUIREMENTS: readonly GoLiveRequirement[] = [
  ...GO_LIVE_REQUIREMENTS.filter(
    (requirement) => requirement.key !== VOICE_SAMPLE_REQUIREMENT.key,
  ),
  OTP_VERIFICATION_REQUIREMENT,
  PAYOUT_DETAILS_REQUIREMENT,
];
