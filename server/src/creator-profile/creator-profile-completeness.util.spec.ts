import { CreatorFacetDimension, CreatorGender } from '@prisma/client';
import {
  evaluateListedProfileCompleteness,
  evaluateProfileCompleteness,
  GO_LIVE_REQUIREMENTS,
  INTRO_VIDEO_REQUIREMENT,
  LISTED_PROFILE_REQUIREMENTS,
  OTP_VERIFICATION_REQUIREMENT,
  PAYOUT_DETAILS_REQUIREMENT,
  VOICE_SAMPLE_REQUIREMENT,
  isIdentitySectionComplete,
  MIN_PORTFOLIO_VIDEOS,
  REQUIRED_FACET_DIMENSIONS,
  REQUIRED_SECONDARY_NICHES,
  type ListedProfileCompletenessInput,
  type ProfileCompletenessInput,
} from './creator-profile-completeness.util';

function completeInput(): ProfileCompletenessInput {
  return {
    profileImageUrl: 'https://cdn/img.jpg',
    displayName: 'Jane Doe',
    contactEmail: 'jane@example.com',
    bio: 'I make great content.',
    countryName: 'India',
    stateName: 'Karnataka',
    city: 'Bengaluru',
    gender: CreatorGender.FEMALE,
    dateOfBirth: new Date('1995-04-15'),
    shippingAddress: '221B Baker Street',
    selectedFacetDimensions: [...REQUIRED_FACET_DIMENSIONS],
    nichePrimaryCount: 1,
    nicheSecondaryCount: REQUIRED_SECONDARY_NICHES,
    restrictionCount: 1,
    languageCount: 1,
    packageCount: 1,
    publicVideoCount: MIN_PORTFOLIO_VIDEOS,
    mandatoryAddOnsPriced: true,
    instagramConnected: true,
    hasVoiceSample: true,
  };
}

describe('evaluateProfileCompleteness', () => {
  it('is complete when every requirement is met', () => {
    const result = evaluateProfileCompleteness(completeInput());
    expect(result.complete).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it('treats blank strings as missing', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      bio: '   ',
    });
    expect(result.complete).toBe(false);
    expect(result.missing).toContain('Bio');
  });

  it('requires a primary niche and exactly two secondary niches', () => {
    const noPrimary = evaluateProfileCompleteness({
      ...completeInput(),
      nichePrimaryCount: 0,
    });
    expect(noPrimary.complete).toBe(false);
    expect(noPrimary.missing).toContain('Primary niche');

    const tooFewSecondary = evaluateProfileCompleteness({
      ...completeInput(),
      nicheSecondaryCount: 1,
    });
    expect(tooFewSecondary.complete).toBe(false);
    expect(tooFewSecondary.missing).toContain(
      `${REQUIRED_SECONDARY_NICHES} secondary niches`,
    );
  });

  it('requires creator type, occupation and appearance', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      selectedFacetDimensions: [CreatorFacetDimension.CREATOR_TYPE],
    });
    expect(result.complete).toBe(false);
    expect(result.missing).toContain('Occupation');
    expect(result.missing).toContain('Appearance');
    expect(result.missing).not.toContain('Creator type');
  });

  it('requires the three single-select identity facets', () => {
    expect(REQUIRED_FACET_DIMENSIONS).toEqual([
      CreatorFacetDimension.CREATOR_TYPE,
      CreatorFacetDimension.OCCUPATION,
      CreatorFacetDimension.APPEARANCE,
    ]);
  });

  it('does not require an "Open to" opt-in', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      restrictionCount: 0,
    });
    expect(result.complete).toBe(true);
    expect(result.missing).not.toContain('At least one "Open to" option');
  });

  it('requires at least three portfolio videos', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      publicVideoCount: 2,
    });
    expect(result.complete).toBe(false);
    expect(result.missing).toContain(
      `At least ${MIN_PORTFOLIO_VIDEOS} portfolio videos`,
    );
  });

  it('does not require content volume, social links, on-location or travel radius', () => {
    // completeInput already omits those; assert it stays complete.
    const result = evaluateProfileCompleteness(completeInput());
    expect(result.complete).toBe(true);
  });

  it('requires at least one language and one package', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      languageCount: 0,
      packageCount: 0,
    });
    expect(result.missing).toContain('At least one language');
    expect(result.missing).toContain('At least one package');
  });

  it('requires mandatory add-ons to be priced', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      mandatoryAddOnsPriced: false,
    });
    expect(result.complete).toBe(false);
    expect(result.missing).toContain('Priced mandatory add-ons');
  });

  it('requires an Instagram connection', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      instagramConnected: false,
    });
    expect(result.complete).toBe(false);
    expect(result.missing).toContain('Instagram connected');
  });

  it('does not require an intro video to go live', () => {
    // The intro video is optional before listing — a profile that satisfies
    // every other requirement is complete without one.
    const result = evaluateProfileCompleteness(completeInput());
    expect(result.complete).toBe(true);
    expect(result.missing).not.toContain('Intro reel');
  });
});

  it('requires a voice sample', () => {
    const result = evaluateProfileCompleteness({
      ...completeInput(),
      hasVoiceSample: false,
    });

    expect(result.complete).toBe(false);
    expect(result.missing).toContain('Voice sample');
  });

describe('GO_LIVE_REQUIREMENTS catalog', () => {
  it('has a stable entry for every label a fully-empty profile reports', () => {
    // The building-profile analytics tally `missing` labels back to catalog
    // keys, so every label the evaluator can emit must exist in the catalog.
    const emptyProfile = evaluateProfileCompleteness({
      profileImageUrl: null,
      displayName: null,
      contactEmail: null,
      bio: null,
      countryName: null,
      stateName: null,
      city: null,
      gender: null,
      dateOfBirth: null,
      shippingAddress: null,
      selectedFacetDimensions: [],
      nichePrimaryCount: 0,
      nicheSecondaryCount: 0,
      restrictionCount: 0,
      languageCount: 0,
      packageCount: 0,
      publicVideoCount: 0,
      mandatoryAddOnsPriced: false,
      hasVoiceSample: false,
      instagramConnected: false,
    });

    const catalogLabels = new Set(GO_LIVE_REQUIREMENTS.map((r) => r.label));
    for (const label of emptyProfile.missing) {
      expect(catalogLabels.has(label)).toBe(true);
    }
    // Every requirement should surface for a completely empty profile.
    expect(emptyProfile.missing.length).toBe(GO_LIVE_REQUIREMENTS.length);
  });

  it('uses unique keys', () => {
    const keys = GO_LIVE_REQUIREMENTS.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('isIdentitySectionComplete', () => {
  it('is complete with primary + secondary niches and identity facets', () => {
    expect(
      isIdentitySectionComplete({
        selectedFacetDimensions: REQUIRED_FACET_DIMENSIONS,
        nichePrimaryCount: 1,
        nicheSecondaryCount: REQUIRED_SECONDARY_NICHES,
      }),
    ).toBe(true);
  });

  it('is incomplete without a primary niche', () => {
    expect(
      isIdentitySectionComplete({
        selectedFacetDimensions: REQUIRED_FACET_DIMENSIONS,
        nichePrimaryCount: 0,
        nicheSecondaryCount: REQUIRED_SECONDARY_NICHES,
      }),
    ).toBe(false);
  });

  it('is incomplete without creator type', () => {
    expect(
      isIdentitySectionComplete({
        selectedFacetDimensions: [
          CreatorFacetDimension.OCCUPATION,
          CreatorFacetDimension.APPEARANCE,
        ],
        nichePrimaryCount: 1,
        nicheSecondaryCount: REQUIRED_SECONDARY_NICHES,
      }),
    ).toBe(false);
  });
});

describe('evaluateListedProfileCompleteness', () => {
  const listedInput = (
    overrides: Partial<ListedProfileCompletenessInput> = {},
  ): ListedProfileCompletenessInput => ({
    ...completeInput(),
    phoneOtpLastStatus: 'approved',
    hasPayoutDetails: true,
    ...overrides,
  });

  /** The creator-facing payout gate. */
  const WITH_PAYOUT = { requirePayoutDetails: true } as const;
  /** The admin "Listed · incomplete" segment. */
  const WITHOUT_PAYOUT = { requirePayoutDetails: false } as const;

  it('is complete when the go-live checklist is met, OTP is approved and payouts are set', () => {
    const { complete, missing } = evaluateListedProfileCompleteness(
      listedInput(),
      WITH_PAYOUT,
    );
    expect(complete).toBe(true);
    expect(missing).toEqual([]);
  });

  it('does not require an intro video for listed · complete', () => {
    // Intro video still affects wizard Profile Strength, not the admin segment.
    expect(INTRO_VIDEO_REQUIREMENT.label).toBe('Intro video');
    expect(
      evaluateListedProfileCompleteness(listedInput(), WITH_PAYOUT).complete,
    ).toBe(true);
  });

  it.each([[null], [undefined], [''], ['pending'], ['expired']])(
    'flags OTP verification when phoneOtpLastStatus is %p',
    (phoneOtpLastStatus) => {
      const { complete, missing } = evaluateListedProfileCompleteness(
        listedInput({ phoneOtpLastStatus }),
        WITH_PAYOUT,
      );
      expect(complete).toBe(false);
      expect(missing).toEqual([OTP_VERIFICATION_REQUIREMENT.label]);
    },
  );

  it('does not add OTP to the go-live gate', () => {
    const input = listedInput({ phoneOtpLastStatus: null });
    expect(evaluateProfileCompleteness(input).complete).toBe(true);
    expect(evaluateListedProfileCompleteness(input, WITH_PAYOUT).complete).toBe(
      false,
    );
  });

  it('flags payout details when neither a bank account nor a UPI ID is on file', () => {
    const { complete, missing } = evaluateListedProfileCompleteness(
      listedInput({ hasPayoutDetails: false }),
      WITH_PAYOUT,
    );
    expect(complete).toBe(false);
    expect(missing).toEqual([PAYOUT_DETAILS_REQUIREMENT.label]);
  });

  it('does not add payout details to the go-live gate', () => {
    // A creator gets listed first and sorts out their bank details after.
    const input = listedInput({ hasPayoutDetails: false });
    expect(evaluateProfileCompleteness(input).complete).toBe(true);
    expect(evaluateListedProfileCompleteness(input, WITH_PAYOUT).complete).toBe(
      false,
    );
  });

  it('reports checklist gaps without treating intro as required', () => {
    const { complete, missing } = evaluateListedProfileCompleteness(
      listedInput({
        instagramConnected: false,
        publicVideoCount: 0,
      }),
      WITH_PAYOUT,
    );
    expect(complete).toBe(false);
    expect(missing).toEqual(
      expect.arrayContaining([
        `At least ${MIN_PORTFOLIO_VIDEOS} portfolio videos`,
        'Instagram connected',
      ]),
    );
    expect(missing).not.toContain(INTRO_VIDEO_REQUIREMENT.label);
  });

  it('omits payout details when the caller does not require them', () => {
    // The admin "Listed · incomplete" segment. A creator with no bank account
    // on file is still a finished, bookable profile as far as brands are
    // concerned, so this must come back complete.
    const { complete, missing } = evaluateListedProfileCompleteness(
      listedInput({ hasPayoutDetails: false }),
      WITHOUT_PAYOUT,
    );
    expect(complete).toBe(true);
    expect(missing).toEqual([]);
  });

  it('still reports real profile gaps when payouts are not required', () => {
    // Dropping the payout rule must not soften anything else.
    const { complete, missing } = evaluateListedProfileCompleteness(
      listedInput({
        hasPayoutDetails: false,
        instagramConnected: false,
        phoneOtpLastStatus: null,
      }),
      WITHOUT_PAYOUT,
    );
    expect(complete).toBe(false);
    expect(missing).toEqual(
      expect.arrayContaining([
        'Instagram connected',
        OTP_VERIFICATION_REQUIREMENT.label,
      ]),
    );
    expect(missing).not.toContain(PAYOUT_DETAILS_REQUIREMENT.label);
  });

  it('is unaffected by the flag when payout details are on file', () => {
    const withPayout = evaluateListedProfileCompleteness(
      listedInput(),
      WITH_PAYOUT,
    );
    const withoutPayout = evaluateListedProfileCompleteness(
      listedInput(),
      WITHOUT_PAYOUT,
    );
    expect(withPayout).toEqual(withoutPayout);
  });

  it('does not re-check the voice sample once a creator is listed', () => {
    // It post-dates the whole listed base; re-checking it would mark every
    // existing creator incomplete and gate their payouts — money a brand has
    // already approved — on a recording that did not exist when they joined.
    const { complete, missing } = evaluateListedProfileCompleteness(
      { ...listedInput(), hasVoiceSample: false },
      WITH_PAYOUT,
    );

    expect(missing).not.toContain(VOICE_SAMPLE_REQUIREMENT.label);
    expect(complete).toBe(true);
  });

  it('carries the go-live catalog minus the voice sample, plus OTP and payout', () => {
    expect(LISTED_PROFILE_REQUIREMENTS).toEqual([
      ...GO_LIVE_REQUIREMENTS.filter(
        (requirement) => requirement.key !== VOICE_SAMPLE_REQUIREMENT.key,
      ),
      OTP_VERIFICATION_REQUIREMENT,
      PAYOUT_DETAILS_REQUIREMENT,
    ]);
  });

  it('every label it can emit maps back to a catalog entry', () => {
    // Guards the WhatsApp templating: a label with no stable key is unusable.
    const { missing } = evaluateListedProfileCompleteness(
      {
        ...listedInput({ phoneOtpLastStatus: null, hasPayoutDetails: false }),
        profileImageUrl: null,
        displayName: '',
        contactEmail: '',
        bio: '',
        countryName: '',
        stateName: '',
        city: '',
        gender: null,
        dateOfBirth: null,
        shippingAddress: '',
        selectedFacetDimensions: [],
        nichePrimaryCount: 0,
        nicheSecondaryCount: 0,
        languageCount: 0,
        packageCount: 0,
        publicVideoCount: 0,
        mandatoryAddOnsPriced: false,
        instagramConnected: false,
        hasVoiceSample: false,
      },
      WITH_PAYOUT,
    );

    const catalogLabels = LISTED_PROFILE_REQUIREMENTS.map((r) => r.label);
    expect(missing.length).toBe(LISTED_PROFILE_REQUIREMENTS.length);
    for (const label of missing) {
      expect(catalogLabels).toContain(label);
    }
  });
});
