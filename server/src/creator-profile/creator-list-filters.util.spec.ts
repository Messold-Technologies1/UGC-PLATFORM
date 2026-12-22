import {
  ApprovalStatus,
  CreatorFacetDimension,
  CreatorGender,
  PortfolioVisibilityStatus,
  SocialConnectionStatus,
  SocialPlatform,
} from '@prisma/client';
import {
  buildAdminCreatorApprovalSearchWhere,
  buildAdminCreatorExtraFilterWhere,
  buildAdminCreatorsListWhere,
  type AdminCreatorExtraFilters,
  buildCreatorListRelationsInclude,
  buildCreatorListSearchWhere,
  withAdminCreatorExtraFilters,
  buildListCreatorsWhere,
} from './creator-list-filters.util';
import { AdminCreatorListSegment } from './dto/admin-creator-list.dto';
import type { ListCreatorsQueryDto } from './dto/list-creators-query.dto';

/**
 * The not-banned gate every visible list now carries. A ban is a window in
 * time rather than a flag on the profile, so "not banned" is a predicate over
 * `bannedUntil` (never set, or already served) that rides along with the
 * listing gate on browse and with every admin segment but Banned itself.
 *
 * `expect.any(Date)` because the builders stamp `new Date()` as they run.
 */
const NOT_BANNED = {
  OR: [{ bannedUntil: null }, { bannedUntil: { lte: expect.any(Date) } }],
};

/** A segment's own shape, plus the gate the builder now appends to it. */
const withBanGate = (shape: unknown) => ({ AND: [shape, NOT_BANNED] });

describe('creator-list-filters.util', () => {
  describe('buildListCreatorsWhere', () => {
    it('requires listed creators when no other filters', () => {
      expect(buildListCreatorsWhere({})).toEqual({
        AND: [{ isListed: true }, NOT_BANNED],
      });
    });

    it('omits listing filter when requireApproved is false', () => {
      expect(buildListCreatorsWhere({}, { requireApproved: false })).toEqual(
        {},
      );
    });

    it('matches city names by substring when the term is neither country nor state', () => {
      expect(buildListCreatorsWhere({ city: 'Mumbai' })).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { city: { contains: 'Mumbai', mode: 'insensitive' } },
        ],
      });
    });

    it('does not read a half-typed term as a state', () => {
      // "Pun" resolves to no country and no state, so it stays a city
      // substring and finds Pune instead of all of Punjab.
      expect(buildListCreatorsWhere({ city: 'Pun' })).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { city: { contains: 'Pun', mode: 'insensitive' } },
        ],
      });
    });

    it('filters the whole state when the term resolved to a state', () => {
      // "Delhi" is both a state and a city; the state wins, so a brand gets
      // everyone in Delhi rather than only the creators stored as that city.
      expect(
        buildListCreatorsWhere(
          { city: 'Delhi' },
          { locationStateName: 'Delhi' },
        ),
      ).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { stateName: { equals: 'Delhi', mode: 'insensitive' } },
        ],
      });
    });

    it('uses the resolved state name, not what was typed', () => {
      expect(
        buildListCreatorsWhere(
          { city: 'orissa' },
          { locationStateName: 'Odisha' },
        ),
      ).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { stateName: { equals: 'Odisha', mode: 'insensitive' } },
        ],
      });
    });

    it('filters the whole country when the term resolved to a country', () => {
      expect(
        buildListCreatorsWhere(
          { city: 'India' },
          { locationCountryName: 'India' },
        ),
      ).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { countryName: { equals: 'India', mode: 'insensitive' } },
        ],
      });
    });

    it('prefers the country when a term names both a country and a state', () => {
      // Widest wins, so a resolved country is used even if a state of the
      // same name also exists.
      expect(
        buildListCreatorsWhere(
          { city: 'Singapore' },
          { locationCountryName: 'Singapore', locationStateName: 'Singapore' },
        ),
      ).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { countryName: { equals: 'Singapore', mode: 'insensitive' } },
        ],
      });
    });

    it('falls back to the city match when the resolved names are blank', () => {
      expect(
        buildListCreatorsWhere(
          { city: 'Pune' },
          { locationCountryName: '  ', locationStateName: '  ' },
        ),
      ).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { city: { contains: 'Pune', mode: 'insensitive' } },
        ],
      });
    });

    it('matches any selected category across primary or secondary niche (no rank restriction)', () => {
      const q: ListCreatorsQueryDto = {
        contentCategory: ['fashion', 'beauty_skincare'],
      };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            facetSelections: {
              some: {
                option: {
                  dimension: CreatorFacetDimension.CONTENT_CATEGORY,
                  slug: { in: ['fashion', 'beauty_skincare'] },
                },
              },
            },
          },
        ],
      });
    });

    it('ANDs a category filter with city (composite filter)', () => {
      const q: ListCreatorsQueryDto = {
        city: 'Kolkata',
        contentCategory: ['fashion'],
      };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          { city: { contains: 'Kolkata', mode: 'insensitive' } },
          {
            facetSelections: {
              some: {
                option: {
                  dimension: CreatorFacetDimension.CONTENT_CATEGORY,
                  slug: { in: ['fashion'] },
                },
              },
            },
          },
        ],
      });
    });

    it('filters by package price range when min and max set', () => {
      const q: ListCreatorsQueryDto = { minPrice: 100, maxPrice: 500 };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            packages: {
              some: {
                priceAmount: { gte: 100, lte: 500 },
              },
            },
          },
        ],
      });
    });

    it('filters by min price only', () => {
      const q: ListCreatorsQueryDto = { minPrice: 50 };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            packages: {
              some: {
                priceAmount: { gte: 50 },
              },
            },
          },
        ],
      });
    });

    it('filters by max price only', () => {
      const q: ListCreatorsQueryDto = { maxPrice: 1000 };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            packages: {
              some: {
                priceAmount: { lte: 1000 },
              },
            },
          },
        ],
      });
    });

    it('filters by Instagram follower range (active connections only)', () => {
      const q: ListCreatorsQueryDto = {
        minFollowers: 1000,
        maxFollowers: 50000,
      };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            socialConnections: {
              some: {
                platform: SocialPlatform.INSTAGRAM,
                status: SocialConnectionStatus.ACTIVE,
                followersCount: { gte: 1000, lte: 50000 },
              },
            },
          },
        ],
      });
    });

    it('filters by minimum Instagram followers only', () => {
      const q: ListCreatorsQueryDto = { minFollowers: 10000 };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            socialConnections: {
              some: {
                platform: SocialPlatform.INSTAGRAM,
                status: SocialConnectionStatus.ACTIVE,
                followersCount: { gte: 10000 },
              },
            },
          },
        ],
      });
    });

    it('filters by max delivery days across packages', () => {
      const q: ListCreatorsQueryDto = { maxDeliveryDays: 2 };
      expect(buildListCreatorsWhere(q)).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            packages: {
              some: {
                deliveryDays: { lte: 2 },
              },
            },
          },
        ],
      });
    });

    it('searches across location, bio, niche, packages and restrictions — never the creator name or portfolio videos', () => {
      const like = { contains: 'fashion', mode: 'insensitive' };
      expect(buildListCreatorsWhere({ search: 'fashion' })).toEqual({
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            OR: [
              { city: like },
              { stateName: like },
              { countryName: like },
              { bio: like },
              {
                facetSelections: {
                  some: {
                    OR: [{ option: { label: like } }, { customLabel: like }],
                  },
                },
              },
              { packages: { some: { name: like } } },
              { restrictions: { some: { restriction: like } } },
            ],
          },
        ],
      });
    });
  });

  describe('buildCreatorListSearchWhere', () => {
    it('returns undefined for blank search', () => {
      expect(buildCreatorListSearchWhere('   ')).toBeUndefined();
    });
  });

  describe('buildCreatorListRelationsInclude', () => {
    it('uses PUBLIC-only preview when no portfolio filters', () => {
      const inc = buildCreatorListRelationsInclude({});
      expect(inc.portfolioVideos).toMatchObject({
        where: { visibilityStatus: PortfolioVisibilityStatus.PUBLIC },
        take: 1,
        // The card cover is the creator's first tile, so the one video read
        // here follows their arrangement before falling back on recency.
        orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
      });
      expect(inc.packages).toEqual({
        select: {
          name: true,
          priceAmount: true,
          deliveryDays: true,
          deliverables: true,
        },
      });
    });
  });

  describe('buildAdminCreatorApprovalSearchWhere', () => {
    it('returns undefined for blank search', () => {
      expect(buildAdminCreatorApprovalSearchWhere('   ')).toBeUndefined();
    });

    it('matches name, email, slug, and account email/phone', () => {
      expect(buildAdminCreatorApprovalSearchWhere('jane')).toEqual({
        OR: [
          { displayName: { contains: 'jane', mode: 'insensitive' } },
          { contactEmail: { contains: 'jane', mode: 'insensitive' } },
          { publicSlug: { contains: 'jane', mode: 'insensitive' } },
          { publicNameSlug: { contains: 'jane', mode: 'insensitive' } },
          { user: { email: { contains: 'jane', mode: 'insensitive' } } },
          { user: { phone: { contains: 'jane' } } },
        ],
      });
    });
  });

  describe('buildAdminCreatorsListWhere', () => {
    it('filters pending creators', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.PENDING,
          undefined,
          'approval_first',
        ),
      ).toEqual(withBanGate({
        creatorApproval: { status: ApprovalStatus.PENDING },
      }));
    });

    it('filters pending submitted profiles in profile_first mode', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.PENDING,
          undefined,
          'profile_first',
        ),
      ).toEqual(withBanGate({
        creatorApproval: { status: ApprovalStatus.PENDING },
        completeProfile: true,
      }));
    });

    it('filters approved creators', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.APPROVED,
          undefined,
          'approval_first',
        ),
      ).toEqual(withBanGate({
        creatorApproval: { status: ApprovalStatus.APPROVED },
      }));
    });

    it('filters rejected creators for non_approved segment', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.NON_APPROVED,
          undefined,
          'approval_first',
        ),
      ).toEqual(withBanGate({
        creatorApproval: { status: ApprovalStatus.REJECTED },
      }));
    });

    it('filters incomplete profiles for approved creators only in approval_first mode', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.INCOMPLETE,
          undefined,
          'approval_first',
        ),
      ).toEqual(withBanGate({
        completeProfile: false,
        creatorApproval: { status: ApprovalStatus.APPROVED },
      }));
    });

    it('filters incomplete pending or approved profiles in profile_first mode', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.INCOMPLETE,
          undefined,
          'profile_first',
        ),
      ).toEqual(withBanGate({
        completeProfile: false,
        creatorApproval: {
          status: {
            in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED],
          },
        },
      }));
    });

    it('keeps every incomplete non-rejected profile in Building profile', () => {
      // The Shortlisted segment is gone, so a creator an admin used to hold
      // there is a plain PENDING incomplete profile and belongs in this list.
      const where = buildAdminCreatorsListWhere(
        AdminCreatorListSegment.INCOMPLETE,
        undefined,
        'profile_first',
      );
      expect(where).toEqual(withBanGate({
        completeProfile: false,
        creatorApproval: {
          status: {
            in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED],
          },
        },
      }));
      expect(JSON.stringify(where)).not.toContain('SHORTLISTED');
    });

    it('filters self completed profiles awaiting a send-for-review', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.SELF_COMPLETED,
          undefined,
          'profile_first',
        ),
      ).toEqual(withBanGate({
        completeProfile: true,
        creatorApproval: { status: ApprovalStatus.SELF_COMPLETED },
      }));
    });

    it('keeps self completed profiles out of the awaiting review queue', () => {
      const pending = buildAdminCreatorsListWhere(
        AdminCreatorListSegment.PENDING,
        undefined,
        'profile_first',
      );
      expect(pending).toEqual(withBanGate({
        creatorApproval: { status: ApprovalStatus.PENDING },
        completeProfile: true,
      }));
    });

    it('keeps self completed profiles out of the building profile queue', () => {
      const incomplete = buildAdminCreatorsListWhere(
        AdminCreatorListSegment.INCOMPLETE,
        undefined,
        'profile_first',
      );
      expect(incomplete).toEqual(withBanGate({
        completeProfile: false,
        creatorApproval: {
          status: {
            in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED],
          },
        },
      }));
    });

    it('filters withdrawn profiles', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.WITHDRAWN,
          undefined,
          'profile_first',
        ),
      ).toEqual(withBanGate({
        creatorApproval: { status: ApprovalStatus.WITHDRAWN },
      }));
    });

    it('keeps withdrawn profiles out of the building profile queue', () => {
      const incomplete = buildAdminCreatorsListWhere(
        AdminCreatorListSegment.INCOMPLETE,
        undefined,
        'profile_first',
      );
      // INCOMPLETE only matches PENDING/APPROVED, so WITHDRAWN never leaks in.
      expect(incomplete).not.toEqual(withBanGate(
        expect.objectContaining({
          creatorApproval: { status: ApprovalStatus.WITHDRAWN },
        }),
      ));
    });

    it('puts all rejected creators in non_approved regardless of completeProfile', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.NON_APPROVED,
          undefined,
          'profile_first',
        ),
      ).toEqual(withBanGate({
        creatorApproval: { status: ApprovalStatus.REJECTED },
      }));
    });

    it('filters listed creators', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.LISTED,
          undefined,
          'approval_first',
        ),
      ).toEqual(withBanGate({
        isListed: true,
      }));
    });

    it('combines segment with search', () => {
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.LISTED,
          'jane',
          'approval_first',
        ),
      ).toEqual({
        // Flat, not nested: segment, then the ban gate, then the search. One
        // AND however many parts there are, so adding the gate did not push
        // the search a level deeper.
        AND: [
          { isListed: true },
          NOT_BANNED,
          {
            OR: [
              { displayName: { contains: 'jane', mode: 'insensitive' } },
              { contactEmail: { contains: 'jane', mode: 'insensitive' } },
              { publicSlug: { contains: 'jane', mode: 'insensitive' } },
              { publicNameSlug: { contains: 'jane', mode: 'insensitive' } },
              { user: { email: { contains: 'jane', mode: 'insensitive' } } },
              { user: { phone: { contains: 'jane' } } },
            ],
          },
        ],
      });
    });

    it('keeps banned creators out of every stage but Banned', () => {
      // A ban leaves isListed and the approval row alone, so without this gate
      // a banned creator would still be counted under Listed while being
      // invisible to brands — the admin list would disagree with the site.
      for (const segment of [
        AdminCreatorListSegment.LISTED,
        AdminCreatorListSegment.PENDING,
        AdminCreatorListSegment.APPROVED,
        AdminCreatorListSegment.INCOMPLETE,
      ]) {
        expect(
          buildAdminCreatorsListWhere(segment, undefined, 'approval_first'),
        ).toEqual({ AND: [expect.anything(), NOT_BANNED] });
      }
    });

    it('asks for exactly the banned creators on the Banned tab', () => {
      // The one segment that wants them, so it carries no not-banned gate.
      expect(
        buildAdminCreatorsListWhere(
          AdminCreatorListSegment.BANNED,
          undefined,
          'approval_first',
        ),
      ).toEqual({ bannedUntil: { gt: expect.any(Date) } });
    });
  });
});

describe('admin creator extra filters', () => {
  // The admin list takes the browse page's whole filter set, built by the
  // browse page's own builder, so the two cannot mean different things by
  // "niche" or "city".

  it('is null when nothing is filtered, so callers can skip the AND', () => {
    expect(buildAdminCreatorExtraFilterWhere(undefined)).toBeNull();
    expect(buildAdminCreatorExtraFilterWhere({})).toBeNull();
  });

  it('does not force listed-only — admins browse every stage', () => {
    // buildListCreatorsWhere defaults to requireApproved, which would hide
    // every creator who is not live and break tabs like "Building profile".
    const where = buildAdminCreatorExtraFilterWhere({
      gender: CreatorGender.FEMALE,
    });
    expect(JSON.stringify(where)).not.toContain('isListed');
  });

  it('ignores a free-text search that rides along on the query object', () => {
    // The service passes the whole list query as the filters, and that object
    // carries the admin's own `search` — name, email, phone — which
    // buildAdminCreatorsListWhere has already applied. The browse search is a
    // different predicate (location, bio, niche labels, never the name), so
    // letting it through would AND a second, unrelated text match.
    const queryWithSearch = { search: 'jane' } as AdminCreatorExtraFilters;
    expect(buildAdminCreatorExtraFilterWhere(queryWithSearch)).toBeNull();
  });

  it('matches a niche through its CONTENT_CATEGORY facet slug', () => {
    expect(
      buildAdminCreatorExtraFilterWhere({ contentCategory: ['beauty'] }),
    ).toEqual({
      facetSelections: {
        some: {
          option: {
            dimension: CreatorFacetDimension.CONTENT_CATEGORY,
            slug: { in: ['beauty'] },
          },
        },
      },
    });
  });

  it('matches a city case-insensitively', () => {
    expect(buildAdminCreatorExtraFilterWhere({ city: 'Mumbai' })).toEqual({
      city: { contains: 'Mumbai', mode: 'insensitive' },
    });
  });

  it('carries the rest of the browse filters through', () => {
    const where = buildAdminCreatorExtraFilterWhere({
      gender: CreatorGender.FEMALE,
      minFollowers: 1000,
      maxPrice: 5000,
      maxDeliveryDays: 7,
      language: ['hindi'],
      onLocationAvailable: true,
    });
    const json = JSON.stringify(where);
    expect(json).toContain('FEMALE');
    expect(json).toContain('followersCount');
    expect(json).toContain('deliveryDays');
    expect(json).toContain('onLocationAvailable');
  });

  it('requires every filter at once rather than any of them', () => {
    const where = buildAdminCreatorExtraFilterWhere({
      city: 'Mumbai',
      gender: CreatorGender.FEMALE,
    });
    expect(where).toHaveProperty('AND');
    expect((where as { AND: unknown[] }).AND).toHaveLength(2);
  });

  it('leaves the base clause untouched when nothing is filtered', () => {
    const base = { isListed: true };
    expect(withAdminCreatorExtraFilters(base, undefined)).toBe(base);
  });

  it('ANDs onto the base rather than replacing it', () => {
    // The segment predicate has to survive, or a filter would widen the tab
    // instead of narrowing it.
    const base = { isListed: true };
    expect(withAdminCreatorExtraFilters(base, { city: 'Mumbai' })).toEqual({
      AND: [base, { city: { contains: 'Mumbai', mode: 'insensitive' } }],
    });
  });
});
