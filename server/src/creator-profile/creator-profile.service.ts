import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ApprovalStatus,
  CreatorFacetDimension,
  OrderStatus,
  PortfolioVisibilityStatus,
  Prisma,
  PrismaClient,
  RoleName,
  SocialConnectionStatus,
  SocialPlatform,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BrandAccessService } from '../brand-access/brand-access.service';
import type { CreateCreatorProfileAtSignupInput } from './dto/create-creator-profile-at-signup.input';
import { CreatorPackageService } from '../creator-package/creator-package.service';
import { ListCreatorsQueryDto } from './dto/list-creators-query.dto';
import { UpdateCreatorProfileDto } from './dto/update-creator-profile.dto';
import { DEFAULT_PUBLIC_PAGE_TEMPLATE_ID } from './public-page-templates';
import { StorageService } from '../storage/storage.service';
import { PresignProfileIntroVideoUploadDto } from './dto/presign-profile-intro-video-upload.dto';
import { PresignProfileImageUploadDto } from './dto/presign-profile-image-upload.dto';
import { MetaCapiService, splitFullName } from '../meta-capi/meta-capi.service';
import { CreatorReviewsService } from '../creator-reviews/creator-reviews.service';
import {
  buildCreatorsContactCsv,
  buildCreatorsContactXlsx,
  buildCreatorsOutreachCsv,
  buildCreatorsOutreachXlsx,
  yesNo,
} from './listed-creators-export.util';
import type { ExportListedCreatorsQueryDto } from './dto/export-listed-creators-query.dto';

import type { CreatorTopReviewDto } from '../creator-reviews/dto/creator-top-review.dto';
import { mapUnavailabilityToPublicAvailability } from './creator-unavailability.util';
import { CreatorProfileResponseDto } from './dto/creator-profile-response.dto';
import { CreatorProfileCompletenessDto } from './dto/creator-profile-completeness.dto';
import {
  listedCompletenessSelect,
  loadCreatorCompleteness,
  mandatoryAddOnNames,
  toListedCompletenessInput,
} from './listed-completeness.query';
import {
  allocateUniqueCreatorPublicNameSlug,
  allocateUniqueCreatorPublicSlug,
  isSharedCreatorPublicName,
  normalizeCreatorPublicProfileSlug,
} from './creator-public-slug.util';
import { CreatorsListResponseDto } from './dto/creators-list-response.dto';
import { PendingCreatorApprovalListItemDto } from './dto/pending-creator-approval-list-item.dto';
import { PendingCreatorsListResponseDto } from './dto/pending-creators-list-response.dto';
import { RejectedCreatorApprovalListItemDto } from './dto/rejected-creator-approval-list-item.dto';
import { RejectedCreatorsListResponseDto } from './dto/rejected-creators-list-response.dto';
import { PendingApprovalsQueryDto } from './dto/admin-creator-approval.dto';
import {
  AdminBrowseOrderListResponseDto,
  AdminCreatorListItemDto,
  AdminCreatorPublicNameResultDto,
  AdminCreatorListSegment,
  AdminCreatorsListQueryDto,
  AdminCreatorsListResponseDto,
  AdminCreatorFilterOptionsDto,
  AdminCreatorSegmentCountsDto,
  AdminCreatorSegmentCountsQueryDto,
} from './dto/admin-creator-list.dto';
import type {
  FirstOrderFreeCreatorsQueryDto,
  FirstOrderFreeCreatorsListResponseDto,
} from './dto/first-order-free-creators.dto';
import type { CreatorsPublicListResponseDto } from './dto/creators-public-list-response.dto';
import type {
  CreatorPublicListItemDto,
  CreatorPublicListPortfolioVideoDto,
} from './dto/creator-public-list-item.dto';
import { CreatorSuggestionItemDto } from './dto/creator-suggestion-item.dto';
import { AddCreatorAddOnsDto } from './dto/add-creator-addons.dto';
import {
  buildAdminCreatorApprovalSearchWhere,
  buildAdminCreatorsListWhere,
  buildCreatorListRelationsInclude,
  buildListCreatorsWhere,
  withAdminCreatorExtraFilters,
  type AdminCreatorExtraFilters,
} from './creator-list-filters.util';
import {
  banBlockingOrdersWhere,
  isCreatorBanned,
  MAX_CREATOR_BAN_DAYS,
  notBannedCreatorWhere,
} from './creator-ban.util';
import type { CreatorBanStatusDto } from './dto/admin-creator-ban.dto';
import { isProfileFirstOnboardingMode } from '../config/creator-onboarding-mode';
import { nextReshuffleAt } from './creator-ranking.constants';
import {
  ON_LOCATION_SHOOT_OPTION_SLUG,
  offersOnLocationShoot,
} from './on-location-shoot.util';
import { computeAgeGroup, computeAgeYears } from './creator-age.util';
import {
  GO_LIVE_REQUIREMENTS,
  evaluateListedProfileCompleteness,
  evaluateProfileCompleteness,
  isIdentitySectionComplete,
} from './creator-profile-completeness.util';
import { AdminBuildingProfileAnalyticsDto } from './dto/admin-building-profile-analytics.dto';
import { AdminCreatorAttributionSummaryDto } from './dto/admin-creator-attribution-summary.dto';
import { adminActorDisplayName } from './admin-actor-name.util';
import { CreatorFacetOptionsResponseDto } from './dto/creator-facet-options-response.dto';
import { CreatorLanguageOptionsResponseDto } from './dto/creator-language-options-response.dto';
import { CreatorAddOnOptionsResponseDto } from './dto/creator-addon-options-response.dto';
import { recomputeCreatorListingState } from './creator-listing-state.util';
import { playableAssetWhere } from '../creator-portfolio/portfolio-video-asset.util';
import { creatorPayoutPaiseFromOrderTotal } from '../orders/order-pricing-ledger.util';
import { FacetOtherResolverService } from './facet-other-resolver.service';
import { CitiesService } from '../cities/cities.service';
import { PreviewVideoQueueService } from '../preview-video/preview-video-queue.service';
import { MediaNormalizeQueueService } from '../media-normalize/media-normalize-queue.service';
import type {
  SuggestedCreatorListItemDto,
  SuggestedCreatorsResponseDto,
} from './dto/suggested-creators-response.dto';

/**
 * Orders counted as successfully completed for creator stats. Paid Out
 * (`CREATOR_PAYMENT_DONE`) is the post-payout successor of `ACCEPTED`, so both
 * must count — otherwise a paid-out order looks like it was never completed.
 */
const CREATOR_COMPLETED_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.ACCEPTED,
  OrderStatus.CREATOR_PAYMENT_DONE,
];

type CreatorOrderCounts = {
  totalOrders: number;
  completedOrders: number;
  /** Sum of creator payouts (paise) on CREATOR_PAYMENT_DONE orders. */
  totalEarningsPaise: number;
};

/**
 * Scalar CreatorProfile columns actually read by mapCreatorPublicListItemDto.
 * Used with `select` (merged with buildCreatorListRelationsInclude's relation
 * keys) instead of `include` in listCreators, so the public browse/search
 * query doesn't pull every CreatorProfile column (payout/meta-attribution
 * fields, etc.) it never uses.
 */
const CREATOR_LIST_BASE_SELECT = {
  id: true,
  displayName: true,
  publicSlug: true,
  publicPageTemplate: true,
  introVideoUrl: true,
  previewVideoUrl: true,
  profileImageUrl: true,
  city: true,
  countryName: true,
  stateName: true,
  bio: true,
  gender: true,
  dateOfBirth: true,
  contentVolume: true,
  collaborationCount: true,
  onLocationAvailable: true,
  firstOrderFreeEnabled: true,
} as const;

const creatorProfileWithRelationsInclude = {
  user: {
    select: { phone: true, phoneVerified: true, phoneOtpLastStatus: true },
  },
  // Primary niche first (rank 0), then the secondaries.
  facetSelections: { include: { option: true }, orderBy: { rank: 'asc' } },
  profileLanguages: { include: { option: true } },
  restrictions: true,
  packages: true,
  addOns: true,
  creatorApproval: true,
  unavailability: { select: { startsOn: true, endsOn: true } },
  portfolioVideos: {
    where: {
      visibilityStatus: PortfolioVisibilityStatus.PUBLIC,
      ...playableAssetWhere(),
    },
    // The cover is the first tile of the creator's own arrangement (see
    // CreatorPortfolioVideo.position), not whatever they uploaded last.
    orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
    take: 1,
    select: {
      id: true,
      creatorId: true,
      videoUrl: true,
      thumbnailUrl: true,
      createdAt: true,
    },
  },
  stats: { select: { avgRating: true, reviewCount: true } },
  // The creator reads one scripted line aloud so a brand can hear their voice
  // and pronunciation before booking. One row per creator (unique creatorId),
  // so this is a single object or null, not a list.
  voiceSample: {
    select: {
      languageSlug: true,
      scriptText: true,
      audioUrl: true,
      durationMs: true,
      createdAt: true,
    },
  },
} as const;

function buildActiveFeaturedCreatorWhere(
  baseWhere: Prisma.CreatorProfileWhereInput,
  now: Date,
): Prisma.CreatorProfileWhereInput {
  return {
    AND: [
      baseWhere,
      {
        feature: {
          is: {
            OR: [{ featuredUntil: null }, { featuredUntil: { gt: now } }],
          },
        },
      },
    ],
  };
}

function buildNonFeaturedCreatorWhere(
  baseWhere: Prisma.CreatorProfileWhereInput,
  now: Date,
): Prisma.CreatorProfileWhereInput {
  return {
    AND: [
      baseWhere,
      {
        OR: [
          { feature: { is: null } },
          { feature: { is: { featuredUntil: { lte: now } } } },
        ],
      },
    ],
  };
}

/** Lighter include for admin pending-approval queue (signup fields only). */
const pendingCreatorApprovalInclude = {
  user: { select: { phone: true, phoneVerified: true } },
  facetSelections: { include: { option: true } },
  creatorApproval: true,
  portfolioVideos: {
    where: {
      visibilityStatus: PortfolioVisibilityStatus.PUBLIC,
      ...playableAssetWhere(),
    },
    // The creator's own arrangement (see CreatorPortfolioVideo.position), so a
    // reviewer reads the portfolio in the order the creator leads with.
    orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
    take: 20,
    select: {
      id: true,
      creatorId: true,
      videoUrl: true,
      thumbnailUrl: true,
      createdAt: true,
    },
  },
} as const;

/**
 * One LISTED creator who still has requirements outstanding, as returned by
 * `listListedCreatorsWithIncompleteProfiles`. `missing` holds the same labels
 * the admin list shows, each of which maps to a stable key in
 * `LISTED_PROFILE_REQUIREMENTS` — so a nudge can name what is actually needed
 * rather than sending a generic reminder.
 */
export type ListedCreatorProfileGap = {
  creatorProfileId: string;
  userId: string | null;
  displayName: string;
  phone: string | null;
  phoneVerified: boolean;
  contactEmail: string | null;
  missing: string[];
};

/** Include for admin unified creator list (all segments). */
const adminCreatorListInclude = {
  /**
   * Instagram reach for the admin list. Restricted to the live connection: an
   * EXPIRED or REVOKED one still carries the follower count from its last sync,
   * and showing a stale number as current is worse than showing none.
   */
  socialConnections: {
    where: {
      platform: SocialPlatform.INSTAGRAM,
      status: SocialConnectionStatus.ACTIVE,
    },
    orderBy: { updatedAt: 'desc' as const },
    take: 1,
    select: { followersCount: true, username: true },
  },
  user: { select: { phone: true, phoneVerified: true } },
  facetSelections: { include: { option: true } },
  creatorApproval: {
    include: {
      approvedBy: { select: { name: true, email: true } },
      sentForReviewBy: { select: { name: true, email: true } },
    },
  },
  feature: { select: { rank: true, featuredUntil: true } },
  packages: {
    orderBy: { priceAmount: 'asc' as const },
    take: 1,
    select: { priceAmount: true },
  },
  portfolioVideos: {
    where: {
      visibilityStatus: PortfolioVisibilityStatus.PUBLIC,
      ...playableAssetWhere(),
    },
    // The creator's own arrangement (see CreatorPortfolioVideo.position): the
    // reels a brand swipes through on the card and in the drawer are the ones
    // the creator dragged to the front of their gallery.
    orderBy: [{ position: 'asc' as const }, { createdAt: 'desc' as const }],
    take: 20,
    select: {
      id: true,
      creatorId: true,
      videoUrl: true,
      thumbnailUrl: true,
      createdAt: true,
    },
  },
  stats: { select: { avgRating: true, reviewCount: true } },
} as const;
import { NotificationEventsService } from '../notifications/dispatch/notification-events.service';

/**
 * NOTE: We intentionally keep this payload type loose because the workspace
 * TypeScript server can lag behind Prisma client generation in monorepos.
 * Runtime shape is guaranteed by `creatorProfileWithRelationsInclude`.
 */
type CreatorProfileWithRelations = any;

type CreatorProfileMapped = any;

function mapJsonDeliverables(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

/** Client passed to interactive `$transaction` callbacks */
type PrismaTransactionClient = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

@Injectable()
export class CreatorProfileService {
  private readonly logger = new Logger(CreatorProfileService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly creatorPackageService: CreatorPackageService,
    private readonly storage: StorageService,
    private readonly events: NotificationEventsService,
    private readonly creatorReviews: CreatorReviewsService,
    private readonly metaCapi: MetaCapiService,
    private readonly facetOtherResolver: FacetOtherResolverService,
    private readonly previewQueue: PreviewVideoQueueService,
    private readonly mediaNormalizeQueue: MediaNormalizeQueueService,
    private readonly brandAccess: BrandAccessService,
    private readonly cities: CitiesService,
  ) {}

  async presignProfileIntroVideoUpload(
    actingUserId: string,
    dto: PresignProfileIntroVideoUploadDto,
  ) {
    const explicitId = dto.creatorProfileId?.trim();

    let creatorProfileId: string;

    if (explicitId) {
      const profile = await this.prisma.creatorProfile.findUnique({
        where: { id: explicitId },
        select: { userId: true },
      });
      if (!profile) {
        throw new NotFoundException('Creator profile not found');
      }
      const ownsProfile = profile.userId === actingUserId;
      const isAdmin = await this.isAdminUser(actingUserId);
      if (!ownsProfile && !isAdmin) {
        throw new ForbiddenException(
          'Not allowed to upload an intro video for this creator profile.',
        );
      }
      creatorProfileId = explicitId;
    } else {
      const profile = await this.prisma.creatorProfile.findUnique({
        where: { userId: actingUserId },
        select: { id: true },
      });
      if (!profile?.id) {
        throw new BadRequestException(
          'Creator profile not found. Pass creatorProfileId when uploading on behalf of another creator (e.g. as admin), or finish profile setup first.',
        );
      }
      creatorProfileId = profile.id;
    }

    const key = this.storage.buildObjectKey({
      kind: 'creator_intro_video',
      userId: actingUserId,
      creatorProfileId,
      contentType: dto.contentType,
    });

    return this.storage.createPresignedPutUpload({
      key,
      contentType: dto.contentType,
      contentLength: dto.contentLength,
    });
  }

  async presignProfileImageUpload(
    actingUserId: string,
    dto: PresignProfileImageUploadDto,
  ) {
    const explicitId = dto.creatorProfileId?.trim();

    let creatorProfileId: string;

    if (explicitId) {
      const profile = await this.prisma.creatorProfile.findUnique({
        where: { id: explicitId },
        select: { userId: true },
      });
      if (!profile) {
        throw new NotFoundException('Creator profile not found');
      }
      const ownsProfile = profile.userId === actingUserId;
      const isAdmin = await this.isAdminUser(actingUserId);
      if (!ownsProfile && !isAdmin) {
        throw new ForbiddenException(
          'Not allowed to upload a profile image for this creator profile.',
        );
      }
      creatorProfileId = explicitId;
    } else {
      const profile = await this.prisma.creatorProfile.findUnique({
        where: { userId: actingUserId },
        select: { id: true },
      });
      if (!profile?.id) {
        throw new BadRequestException(
          'Creator profile not found. Pass creatorProfileId when uploading on behalf of another creator (e.g. as admin), or finish profile setup first.',
        );
      }
      creatorProfileId = profile.id;
    }

    const key = this.storage.buildObjectKey({
      kind: 'creator_profile_image',
      userId: actingUserId,
      creatorProfileId,
      contentType: dto.contentType,
    });

    return this.storage.createPresignedPutUpload({
      key,
      contentType: dto.contentType,
      contentLength: dto.contentLength,
    });
  }

  private assertIntroVideoKeyOwner(
    creatorProfileId: string,
    key: string,
  ): void {
    const prefix = `creator-profile/${creatorProfileId}/intro/`;
    if (!key.startsWith(prefix)) {
      throw new BadRequestException('Invalid introVideoKey');
    }
  }

  private assertProfileImageKeyOwner(
    creatorProfileId: string,
    key: string,
  ): void {
    const prefix = `creator-profile/${creatorProfileId}/profile-image/`;
    if (!key.startsWith(prefix)) {
      throw new BadRequestException('Invalid profileImageKey');
    }
  }

  private mapCreatorProfile(
    profile: CreatorProfileWithRelations,
  ): CreatorProfileMapped {
    const packages = profile.packages ?? [];
    return {
      ...profile,
      packages: packages.map(
        ({
          deliverables,
          priceAmount,
          ...rest
        }): CreatorProfileMapped['packages'][number] => ({
          ...rest,
          deliverables: mapJsonDeliverables(deliverables),
          priceAmount:
            typeof priceAmount?.toString === 'function'
              ? priceAmount.toString()
              : String(priceAmount),
        }),
      ),
    };
  }

  private mapCreatorProfileResponseDto(
    profile: CreatorProfileWithRelations,
    orderCounts?: CreatorOrderCounts,
    topReviews: CreatorTopReviewDto[] = [],
    firstOrderFreeEligible?: boolean,
  ): CreatorProfileResponseDto {
    const mapped = this.mapCreatorProfile(profile);

    const dob: Date | null = mapped.dateOfBirth
      ? new Date(mapped.dateOfBirth)
      : null;
    const age =
      dob && !Number.isNaN(dob.getTime()) ? computeAgeYears(dob) : null;
    const ageGroup =
      dob && !Number.isNaN(dob.getTime()) ? computeAgeGroup(dob) : null;
    const dobStr =
      dob && !Number.isNaN(dob.getTime())
        ? dob.toISOString().slice(0, 10)
        : null;

    // `languageSlug` on the sample is a loose reference, not a foreign key, so
    // there is no option row to join. The creator could only have recorded in a
    // language that was on their profile at the time, so resolve the label from
    // profileLanguages and fall back to the raw slug if they have since dropped
    // it -- a clip with an odd label still beats hiding the clip.
    const voiceSampleRow = mapped.voiceSample ?? null;
    const voiceSample = voiceSampleRow
      ? {
          languageSlug: voiceSampleRow.languageSlug,
          languageLabel:
            (mapped.profileLanguages ?? []).find(
              (row: any) => row.option?.slug === voiceSampleRow.languageSlug,
            )?.option?.label ?? voiceSampleRow.languageSlug,
          scriptText: voiceSampleRow.scriptText,
          audioUrl: voiceSampleRow.audioUrl ?? null,
          durationMs: voiceSampleRow.durationMs ?? null,
          createdAt: voiceSampleRow.createdAt,
        }
      : null;

    return {
      id: mapped.id,
      userId: mapped.userId,
      displayName: mapped.displayName,
      publicSlug: mapped.publicSlug,
      publicPageTemplate:
        mapped.publicPageTemplate ?? DEFAULT_PUBLIC_PAGE_TEMPLATE_ID,
      phone: mapped.user?.phone ?? null,
      phoneVerified: mapped.user?.phoneVerified ?? false,
      phoneOtpLastStatus: mapped.user?.phoneOtpLastStatus ?? null,
      introVideoUrl: mapped.introVideoUrl ?? null,
      profileImageUrl: mapped.profileImageUrl ?? null,
      countryName: mapped.countryName ?? null,
      stateName: mapped.stateName ?? null,
      city: mapped.city ?? null,
      bio: mapped.bio ?? null,
      gender: mapped.gender ?? null,
      dateOfBirth: dobStr,
      age,
      ageGroup,
      shippingAddress: mapped.shippingAddress ?? null,
      contactEmail: mapped.contactEmail ?? null,
      instagramUrl: mapped.instagramUrl ?? null,
      youtubeUrl: mapped.youtubeUrl ?? null,
      snapchatUrl: mapped.snapchatUrl ?? null,
      contentVolume: mapped.contentVolume ?? null,
      collaborationCount: mapped.collaborationCount ?? 0,
      travelRadius: mapped.travelRadius ?? null,
      onLocationAvailable: mapped.onLocationAvailable,
      approvalStatus: mapped.creatorApproval?.status,
      completeProfile: mapped.completeProfile ?? false,
      isListed: mapped.isListed ?? false,
      firstOrderFree: !!mapped.firstOrderFreeEnabled,
      firstOrderFreeEligible,
      acceptedGoLivePolicies: Boolean(mapped.goLivePoliciesAcceptedAt),
      rejectionReason: mapped.creatorApproval?.rejectionReason ?? null,
      profileLanguages: (mapped.profileLanguages ?? []).map((row: any) => ({
        id: row.id,
        slug: row.option?.slug ?? '',
        label: row.option?.label ?? '',
      })),
      facetSelections: (mapped.facetSelections ?? []).map((row: any) => ({
        id: row.id,
        dimension: row.option?.dimension,
        slug: row.option?.slug ?? '',
        label: row.option?.label ?? '',
        rank: row.rank ?? 0,
        customLabel: row.customLabel ?? null,
      })),

      restrictions: (mapped.restrictions ?? []).map((r) => ({
        id: r.id,
        restriction: r.restriction,
      })),
      packages: (mapped.packages ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        deliverables: p.deliverables,
        videoLengthSeconds: p.videoLengthSeconds ?? 60,
        priceAmount: p.priceAmount,
        // So the pricing form can show a returning creator the figure they
        // typed rather than its rupee conversion.
        priceCurrency: p.priceCurrency ?? 'INR',
        priceAmountOriginal:
          p.priceAmountOriginal != null ? String(p.priceAmountOriginal) : null,
        deliveryDays: p.deliveryDays,
        maxRevisions: p.maxRevisions ?? 2,
      })),
      addOns: (mapped.addOns ?? []).map((a: any) => ({
        id: a.id,
        name: a.name,
        priceAmount:
          a.priceAmount && typeof a.priceAmount.toString === 'function'
            ? a.priceAmount.toString()
            : a.priceAmount
              ? String(a.priceAmount)
              : '0',
        description: a.description ?? null,
      })),
      avgRating: mapped.stats?.avgRating?.toString() ?? null,
      reviewCount: mapped.stats?.reviewCount ?? 0,
      totalOrders: orderCounts?.totalOrders ?? 0,
      completedOrders: orderCounts?.completedOrders ?? 0,
      totalEarningsPaise: orderCounts?.totalEarningsPaise ?? 0,
      topReviews,
      voiceSample,
    };
  }

  private async countCreatorOrders(
    creatorProfileId: string,
  ): Promise<CreatorOrderCounts> {
    const counts = await this.countCreatorOrdersBatch([creatorProfileId]);
    const existing = counts.get(creatorProfileId) ?? {
      totalOrders: 0,
      completedOrders: 0,
      totalEarningsPaise: 0,
    };

    const paidOutRows = await this.prisma.order.findMany({
      where: {
        creatorId: creatorProfileId,
        status: OrderStatus.CREATOR_PAYMENT_DONE,
      },
      select: { expectedAmountPaise: true },
    });
    existing.totalEarningsPaise = paidOutRows.reduce(
      (sum, row) =>
        sum + creatorPayoutPaiseFromOrderTotal(row.expectedAmountPaise),
      0,
    );
    return existing;
  }

  /**
   * Best-effort buyer the request is acting as, for per-owner "first order
   * free" eligibility. Returns null for guests / non-buyer viewers and never
   * throws — a missing or inaccessible owner just means no eligibility flag.
   */
  private async resolveViewerOrderOwner(
    actorUserId?: string | null,
    brandProfileId?: string | null,
  ): Promise<{ brandId: string | null; agencyId: string | null } | null> {
    if (!actorUserId) return null;
    try {
      const actor = await this.brandAccess.resolveOrderActor({
        actorUserId,
        brandProfileId: brandProfileId ?? null,
      });
      if (actor.agencyId) return { brandId: null, agencyId: actor.agencyId };
      if (actor.brandId) return { brandId: actor.brandId, agencyId: null };
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Among the given creators, which are "first order free" AND the viewing
   * buyer has not yet placed an order with (any order that reached paidAt —
   * free or paid — consumes the promo). Empty set when no buyer viewer.
   */
  private async firstOrderFreeEligibleForOwner(
    owner: { brandId: string | null; agencyId: string | null } | null,
    creatorIds: string[],
  ): Promise<Set<string>> {
    if (!owner?.brandId && !owner?.agencyId) return new Set();
    const ids = [...new Set(creatorIds.filter(Boolean))];
    if (ids.length === 0) return new Set();
    const enabled = await this.prisma.creatorProfile.findMany({
      where: { id: { in: ids }, firstOrderFreeEnabled: true },
      select: { id: true },
    });
    const enabledIds = enabled.map((c) => c.id);
    if (enabledIds.length === 0) return new Set();
    const ownerFilter = owner.agencyId
      ? { agencyId: owner.agencyId }
      : { brandId: owner.brandId! };
    const priorOrders = await this.prisma.order.findMany({
      where: {
        ...ownerFilter,
        creatorId: { in: enabledIds },
        paidAt: { not: null },
      },
      select: { creatorId: true },
      distinct: ['creatorId'],
    });
    const usedIds = new Set(priorOrders.map((o) => o.creatorId));
    return new Set(enabledIds.filter((id) => !usedIds.has(id)));
  }

  /**
   * Public per-buyer "first order free" eligibility lookup for a set of
   * creators. Powers the browse-grid badge overlay: the shared creators list
   * stays cacheable, and this small per-buyer call is layered on top client-
   * side. Returns [] for guests / non-buyer viewers.
   */
  async firstOrderFreeEligibleIds(params: {
    actorUserId?: string | null;
    brandProfileId?: string | null;
    creatorIds: string[];
  }): Promise<string[]> {
    const owner = await this.resolveViewerOrderOwner(
      params.actorUserId,
      params.brandProfileId,
    );
    const set = await this.firstOrderFreeEligibleForOwner(
      owner,
      params.creatorIds,
    );
    return [...set];
  }

  private async countCreatorOrdersBatch(
    creatorProfileIds: string[],
  ): Promise<Map<string, CreatorOrderCounts>> {
    const uniqueIds = [...new Set(creatorProfileIds.filter(Boolean))];
    const counts = new Map<string, CreatorOrderCounts>();
    for (const id of uniqueIds) {
      counts.set(id, {
        totalOrders: 0,
        completedOrders: 0,
        totalEarningsPaise: 0,
      });
    }
    if (uniqueIds.length === 0) {
      return counts;
    }

    // Match the creator orders inbox: unpaid checkout drafts are hidden, and
    // paid orders without a submitted brief are hidden until the brand briefs
    // them — so Total Orders must use the same visibility rules.
    const visibleOrderWhere = {
      creatorId: { in: uniqueIds },
      status: { not: OrderStatus.PENDING_PAYMENT },
      briefSubmittedAt: { not: null },
    } as const;

    const [totalRows, completedRows] = await this.prisma.$transaction([
      this.prisma.order.groupBy({
        by: ['creatorId'],
        where: visibleOrderWhere,
        _count: { _all: true },
        orderBy: { creatorId: 'asc' },
      }),
      this.prisma.order.groupBy({
        by: ['creatorId'],
        where: {
          creatorId: { in: uniqueIds },
          status: { in: CREATOR_COMPLETED_ORDER_STATUSES },
        },
        _count: { _all: true },
        orderBy: { creatorId: 'asc' },
      }),
    ]);

    for (const row of totalRows) {
      const existing = counts.get(row.creatorId);
      if (existing) {
        existing.totalOrders =
          typeof row._count === 'object' ? (row._count._all ?? 0) : 0;
      }
    }
    for (const row of completedRows) {
      const existing = counts.get(row.creatorId);
      if (existing) {
        existing.completedOrders =
          typeof row._count === 'object' ? (row._count._all ?? 0) : 0;
      }
    }

    return counts;
  }

  /**
   * How many wishlists each creator is currently saved to, across every brand
   * and agency.
   *
   * A live count rather than a lifetime tally: un-saving deletes the join row,
   * so the number can go down. Grouped in one query over the `creatorId` index
   * instead of a per-card count, which would be one query per card on a page
   * of twenty.
   */
  private async countCreatorWishlistSavesBatch(
    creatorProfileIds: string[],
  ): Promise<Map<string, number>> {
    const uniqueIds = [...new Set(creatorProfileIds.filter(Boolean))];
    const counts = new Map<string, number>(uniqueIds.map((id) => [id, 0]));
    if (uniqueIds.length === 0) {
      return counts;
    }

    const rows = await this.prisma.brandWishlistCreator.groupBy({
      by: ['creatorId'],
      where: { creatorId: { in: uniqueIds } },
      _count: { _all: true },
      orderBy: { creatorId: 'asc' },
    });

    for (const row of rows) {
      counts.set(
        row.creatorId,
        typeof row._count === 'object' ? (row._count._all ?? 0) : 0,
      );
    }

    return counts;
  }

  private async isAdminUser(userId: string): Promise<boolean> {
    return this.isAdmin(
      userId,
      this.prisma as unknown as PrismaTransactionClient,
    );
  }

  /** Strip direct contact fields from brands and other non-admin viewers (keys omitted from JSON). */
  private redactCreatorContactForViewer(
    dto: CreatorProfileResponseDto,
  ): CreatorProfileResponseDto {
    const {
      phone: _phone,
      phoneVerified: _phoneVerified,
      phoneOtpLastStatus: _phoneOtpLastStatus,
      contactEmail: _contactEmail,
      instagramUrl: _instagramUrl,
      youtubeUrl: _youtubeUrl,
      snapchatUrl: _snapchatUrl,
      totalEarningsPaise: _totalEarningsPaise,
      ...rest
    } = dto;
    // Brands/public never see the creator's real name — expose the opaque
    // public slug as the identifier instead.
    return {
      ...rest,
      displayName: rest.publicSlug,
    } as CreatorProfileResponseDto;
  }

  private async normalizeCreatorAddOns(
    tx: PrismaTransactionClient,
    addOns: {
      slug: string;
      priceAmount: string;
      description?: string;
    }[],
  ): Promise<
    {
      name: string;
      priceAmount: Prisma.Decimal;
      description: string | null;
    }[]
  > {
    const options = (await (tx as any).creatorAddOnOption.findMany({
      select: {
        slug: true,
        name: true,
        fixedPrice: true,
        minPrice: true,
        stepPrice: true,
      },
    })) as Array<{
      slug: string;
      name: string;
      fixedPrice: number | null;
      minPrice: number | null;
      stepPrice: number | null;
    }>;
    const bySlug = new Map<string, (typeof options)[number]>(
      options.map((o) => [o.slug, o]),
    );

    return addOns.map((a) => {
      const slug = String(a.slug ?? '').trim();
      const rule = bySlug.get(slug);
      if (rule == null) {
        throw new BadRequestException('Invalid add-on.');
      }

      const n = Number(a.priceAmount);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
        throw new BadRequestException(
          'Add-on priceAmount must be a whole number.',
        );
      }

      if (rule.fixedPrice != null) {
        if (n !== rule.fixedPrice) {
          throw new BadRequestException(
            `"${rule.name}" price must be exactly ${rule.fixedPrice}.`,
          );
        }
      } else {
        const min = rule.minPrice ?? 0;
        const step = rule.stepPrice ?? 1;
        if (n < min || n % step !== 0) {
          throw new BadRequestException(
            `"${rule.name}" price must be >= ${min} and in steps of ${step}.`,
          );
        }
      }

      return {
        name: rule.name,
        priceAmount: new Prisma.Decimal(String(n)),
        description: a.description ?? null,
      };
    });
  }

  private async isAdmin(
    userId: string,
    tx: PrismaTransactionClient,
  ): Promise<boolean> {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        primaryRole: { select: { name: true } },
        userRoles: { select: { role: { select: { name: true } } } },
      },
    });

    if (!user) return false;
    if (user.primaryRole?.name === RoleName.ADMIN) return true;
    return (
      user.userRoles?.some((ur) => ur.role?.name === RoleName.ADMIN) ?? false
    );
  }

  private normalizeUniqueStrings(values: string[] | undefined): string[] {
    if (!values?.length) return [];
    return [...new Set(values.map((v) => v.trim()).filter(Boolean))];
  }

  // OTP gate temporarily disabled — re-enable before profile edits require verified phone.
  // private async assertPhoneVerifiedForCreator(userId: string): Promise<void> {
  //   const u = await this.prisma.user.findUnique({
  //     where: { id: userId },
  //     select: { phoneVerified: true, phone: true },
  //   });
  //   if (!u?.phoneVerified || !u?.phone?.trim()) {
  //     throw new BadRequestException(
  //       'Verify your mobile number before managing a creator profile.',
  //     );
  //   }
  // }

  private async syncUserDisplayName(
    tx: PrismaTransactionClient,
    userId: string,
    displayName: string,
  ): Promise<void> {
    const trimmed = displayName.trim();
    if (!trimmed) return;
    await tx.user.update({
      where: { id: userId },
      data: { name: trimmed },
    });
  }

  /**
   * Persists phone on User. If the E.164 value differs from the stored number,
   * clears verification and OTP attempt metadata so the new number must be verified.
   */
  private async syncUserPhoneIfChanged(
    tx: PrismaTransactionClient,
    userId: string,
    phone: string,
  ): Promise<void> {
    const trimmed = phone.trim();
    const current = await tx.user.findUnique({
      where: { id: userId },
      select: { phone: true },
    });
    const prev = current?.phone?.trim() ?? '';
    if (prev === trimmed) {
      return;
    }

    await tx.user.update({
      where: { id: userId },
      data: {
        phone: trimmed,
        phoneVerified: false,
        phoneOtpFailedAttempts: 0,
        phoneOtpLastAttemptAt: null,
        phoneOtpLastStatus: null,
        phoneOtpLastPhone: null,
      },
    });
  }

  /**
   * Sync the profile's contact email to the account login email (User.email).
   * Login looks the account up by lowercased email, so the value is normalized
   * to lowercase. Rejects a value already used by another account (email is
   * unique) and clears emailVerified on change, mirroring the phone sync.
   */
  private async syncUserEmailIfChanged(
    tx: PrismaTransactionClient,
    userId: string,
    email: string,
  ): Promise<void> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return;

    const current = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if ((current?.email?.trim().toLowerCase() ?? '') === normalized) {
      return;
    }

    const existing = await tx.user.findUnique({
      where: { email: normalized },
      select: { id: true },
    });
    if (existing && existing.id !== userId) {
      throw new ConflictException(
        'That email is already in use by another account',
      );
    }

    await tx.user.update({
      where: { id: userId },
      data: { email: normalized, emailVerified: false },
    });
  }

  private async resolveFacetSelectionRows(
    tx: PrismaTransactionClient,
    selections: {
      dimension: CreatorFacetDimension;
      slug: string;
      rank?: number;
      customLabel?: string;
    }[],
  ): Promise<{ optionId: string; rank: number; customLabel: string | null }[]> {
    if (!selections.length) return [];

    // Single-select dimensions accept at most one selection.
    const singleSelect = new Set<CreatorFacetDimension>([
      CreatorFacetDimension.CREATOR_TYPE,
      CreatorFacetDimension.OCCUPATION,
      CreatorFacetDimension.APPEARANCE,
    ]);
    const perDimension = new Map<CreatorFacetDimension, number>();
    let nichePrimary = 0;
    let nicheSecondary = 0;

    const seen = new Set<string>();
    const rows: {
      optionId: string;
      rank: number;
      customLabel: string | null;
    }[] = [];

    for (const s of selections) {
      if (s.dimension === CreatorFacetDimension.LANGUAGE) {
        throw new BadRequestException(
          'Use profileLanguages for LANGUAGE options, not facetSelections.',
        );
      }
      const key = `${s.dimension}:${s.slug}`;
      if (seen.has(key)) continue;

      // "Other" carries a free-text label; everything else must not. A blank
      // "Other" (creator picked it but hasn't typed yet on a draft save) is
      // dropped rather than rejected — go-live completeness still catches the
      // resulting missing selection.
      let customLabel: string | null = null;
      if (s.slug === 'other') {
        const trimmed = (s.customLabel ?? '').trim();
        if (!trimmed) continue;
        customLabel = trimmed.slice(0, 40);
      }

      seen.add(key);

      const opt = await tx.creatorFacetOption.findUnique({
        where: { dimension_slug: { dimension: s.dimension, slug: s.slug } },
      });
      if (!opt) {
        throw new BadRequestException(
          `Unknown facet option ${s.dimension} / ${s.slug}`,
        );
      }

      // Rank is only meaningful for the niche dimension; force 0 elsewhere.
      let rank = 0;
      if (s.dimension === CreatorFacetDimension.CONTENT_CATEGORY) {
        rank = s.rank ?? 0;
        if (rank === 0) nichePrimary += 1;
        else nicheSecondary += 1;
      }

      if (singleSelect.has(s.dimension)) {
        const count = (perDimension.get(s.dimension) ?? 0) + 1;
        perDimension.set(s.dimension, count);
        if (count > 1) {
          throw new BadRequestException(
            `Only one ${s.dimension} selection is allowed.`,
          );
        }
      }

      rows.push({ optionId: opt.id, rank, customLabel });
    }

    if (nichePrimary > 1) {
      throw new BadRequestException('Only one primary niche is allowed.');
    }
    if (nicheSecondary > 2) {
      throw new BadRequestException(
        'At most two secondary niches are allowed.',
      );
    }

    return rows;
  }

  private async resolveLanguageRows(
    tx: PrismaTransactionClient,
    inputs: { slug: string }[],
  ): Promise<{ optionId: string }[]> {
    const out: { optionId: string }[] = [];
    const seen = new Set<string>();
    for (const row of inputs) {
      if (seen.has(row.slug)) continue;
      seen.add(row.slug);
      const opt = await tx.creatorFacetOption.findUnique({
        where: {
          dimension_slug: {
            dimension: CreatorFacetDimension.LANGUAGE,
            slug: row.slug,
          },
        },
      });
      if (!opt) {
        throw new BadRequestException(`Unknown language slug: ${row.slug}`);
      }
      out.push({ optionId: opt.id });
    }
    return out;
  }

  private async replaceFacetSelections(
    tx: PrismaTransactionClient,
    creatorProfileId: string,
    rows: { optionId: string; rank: number; customLabel: string | null }[],
  ): Promise<void> {
    await tx.creatorProfileFacetSelection.deleteMany({
      where: { creatorProfileId },
    });
    if (rows.length === 0) return;
    await tx.creatorProfileFacetSelection.createMany({
      data: rows.map((r) => ({
        creatorProfileId,
        optionId: r.optionId,
        rank: r.rank,
        customLabel: r.customLabel,
      })),
      skipDuplicates: true,
    });
  }

  private async replaceProfileLanguages(
    tx: PrismaTransactionClient,
    creatorProfileId: string,
    rows: { optionId: string }[],
  ): Promise<void> {
    await tx.creatorProfileLanguage.deleteMany({
      where: { creatorProfileId },
    });
    if (rows.length === 0) return;
    await tx.creatorProfileLanguage.createMany({
      data: rows.map((r) => ({
        creatorProfileId,
        optionId: r.optionId,
      })),
      skipDuplicates: true,
    });
  }

  async listFacetOptions(): Promise<CreatorFacetOptionsResponseDto> {
    const options = await this.prisma.creatorFacetOption.findMany({
      where: { status: 'active' },
      orderBy: [{ dimension: 'asc' }, { sortOrder: 'asc' }],
    });
    const optionsByDimension = options.reduce(
      (acc, o) => {
        (acc[o.dimension] ??= []).push({
          slug: o.slug,
          label: o.label,
          sortOrder: o.sortOrder,
        });
        return acc;
      },
      {} as CreatorFacetOptionsResponseDto['optionsByDimension'],
    );

    return { optionsByDimension };
  }

  async listCreatorLanguageOptions(): Promise<CreatorLanguageOptionsResponseDto> {
    const options = await this.prisma.creatorFacetOption.findMany({
      where: { dimension: CreatorFacetDimension.LANGUAGE },
      orderBy: { sortOrder: 'asc' },
      select: { slug: true, label: true, sortOrder: true },
    });
    return {
      languages: options.map((o) => ({
        slug: o.slug,
        label: o.label,
        sortOrder: o.sortOrder,
      })),
    };
  }

  async listAddOnOptions(): Promise<CreatorAddOnOptionsResponseDto> {
    const options = await (this.prisma as any).creatorAddOnOption.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        slug: true,
        name: true,
        sortOrder: true,
        mandatory: true,
        fixedPrice: true,
        minPrice: true,
        stepPrice: true,
      },
    });
    return { options };
  }

  /**
   * Creates creator profile + CREATOR role inside an existing transaction (signup only).
   * Profile details (DOB, gender, location, bio, categories, portfolio) are filled
   * later via updateCreatorProfile / Edit Profile.
   */
  async createCreatorProfileInTransaction(
    tx: PrismaTransactionClient,
    userId: string,
    input: CreateCreatorProfileAtSignupInput,
  ): Promise<string> {
    const creatorRole = await tx.role.findUnique({
      where: { name: RoleName.CREATOR },
      select: { id: true },
    });
    if (!creatorRole) {
      throw new NotFoundException('CREATOR role not configured');
    }

    const existing = await tx.creatorProfile.findUnique({
      where: { userId },
    });
    if (existing) {
      throw new ConflictException('Creator profile already exists');
    }

    const account = await tx.user.findUnique({
      where: { id: userId },
      select: {
        primaryRole: { select: { name: true } },
        brandProfile: { select: { id: true } },
      },
    });
    if (
      account?.brandProfile ||
      account?.primaryRole?.name === RoleName.BRAND ||
      account?.primaryRole?.name === RoleName.AGENCY ||
      account?.primaryRole?.name === RoleName.ADMIN
    ) {
      throw new ConflictException(
        'This email is already registered with another account type. Use a different email for a creator account.',
      );
    }

    await this.syncUserDisplayName(tx, userId, input.displayName);

    const publicSlug = await allocateUniqueCreatorPublicSlug(tx);

    const creatorProfile = await tx.creatorProfile.create({
      data: {
        userId,
        displayName: input.displayName.trim(),
        publicSlug,
        contactEmail: input.contactEmail.trim(),
        metaFbp: input.metaFbp?.trim() || null,
        metaFbc: input.metaFbc?.trim() || null,
        metaSignupIp: input.metaSignupIp?.trim() || null,
        metaSignupUserAgent: input.metaSignupUserAgent?.trim() || null,
        emailNotificationsEnabled: true,
        whatsappNotificationsEnabled: true,
        creatorApproval: {
          create: {},
        },
      },
    });

    await tx.userRole.upsert({
      where: { userId_roleId: { userId, roleId: creatorRole.id } },
      create: { userId, roleId: creatorRole.id },
      update: {},
    });

    await tx.user.update({
      where: { id: userId },
      data: { primaryRoleId: creatorRole.id } as any,
    });

    return creatorProfile.id;
  }

  async listCreators(
    query: ListCreatorsQueryDto,
    viewer?: { actorUserId?: string | null; brandProfileId?: string | null },
  ): Promise<CreatorsPublicListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 4;
    const skip = (page - 1) * limit;
    const now = new Date();

    // One typed box covers country, state and city, so the term is resolved to
    // the widest level it names before the filter is built.
    const location = await this.resolveLocationTerm(query.city);
    const where = buildListCreatorsWhere(query, {
      requireApproved: true,
      locationCountryName: location.countryName,
      locationStateName: location.stateName,
    });
    const include = buildCreatorListRelationsInclude(query);
    const activeFeaturedWhere = buildActiveFeaturedCreatorWhere(where, now);
    const nonFeaturedWhere = buildNonFeaturedCreatorWhere(where, now);

    if (process.env.DEBUG_CREATORS_LIST === '1') {
      this.logger.debug(
        `listCreators query=${JSON.stringify(query)} where=${JSON.stringify(where)}`,
      );
    }

    const [total, featuredTotal] = await this.prisma.$transaction([
      this.prisma.creatorProfile.count({ where }),
      this.prisma.creatorProfile.count({ where: activeFeaturedWhere }),
    ]);

    const featuredSkip = Math.min(skip, featuredTotal);
    const featuredTake = Math.max(
      0,
      Math.min(limit, featuredTotal - featuredSkip),
    );
    const regularSkip = Math.max(0, skip - featuredTotal);
    const regularTake = Math.max(0, limit - featuredTake);

    const featuredRowsPromise =
      featuredTake > 0
        ? this.prisma.creatorFeature.findMany({
            where: {
              creator: where,
              OR: [{ featuredUntil: null }, { featuredUntil: { gt: now } }],
            },
            take: featuredTake,
            skip: featuredSkip,
            orderBy: [{ rank: 'asc' }, { createdAt: 'asc' }],
            select: {
              creator: {
                select: { ...CREATOR_LIST_BASE_SELECT, ...include } as any,
              },
            },
          })
        : Promise.resolve([] as Array<{ creator: any | null }>);

    const regularItemsPromise =
      regularTake > 0
        ? this.prisma.creatorProfile.findMany({
            where: nonFeaturedWhere,
            take: regularTake,
            skip: regularSkip,
            orderBy: { createdAt: 'desc' },
            select: { ...CREATOR_LIST_BASE_SELECT, ...include } as any,
          })
        : Promise.resolve([] as any[]);

    const [featuredRows, regularItems] = await Promise.all([
      featuredRowsPromise,
      regularItemsPromise,
    ]);

    const items = [
      ...featuredRows
        .map((row) => row.creator)
        .filter((profile): profile is NonNullable<typeof profile> => !!profile),
      ...regularItems,
    ];

    const [orderCountsByCreatorId, savedCountByCreatorId, travelOptionName] =
      await Promise.all([
        this.countCreatorOrdersBatch(items.map((profile) => profile.id)),
        this.countCreatorWishlistSavesBatch(items.map((profile) => profile.id)),
        this.onLocationShootOptionName(),
      ]);

    const viewerOwner = await this.resolveViewerOrderOwner(
      viewer?.actorUserId,
      viewer?.brandProfileId,
    );
    const eligibleFreeCreatorIds = await this.firstOrderFreeEligibleForOwner(
      viewerOwner,
      items.map((profile) => profile.id),
    );

    const response: CreatorsPublicListResponseDto = {
      items: items.map((p) =>
        this.mapCreatorPublicListItemDto(
          p,
          orderCountsByCreatorId.get(p.id),
          viewerOwner ? eligibleFreeCreatorIds : undefined,
          savedCountByCreatorId.get(p.id),
          travelOptionName,
        ),
      ),
      total,
      page,
      limit,
    };

    return response;
  }

  /**
   * What a typed location term names, widest first: a country, else a state,
   * else nothing (the caller then treats it as a city). Both lookups are exact
   * — a substring would read a half-typed "Pun" as Punjab and bury Pune.
   *
   * Country and state are matched against what listed creators actually store,
   * so this works for anywhere a creator can pick rather than only the places
   * a catalog knows. The India-only state catalog is consulted last, purely
   * for its aliases: "Orissa" is nobody's stored state name, but it is Odisha.
   */
  private async resolveLocationTerm(term: string | undefined): Promise<{
    countryName: string | null;
    stateName: string | null;
  }> {
    const trimmed = term?.trim();
    if (!trimmed) return { countryName: null, stateName: null };

    const match = { equals: trimmed, mode: 'insensitive' as const };
    const [country, state] = await this.prisma.$transaction([
      this.prisma.creatorProfile.findFirst({
        where: { isListed: true, countryName: match },
        select: { countryName: true },
      }),
      this.prisma.creatorProfile.findFirst({
        where: { isListed: true, stateName: match },
        select: { stateName: true },
      }),
    ]);

    if (country?.countryName) {
      return { countryName: country.countryName, stateName: null };
    }
    if (state?.stateName) {
      return { countryName: null, stateName: state.stateName };
    }

    return {
      countryName: null,
      stateName: await this.cities.resolveStateToCanonical(trimmed),
    };
  }

  /** Approved creators only; preserves caller order and skips missing/unapproved ids. */
  async getApprovedPublicListItemsByIds(
    orderedCreatorIds: string[],
  ): Promise<CreatorPublicListItemDto[]> {
    const uniqueIds = [...new Set(orderedCreatorIds.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return [];
    }

    const profiles = await this.prisma.creatorProfile.findMany({
      where: {
        id: { in: uniqueIds },
        isListed: true,
        // A ban does not clear isListed, so wishlists and curated boards would
        // keep serving a banned creator to brands without this.
        ...notBannedCreatorWhere(),
      },
      include: creatorProfileWithRelationsInclude as any,
    });

    const byId = new Map(profiles.map((profile) => [profile.id, profile]));
    const orderedProfiles = orderedCreatorIds
      .map((id) => byId.get(id))
      .filter((profile): profile is (typeof profiles)[number] => !!profile);

    const [orderCountsByCreatorId, savedCountByCreatorId, travelOptionName] =
      await Promise.all([
        this.countCreatorOrdersBatch(
          orderedProfiles.map((profile) => profile.id),
        ),
        this.countCreatorWishlistSavesBatch(
          orderedProfiles.map((profile) => profile.id),
        ),
        this.onLocationShootOptionName(),
      ]);

    return orderedProfiles.map((profile) =>
      this.mapCreatorPublicListItemDto(
        profile,
        orderCountsByCreatorId.get(profile.id),
        undefined,
        savedCountByCreatorId.get(profile.id),
        travelOptionName,
      ),
    );
  }

  async listSuggestedCreators(
    anchorCreatorId: string,
  ): Promise<SuggestedCreatorsResponseDto> {
    const anchor = await this.prisma.creatorProfile.findUnique({
      where: { id: anchorCreatorId },
      include: {
        creatorApproval: { select: { status: true } },
        facetSelections: {
          where: {
            option: { dimension: CreatorFacetDimension.CONTENT_CATEGORY },
          },
          include: {
            option: { select: { slug: true } },
          },
        },
      },
    });

    if (!anchor) {
      throw new NotFoundException('Creator not found');
    }

    const approvalStatus = anchor.creatorApproval?.status;
    if (approvalStatus !== ApprovalStatus.APPROVED) {
      throw new NotFoundException('Creator not found');
    }

    const categorySlugs = (anchor.facetSelections ?? [])
      .map((row: { option?: { slug?: string } | null }) => row.option?.slug)
      .filter(
        (s: unknown): s is string => typeof s === 'string' && s.length > 0,
      );

    if (categorySlugs.length === 0) {
      return { items: [] };
    }

    const rows = await this.prisma.creatorProfile.findMany({
      where: {
        AND: [
          { id: { not: anchorCreatorId } },
          { isListed: true },
          notBannedCreatorWhere(),
          {
            facetSelections: {
              some: {
                option: {
                  dimension: CreatorFacetDimension.CONTENT_CATEGORY,
                  slug: { in: categorySlugs },
                },
              },
            },
          },
        ],
      },
      take: 5,
      orderBy: [{ collaborationCount: 'desc' }, { updatedAt: 'desc' }],
      include: {
        packages: {
          select: { priceAmount: true },
          take: 1,
        },
        facetSelections: {
          where: {
            option: { dimension: CreatorFacetDimension.CONTENT_CATEGORY },
          },
          include: {
            option: { select: { slug: true, label: true } },
          },
        },
        portfolioVideos: {
          where: {
            visibilityStatus: PortfolioVisibilityStatus.PUBLIC,
            ...playableAssetWhere(),
          },
          // `firstPortfolioVideo` below: the first tile of the creator's own
          // arrangement (see CreatorPortfolioVideo.position).
          orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
          take: 1,
          select: {
            id: true,
            creatorId: true,
            videoUrl: true,
            thumbnailUrl: true,
          },
        },
      },
    });

    return {
      items: rows.map((p) => this.mapSuggestedCreatorListItemDto(p)),
    };
  }

  private mapSuggestedCreatorListItemDto(
    profile: any,
  ): SuggestedCreatorListItemDto {
    const pkg = Array.isArray(profile.packages) ? profile.packages[0] : null;
    const rawPrice = pkg?.priceAmount;
    let priceAmount: string | null = null;
    if (rawPrice !== undefined && rawPrice !== null) {
      priceAmount =
        typeof rawPrice?.toString === 'function'
          ? rawPrice.toString()
          : String(rawPrice);
    }

    const contentCategories = Array.isArray(profile.facetSelections)
      ? profile.facetSelections
          .map((row: any) => ({
            slug: String(row?.option?.slug ?? ''),
            label: String(row?.option?.label ?? ''),
          }))
          .filter((x: { slug: string }) => x.slug)
      : [];

    const v = Array.isArray(profile.portfolioVideos)
      ? profile.portfolioVideos[0]
      : null;
    const firstPortfolioVideo = v
      ? {
          id: v.id,
          creatorId: v.creatorId,
          videoUrl: v.videoUrl,
          thumbnailUrl: v.thumbnailUrl ?? null,
        }
      : null;

    return {
      id: profile.id,
      // Opaque handle only — never the creator's real name.
      creatorName: String(profile.publicSlug ?? ''),
      contentCategories,
      priceAmount,
      city: profile.city ?? null,
      firstPortfolioVideo,
    };
  }

  /**
   * The catalog name behind the on-location shoot slug.
   *
   * One lookup per listing rather than one per card: `CreatorAddOn` carries no
   * slug, so matching a creator's add-on to the catalog option means matching
   * on name, and the name is the same for everyone on the page.
   */
  private async onLocationShootOptionName(): Promise<string | null> {
    const option = await this.prisma.creatorAddOnOption.findUnique({
      where: { slug: ON_LOCATION_SHOOT_OPTION_SLUG },
      select: { name: true },
    });
    return option?.name ?? null;
  }

  private mapCreatorPublicListItemDto(
    profile: any,
    orderCounts?: CreatorOrderCounts,
    eligibleFreeCreatorIds?: Set<string>,
    savedCount?: number,
    onLocationShootOptionName?: string | null,
  ): CreatorPublicListItemDto {
    const portfolioVideos: CreatorPublicListPortfolioVideoDto[] = Array.isArray(
      profile.portfolioVideos,
    )
      ? profile.portfolioVideos.map((v: any) => ({
          id: v.id,
          creatorId: v.creatorId,
          videoUrl: v.videoUrl,
          thumbnailUrl: v.thumbnailUrl ?? null,
          createdAt: v.createdAt,
        }))
      : [];

    const dob: Date | null = profile.dateOfBirth
      ? new Date(profile.dateOfBirth)
      : null;
    const age =
      dob && !Number.isNaN(dob.getTime()) ? computeAgeYears(dob) : null;

    const profileLanguages = Array.isArray(profile.profileLanguages)
      ? profile.profileLanguages
          .map((row: any) => ({
            slug: String(row?.option?.slug ?? ''),
            label: String(row?.option?.label ?? ''),
          }))
          .filter((x: any) => x.slug)
      : [];

    // rank carries the creator's own niche ordering (0 = primary), which the
    // card reads to lead with one category and show two behind it. Sorted here
    // as well as in the query so a caller whose include forgot the orderBy
    // still gets primary-first.
    const facetSelections = Array.isArray(profile.facetSelections)
      ? profile.facetSelections
          .map((row: any) => ({
            dimension: row?.option?.dimension,
            slug: String(row?.option?.slug ?? ''),
            label: String(row?.option?.label ?? ''),
            rank: typeof row?.rank === 'number' ? row.rank : 0,
          }))
          .filter((x: any) => x.slug && x.dimension)
          .sort((a, b) => a.rank - b.rank)
      : [];

    const availability = mapUnavailabilityToPublicAvailability(
      profile.unavailability ?? null,
    );

    return {
      id: profile.id,
      // Brands see the opaque public slug, never the creator's real name.
      name: profile.publicSlug,
      introVideoUrl: profile.introVideoUrl ?? null,
      previewVideoUrl: profile.previewVideoUrl ?? null,
      profileImageUrl: profile.profileImageUrl ?? null,
      city: profile.city ?? null,
      countryName: profile.countryName ?? null,
      stateName: profile.stateName ?? null,
      bio: profile.bio ?? null,
      gender: profile.gender ?? null,
      age,
      contentVolume: profile.contentVolume ?? null,
      collaborationCount: profile.collaborationCount ?? 0,
      onLocationAvailable: !!profile.onLocationAvailable,
      onLocationShootAvailable: offersOnLocationShoot(
        profile.addOns,
        onLocationShootOptionName,
      ),
      firstOrderFree: !!profile.firstOrderFreeEnabled,
      firstOrderFreeEligible: eligibleFreeCreatorIds
        ? eligibleFreeCreatorIds.has(profile.id)
        : undefined,
      languages: profileLanguages.map((l) => l.label),
      profileLanguages,
      facetSelections,
      restrictions: Array.isArray(profile.restrictions)
        ? profile.restrictions
            .map((r: any) => r?.restriction)
            .filter((v: unknown): v is string => typeof v === 'string')
        : [],
      packages: Array.isArray(profile.packages)
        ? profile.packages.map((pkg: any) => {
            const deliverables = Array.isArray(pkg?.deliverables)
              ? pkg.deliverables
              : [];
            const basicEditing = deliverables.some(
              (d: unknown) => d === 'Basic editing',
            );
            return {
              name: String(pkg?.name ?? ''),
              priceAmount:
                pkg?.priceAmount?.toString?.() ??
                (typeof pkg?.priceAmount === 'string' ? pkg.priceAmount : ''),
              deliveryDays:
                typeof pkg?.deliveryDays === 'number' ? pkg.deliveryDays : 0,
              basicEditing: basicEditing,
            };
          })
        : [],
      portfolioVideos,
      avgRating: profile.stats?.avgRating?.toString() ?? null,
      reviewCount: profile.stats?.reviewCount ?? 0,
      totalOrders: orderCounts?.totalOrders ?? 0,
      completedOrders: orderCounts?.completedOrders ?? 0,
      savedCount: savedCount ?? 0,
      available: availability.available,
      unavailableFrom: availability.startsOn,
      unavailableTo: availability.endsOn,
    };
  }

  async getCreatorById(
    viewerUserId: string | null,
    id: string,
    brandProfileId?: string | null,
  ): Promise<CreatorProfileResponseDto> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { id },
      include: creatorProfileWithRelationsInclude as any,
    });

    if (!profile) {
      throw new NotFoundException('Creator not found');
    }

    const approval = (
      profile as typeof profile & {
        creatorApproval?: { status: ApprovalStatus } | null;
      }
    ).creatorApproval;
    const status = approval?.status;
    const isApproved = status === ApprovalStatus.APPROVED;
    const isOwner = viewerUserId !== null && profile.userId === viewerUserId;
    const admin =
      viewerUserId !== null && (await this.isAdminUser(viewerUserId));

    if (!isApproved && !isOwner && !admin) {
      throw new NotFoundException('Creator not found');
    }

    // A ban hides the profile from everyone but its owner and admins, with the
    // same 404 an unapproved profile gets: the public page and the brand-facing
    // drawer both come through here, so one check covers both. The creator
    // keeps their own account and can still see their profile while banned.
    if (isCreatorBanned(profile) && !isOwner && !admin) {
      throw new NotFoundException('Creator not found');
    }

    const [orderCounts, topReviews] = await Promise.all([
      this.countCreatorOrders(profile.id),
      this.creatorReviews.listTopForCreator({ creatorId: profile.id }),
    ]);
    const viewerOwner = await this.resolveViewerOrderOwner(
      viewerUserId,
      brandProfileId,
    );
    const firstOrderFreeEligible = viewerOwner
      ? (
          await this.firstOrderFreeEligibleForOwner(viewerOwner, [profile.id])
        ).has(profile.id)
      : undefined;
    const dto = this.mapCreatorProfileResponseDto(
      profile,
      orderCounts,
      topReviews,
      firstOrderFreeEligible,
    );
    if (isOwner || admin) {
      return dto;
    }
    return this.redactCreatorContactForViewer(dto);
  }

  async getCreatorByPublicSlug(
    viewerUserId: string | null,
    slug: string,
    brandProfileId?: string | null,
  ): Promise<CreatorProfileResponseDto> {
    const normalized = normalizeCreatorPublicProfileSlug(slug);
    if (!normalized) {
      throw new NotFoundException('Creator not found');
    }

    // Either slug resolves: the opaque `publicSlug` keeps working forever so
    // links already shared don't break, and `publicNameSlug` is the canonical
    // URL once an admin reveals the name. The caller redirects to
    // `publicNameSlug` when the request came in on the opaque one.
    const profile = await this.prisma.creatorProfile.findFirst({
      where: {
        OR: [{ publicNameSlug: normalized }, { publicSlug: normalized }],
      },
      select: {
        id: true,
        displayName: true,
        publicNameSlug: true,
      },
    });
    if (!profile) {
      throw new NotFoundException('Creator not found');
    }

    const dto = await this.getCreatorById(
      viewerUserId,
      profile.id,
      brandProfileId,
    );

    // The revealed name rides on this endpoint ONLY, and only once an admin
    // has set a name slug. Every other surface (orders, chat, the brand
    // browse drawer) goes through getCreatorById, which keeps the creator
    // anonymous. The name is read live off `displayName` — there is no second
    // copy of it to fall out of step with the profile.
    return {
      ...dto,
      publicDisplayName: profile.publicNameSlug ? profile.displayName : null,
      publicNameSlug: profile.publicNameSlug ?? null,
    };
  }

  /**
   * Show (or hide) a creator's real name on their public profile page.
   *
   * Revealing mints a URL slug from the creator's own `displayName` and makes
   * it the canonical public URL; hiding clears the slug and the page goes back
   * to the anonymous niche headline on its opaque slug. `publicSlug` is never
   * rewritten either way, so links already shared keep resolving.
   */
  async setCreatorPublicNameRevealed(
    creatorProfileId: string,
    reveal: boolean,
  ): Promise<AdminCreatorPublicNameResultDto> {
    const existing = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: { id: true, publicSlug: true, displayName: true },
    });
    if (!existing) {
      throw new NotFoundException('Creator not found');
    }

    if (!reveal) {
      await this.prisma.creatorProfile.update({
        where: { id: creatorProfileId },
        data: { publicNameSlug: null },
        select: { id: true },
      });
      return {
        id: existing.id,
        publicNameRevealed: false,
        publicDisplayName: null,
        publicNameSlug: null,
        publicSlug: existing.publicSlug,
        canonicalSlug: existing.publicSlug,
        publicNameShared: false,
      };
    }

    const nameSlug = await allocateUniqueCreatorPublicNameSlug(
      this.prisma as unknown as Parameters<
        typeof allocateUniqueCreatorPublicNameSlug
      >[0],
      existing.displayName,
      creatorProfileId,
    );
    if (!nameSlug) {
      // e.g. a profile name that is only emoji or punctuation — there is no
      // URL to make from it, so the reveal cannot go ahead.
      throw new BadRequestException(
        "This creator's name has no letters or digits to build a URL from.",
      );
    }

    const updated = await this.prisma.creatorProfile.update({
      where: { id: creatorProfileId },
      data: { publicNameSlug: nameSlug },
      select: { id: true, publicSlug: true, displayName: true, publicNameSlug: true },
    });

    return {
      id: updated.id,
      publicNameRevealed: true,
      publicDisplayName: updated.displayName,
      publicNameSlug: updated.publicNameSlug,
      publicSlug: updated.publicSlug,
      canonicalSlug: updated.publicNameSlug ?? updated.publicSlug,
      publicNameShared: isSharedCreatorPublicName(
        updated.displayName,
        updated.publicNameSlug,
      ),
    };
  }

  private mapPendingCreatorApprovalListItem(
    profile: CreatorProfileWithRelations,
  ): PendingCreatorApprovalListItemDto {
    const dob: Date | null = profile.dateOfBirth
      ? new Date(profile.dateOfBirth)
      : null;
    const age =
      dob && !Number.isNaN(dob.getTime()) ? computeAgeYears(dob) : null;

    const contentCategories = (profile.facetSelections ?? [])
      .filter(
        (row: { option?: { dimension?: CreatorFacetDimension } }) =>
          row.option?.dimension === CreatorFacetDimension.CONTENT_CATEGORY,
      )
      .map((row: { option?: { slug?: string; label?: string } }) => ({
        slug: row.option?.slug ?? '',
        label: row.option?.label ?? '',
      }))
      .filter((c: { slug: string }) => c.slug.length > 0);

    const portfolioVideos = (profile.portfolioVideos ?? []).map(
      (v: {
        id: string;
        creatorId: string;
        videoUrl: string;
        thumbnailUrl?: string | null;
        createdAt: Date;
      }) => ({
        id: v.id,
        creatorId: v.creatorId,
        videoUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl ?? null,
        createdAt: v.createdAt,
      }),
    );

    return {
      id: profile.id,
      userId: profile.userId,
      displayName: profile.displayName,
      phone: profile.user?.phone ?? null,
      phoneVerified: profile.user?.phoneVerified ?? false,
      contactEmail: profile.contactEmail ?? null,
      city: profile.city ?? null,
      stateName: profile.stateName ?? null,
      countryName: profile.countryName ?? null,
      bio: profile.bio ?? null,
      gender: profile.gender ?? null,
      age,
      instagramUrl: profile.instagramUrl ?? null,
      driveLink: profile.driveLink ?? null,
      contentCategories,
      portfolioVideos,
      approvalStatus: profile.creatorApproval?.status ?? ApprovalStatus.PENDING,
      submittedAt: profile.createdAt,
    };
  }

  private mapAdminCreatorListItem(
    profile: CreatorProfileWithRelations,
  ): AdminCreatorListItemDto {
    const base = this.mapPendingCreatorApprovalListItem(profile);
    const startingPkg = profile.packages?.[0];
    const instagram = profile.socialConnections?.[0];
    const now = new Date();
    const isFeatured =
      !!profile.feature &&
      (!profile.feature.featuredUntil ||
        new Date(profile.feature.featuredUntil).getTime() > now.getTime());

    return {
      ...base,
      profileImageUrl: profile.profileImageUrl ?? null,
      completeProfile: profile.completeProfile ?? false,
      isListed: profile.isListed ?? false,
      // The ban window, not a stored flag: `isListed` above is untouched by a
      // ban, so the row needs the dates to tell a banned creator from a live
      // one and to show when the ban lifts.
      banned: isCreatorBanned(profile, now),
      bannedUntil: profile.bannedUntil ?? null,
      bannedReason: profile.bannedReason ?? null,
      bannedDays: profile.bannedDays ?? null,
      utmSource: profile.utmSource ?? null,
      utmMedium: profile.utmMedium ?? null,
      utmCampaign: profile.utmCampaign ?? null,
      isFeatured,
      firstOrderFreeEnabled: profile.firstOrderFreeEnabled ?? false,
      featureRank: profile.feature?.rank ?? null,
      featuredUntil: profile.feature?.featuredUntil ?? null,
      rejectionReason: profile.creatorApproval?.rejectionReason ?? null,
      rejectedAt:
        base.approvalStatus === ApprovalStatus.REJECTED
          ? (profile.creatorApproval?.approvedAt ?? null)
          : null,
      approvedAt: this.mapAdminListApprovedAt(
        base.approvalStatus,
        profile.creatorApproval,
      ),
      withdrawnAt: profile.creatorApproval?.withdrawnAt ?? null,
      avgRating: profile.stats?.avgRating?.toString() ?? null,
      reviewCount: profile.stats?.reviewCount ?? 0,
      startingPrice: startingPkg?.priceAmount?.toString?.() ?? null,
      onLocationAvailable: !!profile.onLocationAvailable,
      approvedByName: adminActorDisplayName(
        profile.creatorApproval?.approvedBy,
      ),
      reviewSentByName: adminActorDisplayName(
        profile.creatorApproval?.sentForReviewBy,
      ),
      instagramFollowers: instagram?.followersCount ?? null,
      instagramUsername: instagram?.username ?? null,
      publicSlug: profile.publicSlug,
      publicNameRevealed: !!profile.publicNameSlug,
      publicNameSlug: profile.publicNameSlug ?? null,
      publicNameShared: isSharedCreatorPublicName(
        profile.displayName,
        profile.publicNameSlug ?? null,
      ),
    };
  }

  /**
   * Date shown in the admin list. Self-completed rows often have a null
   * approvedAt (we only started stamping it on the completion flip later),
   * so fall back to when the approval row last changed — that's when they
   * actually landed in this segment.
   */
  private mapAdminListApprovedAt(
    status: ApprovalStatus,
    approval: { approvedAt?: Date | null; updatedAt?: Date | null } | null,
  ): Date | null {
    if (status === ApprovalStatus.APPROVED) {
      return approval?.approvedAt ?? null;
    }
    if (status === ApprovalStatus.SELF_COMPLETED) {
      return approval?.approvedAt ?? approval?.updatedAt ?? null;
    }
    return null;
  }

  private async getAdminCreatorListItemById(
    creatorProfileId: string,
  ): Promise<AdminCreatorListItemDto> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      include: adminCreatorListInclude as any,
    });
    if (!profile) {
      throw new NotFoundException('Creator not found');
    }
    return this.mapAdminCreatorListItem(profile);
  }

  async listAdminCreators(
    query: AdminCreatorsListQueryDto,
  ): Promise<AdminCreatorsListResponseDto> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 50);
    const skip = (page - 1) * limit;

    // Both branches below take `filters` as well as `search`. They are the
    // segments that cannot be expressed as a single `where`, and forgetting
    // to pass the filters on is what let a "Mom creator" filter return a UGC
    // creator: the tab COUNT was filtered and the rows under it were not.
    if (query.segment === AdminCreatorListSegment.FEATURED) {
      return this.listFeaturedCreators({
        page,
        limit,
        skip,
        search: query.search,
        filters: query,
      });
    }

    if (
      query.segment === AdminCreatorListSegment.LISTED_COMPLETE ||
      query.segment === AdminCreatorListSegment.LISTED_INCOMPLETE
    ) {
      return this.listListedCreatorsByCompleteness({
        page,
        limit,
        skip,
        search: query.search,
        filters: query,
        wantComplete: query.segment === AdminCreatorListSegment.LISTED_COMPLETE,
      });
    }

    const where = withAdminCreatorExtraFilters(
      buildAdminCreatorsListWhere(query.segment, query.search),
      query,
    );

    const orderBy: Prisma.CreatorProfileOrderByWithRelationInput[] =
      query.segment === AdminCreatorListSegment.PENDING
        ? [{ createdAt: 'asc' }]
        : query.segment === AdminCreatorListSegment.NON_APPROVED
          ? [{ creatorApproval: { approvedAt: 'desc' } }]
          : query.segment === AdminCreatorListSegment.SELF_COMPLETED
            ? // Sort by when they actually completed (approval row updates on
              // the PENDING -> SELF_COMPLETED flip). approvedAt is often null
              // for older self-completes, so using it left Aug signups under
              // Jul rows that happened to have a leftover approvedAt.
              [
                { creatorApproval: { updatedAt: 'desc' } },
                { createdAt: 'desc' },
              ]
            : query.segment === AdminCreatorListSegment.WITHDRAWN
              ? // Most recently withdrawn first, so admins see fresh
                // withdrawals at the top.
                [
                  {
                    creatorApproval: {
                      withdrawnAt: { sort: 'desc', nulls: 'last' },
                    },
                  },
                  { updatedAt: 'desc' },
                ]
              : query.segment === AdminCreatorListSegment.LISTED
                ? // Newly listed creators must surface first. Sorting by
                  // profile createdAt buried older signups after List.
                  [
                    {
                      creatorApproval: {
                        approvedAt: { sort: 'desc', nulls: 'last' },
                      },
                    },
                    { updatedAt: 'desc' },
                  ]
                : [{ createdAt: 'desc' }];

    const [total, items] = await this.prisma.$transaction([
      this.prisma.creatorProfile.count({ where }),
      this.prisma.creatorProfile.findMany({
        where,
        take: limit,
        skip,
        orderBy,
        include: adminCreatorListInclude as any,
      }),
    ]);

    return {
      items: items.map((p) => this.mapAdminCreatorListItem(p)),
      total,
      page,
      limit,
    };
  }

  /**
   * Export all listed creators (isListed = true) as Excel (.xlsx) or CSV.
   * Columns: Name, Phone, Instagram. No pagination — full listed set.
   */
  async exportListedCreatorsContacts(
    query: ExportListedCreatorsQueryDto,
  ): Promise<{
    buffer: Buffer;
    filename: string;
    contentType: string;
  }> {
    const format = query.format ?? 'xlsx';
    const where = buildAdminCreatorsListWhere(
      AdminCreatorListSegment.LISTED,
      query.search,
    );

    const rows = await this.prisma.creatorProfile.findMany({
      where,
      orderBy: { displayName: 'asc' },
      select: {
        displayName: true,
        instagramUrl: true,
        user: { select: { phone: true } },
      },
    });

    const contacts = rows.map((row) => ({
      name: row.displayName,
      phone: row.user?.phone ?? null,
      instagram: row.instagramUrl ?? null,
    }));

    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'csv') {
      const csv = buildCreatorsContactCsv(contacts);
      return {
        buffer: Buffer.from(csv, 'utf8'),
        filename: `listed-creators-${stamp}.csv`,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    // `xls` is accepted as an alias for real xlsx (legacy clients).
    const buffer = await buildCreatorsContactXlsx(contacts);
    return {
      buffer,
      filename: `listed-creators-${stamp}.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  /**
   * Listed creators missing Instagram, Identity, or both.
   * Columns: Name, Email, Phone, instagramConnected, identityComplete (yes/no).
   */
  async exportListedCreatorsMissingInstagramAndIdentity(
    query: ExportListedCreatorsQueryDto,
  ): Promise<{
    buffer: Buffer;
    filename: string;
    contentType: string;
  }> {
    const format = query.format ?? 'xlsx';
    const rows = await this.prisma.creatorProfile.findMany({
      where: { isListed: true },
      orderBy: { displayName: 'asc' },
      select: {
        displayName: true,
        contactEmail: true,
        user: { select: { name: true, email: true, phone: true } },
        socialConnections: {
          where: {
            platform: SocialPlatform.INSTAGRAM,
            status: SocialConnectionStatus.ACTIVE,
          },
          select: { id: true },
        },
        facetSelections: {
          select: {
            rank: true,
            option: { select: { dimension: true } },
          },
        },
      },
    });

    const contacts = rows.flatMap((row) => {
      const instagramConnected = row.socialConnections.length > 0;
      const identityComplete = isIdentitySectionComplete({
        selectedFacetDimensions: row.facetSelections.map(
          (selection) => selection.option.dimension,
        ),
        nichePrimaryCount: row.facetSelections.filter(
          (s) =>
            s.option.dimension === CreatorFacetDimension.CONTENT_CATEGORY &&
            s.rank === 0,
        ).length,
        nicheSecondaryCount: row.facetSelections.filter(
          (s) =>
            s.option.dimension === CreatorFacetDimension.CONTENT_CATEGORY &&
            s.rank > 0,
        ).length,
      });
      if (instagramConnected && identityComplete) return [];
      return [
        {
          name: row.displayName || row.user?.name || '',
          email: row.contactEmail?.trim() || row.user?.email || null,
          phone: row.user?.phone ?? null,
          instagramConnected: yesNo(instagramConnected),
          identityComplete: yesNo(identityComplete),
        },
      ];
    });

    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'csv') {
      const csv = buildCreatorsOutreachCsv(contacts);
      return {
        buffer: Buffer.from(csv, 'utf8'),
        filename: `listed-missing-instagram-identity-${stamp}.csv`,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    const buffer = await buildCreatorsOutreachXlsx(contacts);
    return {
      buffer,
      filename: `listed-missing-instagram-identity-${stamp}.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  /**
   * The browse board's cards: the public listing itself, page for page, with
   * each creator's real name added.
   *
   * It goes through `listCreators` rather than querying alongside it, so the
   * board is the brand view by construction and the two cannot drift. The name
   * is the one thing added: the public card carries the opaque public slug in
   * its `name`, which tells an admin nothing about who they are dragging.
   */
  async listCreatorsForBrowseOrderBoard(query: {
    page?: number;
    limit?: number;
  }): Promise<AdminBrowseOrderListResponseDto> {
    const listing = await this.listCreators({
      page: query.page ?? 1,
      limit: query.limit ?? 50,
    } as ListCreatorsQueryDto);

    const profiles = await this.prisma.creatorProfile.findMany({
      where: { id: { in: listing.items.map((item) => item.id) } },
      select: { id: true, displayName: true },
    });
    const displayNameById = new Map(
      profiles.map((profile) => [profile.id, profile.displayName]),
    );

    // What the board's header reads: when the ranking last rewrote this order,
    // and when it will next. The newest stamp across the table is the last run,
    // since a run stamps every row it writes.
    const lastRun = await this.prisma.creatorFeature.aggregate({
      _max: { autoRankedAt: true },
    });
    const now = new Date();

    return {
      items: listing.items.map((item) => ({
        ...item,
        displayName: displayNameById.get(item.id) ?? item.name,
      })),
      total: listing.total,
      page: listing.page,
      limit: listing.limit,
      lastReshuffledAt: lastRun._max.autoRankedAt?.toISOString() ?? null,
      nextReshuffleAt: nextReshuffleAt(now).toISOString(),
    };
  }

  /**
   * Save the order the admin dragged the browse board into.
   *
   * `creatorIds` is the leading run of the board — from the first card through
   * the furthest position the move touched. Each one gets its index as its
   * `CreatorFeature.rank`, which is exactly what the public listing orders the
   * placed creators by, so the board and the brand view cannot drift apart.
   *
   * Deliberately only the leading run: a creator with no row still falls to
   * the newest-first tail, so a freshly listed creator keeps surfacing right
   * behind the arranged cards instead of behind all several hundred of them.
   */
  async saveCreatorBrowseOrder(
    adminUserId: string,
    creatorIds: string[],
  ): Promise<void> {
    const leading = creatorIds.filter(Boolean);
    if (leading.length === 0) {
      throw new BadRequestException('creatorIds must not be empty');
    }
    if (new Set(leading).size !== leading.length) {
      throw new BadRequestException('creatorIds must not repeat a creator');
    }

    const listed = await this.prisma.creatorProfile.count({
      where: { id: { in: leading }, isListed: true },
    });
    if (listed !== leading.length) {
      throw new BadRequestException(
        'Every creator in the order must be a listed creator',
      );
    }

    const now = new Date();
    const rows = await this.prisma.creatorFeature.findMany({
      orderBy: [{ rank: 'asc' }, { createdAt: 'asc' }],
      select: { creatorId: true, rank: true, featuredUntil: true },
    });
    const rowByCreatorId = new Map(rows.map((row) => [row.creatorId, row]));

    // Creators already holding a position that the board did not send sit past
    // the part that moved, so they keep their relative order behind it. Listing
    // them explicitly stops a stale rank (legacy rows are not contiguous) from
    // landing ahead of a card the admin just placed.
    const inLeading = new Set(leading);
    const stillPlaced = rows
      .filter(
        (row) =>
          !inLeading.has(row.creatorId) &&
          (row.featuredUntil === null || row.featuredUntil > now),
      )
      .map((row) => row.creatorId);

    const finalOrder = [...leading, ...stillPlaced];

    const writes = finalOrder.flatMap((creatorId, rank) => {
      const current = rowByCreatorId.get(creatorId);
      // A placed creator is placed for good: an expiry left over from the old
      // "feature until" flow would otherwise drop them out of the order again.
      if (current && current.rank === rank && current.featuredUntil === null) {
        return [];
      }
      return [
        this.prisma.creatorFeature.upsert({
          where: { creatorId },
          create: {
            creatorId,
            rank,
            featuredUntil: null,
            featuredById: adminUserId,
          },
          update: { rank, featuredUntil: null, featuredById: adminUserId },
        }),
      ];
    });

    if (writes.length === 0) return;
    await this.prisma.$transaction(writes);
  }

  /**
   * Toggle "first order free" for a creator. When enabled, each brand's first
   * order with this creator is placed for ₹0 (no Razorpay, creator paid ₹0);
   * subsequent orders are normal paid checkouts.
   */
  async setFirstOrderFree(
    creatorProfileId: string,
    enabled: boolean,
  ): Promise<AdminCreatorListItemDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: { id: true },
    });
    if (!creator) {
      throw new NotFoundException('Creator not found');
    }
    await this.prisma.creatorProfile.update({
      where: { id: creatorProfileId },
      data: { firstOrderFreeEnabled: enabled },
    });
    return this.getAdminCreatorListItemById(creatorProfileId);
  }

  /**
   * Lightweight listing for the "first order free" picker grid. Returns only
   * the fields the card renders (name, city, image, primary category, toggle)
   * — a fraction of the payload/DB work of the full admin creator list.
   */
  async listFirstOrderFreeCreators(
    query: FirstOrderFreeCreatorsQueryDto,
  ): Promise<FirstOrderFreeCreatorsListResponseDto> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(query.limit ?? 12, 50);
    const skip = (page - 1) * limit;

    const where = buildAdminCreatorsListWhere(
      AdminCreatorListSegment.LISTED,
      query.search,
    );

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.creatorProfile.count({ where }),
      this.prisma.creatorProfile.findMany({
        where,
        take: limit,
        skip,
        orderBy: [
          {
            creatorApproval: { approvedAt: { sort: 'desc', nulls: 'last' } },
          },
          { updatedAt: 'desc' },
        ],
        select: {
          id: true,
          displayName: true,
          city: true,
          profileImageUrl: true,
          firstOrderFreeEnabled: true,
          // Only the primary content-category facet, for the card chip.
          facetSelections: {
            where: {
              option: { dimension: CreatorFacetDimension.CONTENT_CATEGORY },
            },
            orderBy: { rank: 'asc' },
            take: 1,
            select: { option: { select: { label: true } } },
          },
        },
      }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        displayName: r.displayName,
        city: r.city ?? null,
        profileImageUrl: r.profileImageUrl ?? null,
        primaryCategory: r.facetSelections?.[0]?.option?.label ?? null,
        firstOrderFreeEnabled: r.firstOrderFreeEnabled ?? false,
      })),
      total,
      page,
      limit,
    };
  }

  /**
   * Re-evaluates every LISTED creator against the full requirement set — the
   * Go-Live checklist plus the intro video — and returns what each one is still
   * missing.
   *
   * This has to happen in memory rather than in the `where`: Prisma cannot
   * express "at least 3 portfolio videos" or "at least 2 secondary niches"
   * (it has no count filter on relations), and "every mandatory add-on priced"
   * is a comparison against the add-on catalog. Writing it as raw SQL would
   * make a third copy of the checklist to keep in step with the server
   * evaluator and its client mirror, so instead the one evaluator is reused and
   * the cost is paid in a single lightweight pass.
   *
   * That pass selects only the columns the checklist reads, so it stays cheap;
   * the expensive `adminCreatorListInclude` is loaded for one page of results
   * afterwards. Callers get a Map keyed by creator id — empty array means the
   * profile is complete.
   *
   * `requirePayoutDetails` is the caller's, because the two cohorts built from
   * this pass want different answers. See each call site.
   */
  private async evaluateListedCreatorsCompleteness(params: {
    search?: string;
    requirePayoutDetails: boolean;
    filters?: AdminCreatorExtraFilters;
  }): Promise<Map<string, string[]>> {
    const { search, requirePayoutDetails, filters } = params;
    const where: Prisma.CreatorProfileWhereInput = withAdminCreatorExtraFilters(
      buildAdminCreatorsListWhere(AdminCreatorListSegment.LISTED, search),
      filters,
    );

    const [profiles, addOnNames] = await Promise.all([
      this.prisma.creatorProfile.findMany({
        where,
        select: listedCompletenessSelect(),
      }),
      mandatoryAddOnNames(this.prisma),
    ]);

    const byCreatorId = new Map<string, string[]>();

    for (const profile of profiles) {
      const { missing } = evaluateListedProfileCompleteness(
        toListedCompletenessInput(profile, addOnNames),
        { requirePayoutDetails },
      );
      byCreatorId.set(profile.id, missing);
    }

    return byCreatorId;
  }

  /**
   * The signed-in creator's own view of the same checklist the admin "Listed ·
   * incomplete" segment is built from, with the stable requirement keys the UI
   * needs to route each gap to the step that fixes it.
   */
  async getCompletenessForCurrentCreator(
    userId: string,
  ): Promise<CreatorProfileCompletenessDto> {
    return loadCreatorCompleteness(this.prisma, { userId });
  }

  /**
   * The outreach cohort: every LISTED creator with something still outstanding,
   * with the contact details needed to reach them and the exact list of what
   * it is.
   *
   * Broader than the admin "Listed · incomplete" tab, deliberately: this one
   * counts missing payout details and that tab does not. A bank account is not
   * part of whether a profile reads as finished, but it is worth a nudge.
   *
   * Public because the admin list is not the only consumer — a WhatsApp/email
   * nudge job, a one-off script or a CSV export all need the same cohort, and
   * none of them can go through the paginated HTTP endpoint.
   *
   * Deliberately NOT backed by a stored column. A denormalized flag would have
   * to be refreshed by every write that can change the answer, and one of them
   * does not go through `recomputeCreatorListingState` at all: a creator's
   * Instagram connection is parked as EXPIRED/REVOKED by the sync in
   * `social-connections.service.ts`, which never touches listing state. A
   * stored flag would therefore go quietly stale in exactly the way
   * `completeProfile` already does — the bug this whole split exists to work
   * around. Deriving it on read costs one extra query per run and cannot drift.
   *
   * Callers still need their own send-tracking (a stamp column per nudge
   * stage, as `CreatorReminderService` does) so nobody is messaged twice;
   * that is a separate concern from finding the cohort.
   */
  async listListedCreatorsWithIncompleteProfiles(): Promise<
    ListedCreatorProfileGap[]
  > {
    // Payout details ARE counted here, unlike the admin segment. This cohort
    // exists to nudge creators about gaps, and "we have no way to pay you" is
    // worth a nudge even though it does not make a profile unpresentable —
    // which is why the admin tab leaves it out and this does not.
    const missingByCreatorId = await this.evaluateListedCreatorsCompleteness({
      requirePayoutDetails: true,
    });

    const incompleteIds = [...missingByCreatorId.entries()]
      .filter(([, missing]) => missing.length > 0)
      .map(([id]) => id);

    if (incompleteIds.length === 0) return [];

    const rows = await this.prisma.creatorProfile.findMany({
      where: { id: { in: incompleteIds } },
      orderBy: { displayName: 'asc' },
      select: {
        id: true,
        displayName: true,
        contactEmail: true,
        user: { select: { id: true, phone: true, phoneVerified: true } },
      },
    });

    return rows.map((row) => ({
      creatorProfileId: row.id,
      userId: row.user?.id ?? null,
      displayName: row.displayName,
      // WhatsApp needs the account phone; WhatsAppService normalizes it to
      // E.164 and silently skips a creator who has opted out of notifications.
      phone: row.user?.phone ?? null,
      phoneVerified: row.user?.phoneVerified ?? false,
      contactEmail: row.contactEmail ?? null,
      missing: missingByCreatorId.get(row.id) ?? [],
    }));
  }

  /**
   * The listed creators split by whether their profile is actually finished.
   *
   * Pagination is applied to the evaluated ids and only that page is loaded
   * with the full admin include, so the heavy query stays one page wide however
   * many creators are listed. Ordering matches the plain Listed tab (most
   * recently listed first) so the two read consistently.
   */
  private async listListedCreatorsByCompleteness(query: {
    page: number;
    limit: number;
    skip: number;
    search?: string;
    filters?: AdminCreatorExtraFilters;
    wantComplete: boolean;
  }): Promise<AdminCreatorsListResponseDto> {
    const { page, limit, skip, search, filters, wantComplete } = query;

    const missingByCreatorId = await this.evaluateListedCreatorsCompleteness({
      search,
      filters,
      // The "Listed · incomplete" / "Listed · complete" tabs. Bank details
      // are invisible to brands and block nothing, so they do not decide
      // whether a profile reads as finished.
      requirePayoutDetails: false,
    });

    const matchingIds = [...missingByCreatorId.entries()]
      .filter(([, missing]) =>
        wantComplete ? missing.length === 0 : missing.length > 0,
      )
      .map(([id]) => id);

    const total = matchingIds.length;
    if (total === 0 || skip >= total) {
      return { items: [], total, page, limit };
    }

    const rows = await this.prisma.creatorProfile.findMany({
      where: { id: { in: matchingIds } },
      orderBy: [
        { creatorApproval: { approvedAt: { sort: 'desc', nulls: 'last' } } },
        { updatedAt: 'desc' },
      ],
      skip,
      take: limit,
      include: adminCreatorListInclude as any,
    });

    const items = rows.map((profile: CreatorProfileWithRelations) => ({
      ...this.mapAdminCreatorListItem(profile),
      missingRequirements: missingByCreatorId.get(profile.id) ?? [],
    }));

    return { items, total, page, limit };
  }

  private async listFeaturedCreators(query: {
    page: number;
    limit: number;
    skip: number;
    search?: string;
    filters?: AdminCreatorExtraFilters;
  }): Promise<AdminCreatorsListResponseDto> {
    const { page, limit, skip } = query;
    const now = new Date();

    const searchClause = query.search?.trim()
      ? {
          displayName: {
            contains: query.search.trim(),
            mode: 'insensitive' as const,
          },
        }
      : {};

    const where = {
      creator: withAdminCreatorExtraFilters(
        {
          isListed: true,
          ...searchClause,
        },
        query.filters,
      ),
      OR: [{ featuredUntil: null }, { featuredUntil: { gt: now } }],
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.creatorFeature.count({ where }),
      this.prisma.creatorFeature.findMany({
        where,
        take: limit,
        skip,
        orderBy: [{ rank: 'asc' }, { createdAt: 'asc' }],
        select: {
          creator: { include: adminCreatorListInclude as any },
        },
      }),
    ]);

    const items = rows
      .map((row) => row.creator)
      .filter((c): c is NonNullable<typeof c> => !!c)
      .map((p) => this.mapAdminCreatorListItem(p));

    return { items, total, page, limit };
  }

  /**
   * Can this creator be banned, and if not, what is in the way?
   *
   * The blocking orders come back with the answer rather than behind a second
   * call, because a refused ban is only actionable once the admin knows which
   * orders to chase — and the ban dialog shows that list in place.
   */
  async getCreatorBanStatus(
    creatorProfileId: string,
  ): Promise<CreatorBanStatusDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: {
        id: true,
        bannedUntil: true,
        bannedAt: true,
        bannedReason: true,
        bannedDays: true,
      },
    });
    if (!creator) throw new NotFoundException('Creator not found');

    const blocking = await this.prisma.order.findMany({
      where: banBlockingOrdersWhere(creatorProfileId),
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        packageNameSnapshot: true,
        createdAt: true,
        brand: { select: { brandName: true } },
        agency: { select: { name: true } },
      },
    });

    return {
      banned: isCreatorBanned(creator),
      bannedUntil: creator.bannedUntil,
      bannedAt: creator.bannedAt,
      bannedReason: creator.bannedReason,
      bannedDays: creator.bannedDays,
      canBan: blocking.length === 0,
      blockingOrders: blocking.map((o) => ({
        id: o.id,
        status: o.status,
        packageNameSnapshot: o.packageNameSnapshot,
        buyerName: o.agency?.name ?? o.brand?.brandName ?? null,
        createdAt: o.createdAt,
      })),
    };
  }

  /**
   * Ban a creator for `days` days from now.
   *
   * Only the ban columns are written: `isListed`, the approval row and the
   * go-live state are left exactly as they are. That is deliberate — the ban
   * expires by the clock, so the creator comes back to the stage they were
   * already in without a job to run or a saved "previous stage" to restore,
   * and a ban can be applied to any creator, listed or not.
   *
   * Refused while any order is in flight, so a ban can never strand a brand
   * mid-order. The refusal names the orders.
   */
  async banCreator(params: {
    creatorProfileId: string;
    adminUserId: string;
    days: number;
    reason: string;
  }): Promise<CreatorBanStatusDto> {
    const reason = params.reason?.trim();
    if (!reason) throw new BadRequestException('A ban reason is required');
    if (
      !Number.isInteger(params.days) ||
      params.days < 1 ||
      params.days > MAX_CREATOR_BAN_DAYS
    ) {
      throw new BadRequestException(
        `Ban length must be between 1 and ${MAX_CREATOR_BAN_DAYS} days`,
      );
    }

    const status = await this.getCreatorBanStatus(params.creatorProfileId);
    if (!status.canBan) {
      throw new ConflictException({
        message:
          'This creator has orders in flight. Close or cancel them before banning.',
        blockingOrders: status.blockingOrders,
      });
    }

    const now = new Date();
    const bannedUntil = new Date(
      now.getTime() + params.days * 24 * 60 * 60 * 1000,
    );

    await this.prisma.creatorProfile.update({
      where: { id: params.creatorProfileId },
      data: {
        bannedUntil,
        bannedAt: now,
        bannedReason: reason,
        bannedDays: params.days,
        bannedById: params.adminUserId,
      },
    });

    this.logger.log(
      `[ban] creator=${params.creatorProfileId} banned ${params.days}d until=${bannedUntil.toISOString()} by=${params.adminUserId}`,
    );

    return this.getCreatorBanStatus(params.creatorProfileId);
  }

  /**
   * Lift a ban early. Clears `bannedUntil` only — the reason, the date it was
   * applied and who applied it stay as the audit trail of the last ban.
   */
  async unbanCreator(params: {
    creatorProfileId: string;
    adminUserId: string;
  }): Promise<CreatorBanStatusDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { id: params.creatorProfileId },
      select: { id: true, bannedUntil: true },
    });
    if (!creator) throw new NotFoundException('Creator not found');
    if (!isCreatorBanned(creator)) {
      throw new BadRequestException('This creator is not banned');
    }

    await this.prisma.creatorProfile.update({
      where: { id: params.creatorProfileId },
      data: { bannedUntil: null },
    });

    this.logger.log(
      `[ban] creator=${params.creatorProfileId} ban lifted early by=${params.adminUserId}`,
    );

    return this.getCreatorBanStatus(params.creatorProfileId);
  }

  async getAdminCreatorSegmentCounts(
    query: AdminCreatorSegmentCountsQueryDto = {},
  ): Promise<AdminCreatorSegmentCountsDto> {
    const { search } = query;
    const segments = [
      AdminCreatorListSegment.PENDING,
      AdminCreatorListSegment.APPROVED,
      AdminCreatorListSegment.NON_APPROVED,
      AdminCreatorListSegment.INCOMPLETE,
      AdminCreatorListSegment.SELF_COMPLETED,
      AdminCreatorListSegment.WITHDRAWN,
      AdminCreatorListSegment.LISTED,
      AdminCreatorListSegment.BANNED,
    ] as const;

    const now = new Date();

    const [counts, featuredCount, listedMissing] = await Promise.all([
      this.prisma.$transaction(
        segments.map((segment) =>
          this.prisma.creatorProfile.count({
            where: withAdminCreatorExtraFilters(
              buildAdminCreatorsListWhere(segment, search),
              query,
            ),
          }),
        ),
      ),
      this.prisma.creatorFeature.count({
        where: {
          // Featured counts the same creators the other tabs do, so the
          // search and filters have to reach through the relation too.
          creator: withAdminCreatorExtraFilters(
            buildAdminCreatorsListWhere(
              AdminCreatorListSegment.LISTED,
              search,
            ),
            query,
          ),
          OR: [{ featuredUntil: null }, { featuredUntil: { gt: now } }],
        },
      }),
      // Derived from the live checklist, so it cannot be a SQL count.
      // Counts behind those same tabs, so the same rule.
      this.evaluateListedCreatorsCompleteness({
        search,
        filters: query,
        requirePayoutDetails: false,
      }),
    ]);

    let listedComplete = 0;
    for (const missing of listedMissing.values()) {
      if (missing.length === 0) listedComplete += 1;
    }

    return {
      pending: counts[0],
      approved: counts[1],
      nonApproved: counts[2],
      incomplete: counts[3],
      selfCompleted: counts[4],
      withdrawn: counts[5],
      listed: counts[6],
      listedComplete,
      listedIncomplete: listedMissing.size - listedComplete,
      featured: featuredCount,
      banned: counts[7],
    };
  }

  /**
   * Cities in use across creators, for the admin filter menu.
   *
   * Built from the creators that exist rather than a catalog: a city that
   * matches nobody is a dead end the admin has to discover by clicking it.
   * The facet filters need nothing here — they read the same shared catalog
   * the browse page does.
   */
  async getAdminCreatorFilterOptions(): Promise<AdminCreatorFilterOptionsDto> {
    const rows = await this.prisma.creatorProfile.findMany({
      where: { city: { not: null } },
      select: { city: true },
      distinct: ['city'],
    });

    const cities = rows
      .map((row) => row.city?.trim())
      .filter((city): city is string => Boolean(city))
      .sort((a, b) => a.localeCompare(b));

    return { cities };
  }

  /**
   * Analytics for the admin "Building profile" segment: for every profile that
   * has not yet gone live (completeProfile = false, matching the INCOMPLETE
   * segment), tally how many are still missing each Go-Live requirement.
   *
   * Reuses `evaluateProfileCompleteness` — the single source of truth for what
   * "complete" means — so the counts never drift from the go-live checklist.
   */
  /**
   * UTM attribution for creator profile completions — the creator twin of the
   * order attribution report.
   *
   * A "completion" is a creator with completeProfile = true. The window keys
   * off goLivePoliciesAcceptedAt, which is stamped once on the first Go Live
   * that latches the profile, so it is the closest thing to a completion
   * timestamp; legacy rows completed before that stamp existed simply fall
   * outside any dated window (they also predate attribution, so carry no UTM).
   */
  async getCreatorAttributionSummary(params: {
    windowDays?: number;
  }): Promise<AdminCreatorAttributionSummaryDto> {
    const windowDays =
      params.windowDays && params.windowDays > 0 ? params.windowDays : null;

    const completedWhere: Prisma.CreatorProfileWhereInput = {
      completeProfile: true,
      ...(windowDays
        ? {
            goLivePoliciesAcceptedAt: {
              gte: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000),
            },
          }
        : {}),
    };

    const attributedWhere: Prisma.CreatorProfileWhereInput = {
      ...completedWhere,
      utmSource: { not: null },
    };

    // Resolved outside the $transaction tuple so TypeScript keeps the precise
    // groupBy shape (inlined, `_count` widens to `true | {...}`).
    const groupedQuery = this.prisma.creatorProfile.groupBy({
      by: ['utmSource', 'utmMedium', 'utmCampaign'],
      where: attributedWhere,
      _count: { _all: true },
      orderBy: { _count: { utmSource: 'desc' } },
    });

    const [totalCompletions, attributedCompletions, grouped] =
      await this.prisma.$transaction([
        this.prisma.creatorProfile.count({ where: completedWhere }),
        this.prisma.creatorProfile.count({ where: attributedWhere }),
        groupedQuery,
      ]);

    const rows = grouped
      .map((g) => ({
        source: g.utmSource ?? '',
        medium: g.utmMedium ?? '',
        campaign: g.utmCampaign ?? '',
        completions: g._count._all,
      }))
      .sort((a, b) => b.completions - a.completions);

    return {
      windowDays,
      totalCompletions,
      attributedCompletions,
      rows,
    };
  }

  async getBuildingProfileAnalytics(): Promise<AdminBuildingProfileAnalyticsDto> {
    const where = buildAdminCreatorsListWhere(
      AdminCreatorListSegment.INCOMPLETE,
    );

    const profiles = await this.prisma.creatorProfile.findMany({
      where,
      select: {
        profileImageUrl: true,
        displayName: true,
        contactEmail: true,
        bio: true,
        countryName: true,
        stateName: true,
        city: true,
        gender: true,
        dateOfBirth: true,
        shippingAddress: true,
        facetSelections: {
          select: { rank: true, option: { select: { dimension: true } } },
        },
        restrictions: { select: { id: true } },
        profileLanguages: { select: { id: true } },
        packages: { select: { id: true } },
        addOns: { select: { name: true } },
        portfolioVideos: {
          where: {
            visibilityStatus: PortfolioVisibilityStatus.PUBLIC,
            ...playableAssetWhere(),
          },
          select: { id: true },
        },
        socialConnections: {
          where: {
            platform: SocialPlatform.INSTAGRAM,
            status: SocialConnectionStatus.ACTIVE,
          },
          select: { id: true },
        },
        voiceSample: { select: { audioUrl: true } },
      },
    });

    const mandatoryOptions = await (
      this.prisma as any
    ).creatorAddOnOption.findMany({
      where: { mandatory: true },
      select: { name: true },
    });
    const mandatoryAddOnNames: string[] = mandatoryOptions.map(
      (o: { name: string }) => o.name,
    );

    const totalProfiles = profiles.length;
    const missingByLabel = new Map<string, number>();

    for (const profile of profiles) {
      const { missing } = evaluateProfileCompleteness({
        profileImageUrl: profile.profileImageUrl,
        displayName: profile.displayName,
        contactEmail: profile.contactEmail,
        bio: profile.bio,
        countryName: profile.countryName,
        stateName: profile.stateName,
        city: profile.city,
        gender: profile.gender,
        dateOfBirth: profile.dateOfBirth,
        shippingAddress: profile.shippingAddress,
        selectedFacetDimensions: profile.facetSelections.map(
          (selection) => selection.option.dimension,
        ),
        nichePrimaryCount: profile.facetSelections.filter(
          (s) =>
            s.option.dimension === CreatorFacetDimension.CONTENT_CATEGORY &&
            s.rank === 0,
        ).length,
        nicheSecondaryCount: profile.facetSelections.filter(
          (s) =>
            s.option.dimension === CreatorFacetDimension.CONTENT_CATEGORY &&
            s.rank > 0,
        ).length,
        restrictionCount: profile.restrictions.length,
        languageCount: profile.profileLanguages.length,
        packageCount: profile.packages.length,
        publicVideoCount: profile.portfolioVideos.length,
        hasVoiceSample: Boolean(profile.voiceSample?.audioUrl),
        mandatoryAddOnsPriced: mandatoryAddOnNames.every((name) =>
          profile.addOns.some((addOn) => addOn.name === name),
        ),
        instagramConnected: profile.socialConnections.length > 0,
      });

      for (const label of missing) {
        missingByLabel.set(label, (missingByLabel.get(label) ?? 0) + 1);
      }
    }

    const fields = GO_LIVE_REQUIREMENTS.map((requirement) => {
      const incompleteCount = missingByLabel.get(requirement.label) ?? 0;
      return {
        key: requirement.key,
        label: requirement.label,
        incompleteCount,
        percentage:
          totalProfiles === 0
            ? 0
            : Math.round((incompleteCount / totalProfiles) * 100),
      };
    }).sort((a, b) => b.incompleteCount - a.incompleteCount);

    return { totalProfiles, fields };
  }

  async listPendingCreatorApprovals(
    query: PendingApprovalsQueryDto,
  ): Promise<PendingCreatorsListResponseDto> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 50);
    const skip = (page - 1) * limit;

    const searchClause = buildAdminCreatorApprovalSearchWhere(query.search);
    const where: Prisma.CreatorProfileWhereInput = {
      AND: [
        { creatorApproval: { status: ApprovalStatus.PENDING } },
        ...(searchClause ? [searchClause] : []),
      ],
    };

    const [total, items] = await this.prisma.$transaction([
      this.prisma.creatorProfile.count({ where }),
      this.prisma.creatorProfile.findMany({
        where,
        take: limit,
        skip,
        orderBy: { createdAt: 'asc' },
        include: pendingCreatorApprovalInclude as any,
      }),
    ]);

    return {
      items: items.map((p) => this.mapPendingCreatorApprovalListItem(p)),
      total,
      page,
      limit,
    };
  }

  private mapRejectedCreatorApprovalListItem(
    profile: CreatorProfileWithRelations,
  ): RejectedCreatorApprovalListItemDto {
    const base = this.mapPendingCreatorApprovalListItem(profile);
    return {
      ...base,
      approvalStatus: ApprovalStatus.REJECTED,
      rejectionReason: profile.creatorApproval?.rejectionReason ?? null,
      rejectedAt: profile.creatorApproval?.approvedAt ?? null,
    };
  }

  async listRejectedCreatorApprovals(
    query: PendingApprovalsQueryDto,
  ): Promise<RejectedCreatorsListResponseDto> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 50);
    const skip = (page - 1) * limit;

    const searchClause = buildAdminCreatorApprovalSearchWhere(query.search);
    const where: Prisma.CreatorProfileWhereInput = {
      AND: [
        { creatorApproval: { status: ApprovalStatus.REJECTED } },
        ...(searchClause ? [searchClause] : []),
      ],
    };

    const [total, items] = await this.prisma.$transaction([
      this.prisma.creatorProfile.count({ where }),
      this.prisma.creatorProfile.findMany({
        where,
        take: limit,
        skip,
        orderBy: {
          creatorApproval: { approvedAt: 'desc' },
        },
        include: pendingCreatorApprovalInclude as any,
      }),
    ]);

    return {
      items: items.map((p) => this.mapRejectedCreatorApprovalListItem(p)),
      total,
      page,
      limit,
    };
  }

  async approveCreatorProfile(
    adminUserId: string,
    creatorProfileId: string,
  ): Promise<CreatorProfileResponseDto> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: {
        id: true,
        completeProfile: true,
        creatorApproval: { select: { status: true } },
      },
    });
    if (!profile) {
      throw new NotFoundException('Creator not found');
    }

    if (profile.creatorApproval?.status === ApprovalStatus.SELF_COMPLETED) {
      throw new BadRequestException(
        'Self completed profiles must be sent for review before they can be listed',
      );
    }

    const alreadyApproved =
      profile.creatorApproval?.status === ApprovalStatus.APPROVED &&
      profile.completeProfile;

    if (
      !alreadyApproved &&
      isProfileFirstOnboardingMode(process.env.CREATOR_ONBOARDING_MODE)
    ) {
      const status = profile.creatorApproval?.status;
      const canListFromReview =
        (status === ApprovalStatus.PENDING || status == null) &&
        profile.completeProfile;
      const canListFromRejected =
        status === ApprovalStatus.REJECTED && profile.completeProfile;
      if (!canListFromReview && !canListFromRejected) {
        throw new BadRequestException(
          'Only profiles in Awaiting review can be listed',
        );
      }
    }

    const listingState = await this.prisma.$transaction(async (tx) => {
      await tx.creatorApproval.upsert({
        where: { creatorId: creatorProfileId },
        create: {
          creatorId: creatorProfileId,
          status: ApprovalStatus.APPROVED,
          approvedById: adminUserId,
          approvedAt: new Date(),
        },
        update: {
          status: ApprovalStatus.APPROVED,
          approvedById: adminUserId,
          approvedAt: new Date(),
          rejectionReason: null,
        },
      });

      // Approval can flip isListed true (if the profile is already complete).
      return recomputeCreatorListingState(tx, creatorProfileId);
    });

    // Fire the Meta "listed" conversion only on the isListed false -> true
    // transition, so re-approving an already-listed creator doesn't re-count.
    if (listingState?.becameListed) {
      void this.fireCreatorListedMetaEvent(creatorProfileId);
      // Just went live — nudge them to post a few updates if they add none.
      // Keyed by the creator id, so approval and a later self-complete cannot
      // both start it twice.
      void this.events.emit('creator-no-profile-events', {
        entityId: creatorProfileId,
      });
    }

    const updated = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      include: creatorProfileWithRelationsInclude as any,
    });
    if (!updated) {
      throw new Error('Creator profile load failed');
    }

    this.logger.log(
      `[admin-action] APPROVE creator=${creatorProfileId} by admin=${adminUserId} ` +
        `from=${profile.creatorApproval?.status ?? 'none'} to=${ApprovalStatus.APPROVED} ` +
        `isListed=${listingState?.isListed ?? false} becameListed=${listingState?.becameListed ?? false}`,
    );

    void this.events.emit('creator-profile-approved', {
      entityId: creatorProfileId,
    });

    return this.mapCreatorProfileResponseDto(updated);
  }

  /**
   * Move a self completed profile into the review queue (SELF_COMPLETED ->
   * PENDING), the admin's explicit "Send for review" action.
   *
   * This is the only way out of Self complete other than a rejection: approval
   * is blocked while the status is SELF_COMPLETED, so every self-completing
   * creator is looked at once before they can be listed. No email is sent.
   */
  async sendCreatorProfileForReview(
    adminUserId: string,
    creatorProfileId: string,
  ): Promise<CreatorProfileResponseDto> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: {
        id: true,
        creatorApproval: { select: { status: true } },
      },
    });
    if (!profile) {
      throw new NotFoundException('Creator not found');
    }
    if (profile.creatorApproval?.status !== ApprovalStatus.SELF_COMPLETED) {
      throw new BadRequestException(
        'Only self completed profiles can be sent for review',
      );
    }

    await this.prisma.creatorApproval.update({
      where: { creatorId: creatorProfileId },
      data: {
        status: ApprovalStatus.PENDING,
        approvedById: adminUserId,
        approvedAt: new Date(),
        sentForReviewById: adminUserId,
        rejectionReason: null,
      },
    });

    // PENDING is not a listing status, so this cannot flip isListed — recompute
    // anyway so the denormalized flags can never drift from the approval row.
    await recomputeCreatorListingState(this.prisma, creatorProfileId);

    const updated = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      include: creatorProfileWithRelationsInclude as any,
    });
    if (!updated) {
      throw new Error('Creator profile load failed');
    }

    this.logger.log(
      `[admin-action] SEND_FOR_REVIEW creator=${creatorProfileId} by admin=${adminUserId} ` +
        `from=${ApprovalStatus.SELF_COMPLETED} to=${ApprovalStatus.PENDING} (moved into Awaiting review)`,
    );

    return this.mapCreatorProfileResponseDto(updated);
  }

  /**
   * Withdraw a submitted-but-not-yet-listed profile into the WITHDRAWN stage so
   * the creator (or an admin on their behalf) can edit and resubmit. Callable
   * from Self complete (SELF_COMPLETED) or Awaiting review (PENDING with the
   * completeProfile latch set) — the two states where Submit is blocked. Unlike
   * a brand-new Building profile, a withdrawn one is tracked as its own stage.
   *
   * Rejected profiles are already editable, Building ones aren't submitted, and
   * a listed/approved profile edits in place via "Save changes"; none can be
   * withdrawn.
   *
   * This is the ONE sanctioned reversal of the `completeProfile` one-way latch.
   * It is safe precisely because a withdrawable profile is never listed
   * (isListed = APPROVED && completeProfile, and the status here is never
   * APPROVED), so un-latching cannot un-list anyone. On the next Go Live the
   * latch re-sets and the status returns to SELF_COMPLETED like a first submit.
   */
  async withdrawCreatorProfileForEditing(
    actingUserId: string,
    creatorProfileId: string,
  ): Promise<CreatorProfileResponseDto> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: {
        id: true,
        userId: true,
        completeProfile: true,
        isListed: true,
        creatorApproval: { select: { status: true } },
      },
    });
    if (!profile) {
      throw new NotFoundException('Creator not found');
    }

    const allowed =
      profile.userId === actingUserId || (await this.isAdminUser(actingUserId));
    if (!allowed) {
      throw new ForbiddenException(
        'Not allowed to withdraw this creator profile',
      );
    }

    const status = profile.creatorApproval?.status;
    if (profile.isListed || status === ApprovalStatus.APPROVED) {
      throw new BadRequestException(
        'A listed profile cannot be withdrawn. Use Save changes to edit it.',
      );
    }
    const withdrawable =
      profile.completeProfile === true &&
      (status === ApprovalStatus.SELF_COMPLETED ||
        status === ApprovalStatus.PENDING);
    if (!withdrawable) {
      throw new BadRequestException(
        'Only a profile awaiting review can be withdrawn for editing.',
      );
    }

    const withdrawnAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Move the approval row to WITHDRAWN — its own stage, distinct from a
      // brand-new Building profile — and stamp withdrawnAt. Clear any
      // send-for-review audit / rejection reason, and reset the resubmit
      // reminder stamps so this withdraw starts a fresh reminder cycle. Un-latch
      // completeProfile so the profile is editable again. isListed is already
      // false and stays false. On the next Go Live the profile returns to
      // SELF_COMPLETED like a first submission.
      await tx.creatorApproval.update({
        where: { creatorId: creatorProfileId },
        data: {
          status: ApprovalStatus.WITHDRAWN,
          sentForReviewById: null,
          rejectionReason: null,
          withdrawnAt,
          resubmitReminder30mAt: null,
          resubmitReminder24hAt: null,
          resubmitReminder48hAt: null,
        },
      });
      await tx.creatorProfile.update({
        where: { id: creatorProfileId },
        data: { completeProfile: false, isListed: false },
      });
    });

    // Kick off the "resubmit your profile" drip, timed from the withdraw.
    // occurrenceKey is the withdraw time, because a creator may withdraw more
    // than once and each withdraw starts a fresh drip. Epoch milliseconds
    // rather than ISO: the key becomes part of a BullMQ job id, which may not
    // contain the colons an ISO timestamp carries.
    void this.events.emit('creator-profile-resubmit-reminder', {
      entityId: creatorProfileId,
      occurrenceKey: String(withdrawnAt.getTime()),
      occurredAt: withdrawnAt,
    });

    const updated = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      include: creatorProfileWithRelationsInclude as any,
    });
    if (!updated) {
      throw new Error('Creator profile load failed');
    }

    this.logger.log(
      `[creator-action] WITHDRAW_FOR_EDITING creator=${creatorProfileId} by=${actingUserId} ` +
        `from=${status ?? 'unknown'} to=${ApprovalStatus.WITHDRAWN} (completeProfile latch reverted)`,
    );

    return this.mapCreatorProfileResponseDto(updated);
  }

  /**
   * Send the Meta "CreatorProfileListed" conversion via the Conversions API,
   * replaying the creator's own signup attribution (fbp/fbc/ip/ua) plus hashed
   * email/phone. Best-effort and fire-and-forget: never blocks or fails the
   * approval. No-op when Meta CAPI is not configured.
   */
  private async fireCreatorListedMetaEvent(
    creatorProfileId: string,
  ): Promise<void> {
    if (!this.metaCapi.enabled) return;
    try {
      const creator = await this.prisma.creatorProfile.findUnique({
        where: { id: creatorProfileId },
        select: {
          contactEmail: true,
          displayName: true,
          city: true,
          stateName: true,
          countryName: true,
          publicSlug: true,
          metaFbp: true,
          metaFbc: true,
          metaSignupIp: true,
          metaSignupUserAgent: true,
          user: { select: { email: true, phone: true } },
        },
      });
      if (!creator) return;

      await this.metaCapi.sendEvent({
        eventName: 'CreatorProfileListed',
        eventId: `creator-listed-${creatorProfileId}`,
        userData: {
          email: creator.contactEmail ?? creator.user?.email ?? null,
          phone: creator.user?.phone ?? null,
          ...splitFullName(creator.displayName),
          city: creator.city,
          state: creator.stateName,
          country: creator.countryName,
          fbp: creator.metaFbp,
          fbc: creator.metaFbc,
          clientIpAddress: creator.metaSignupIp,
          clientUserAgent: creator.metaSignupUserAgent,
        },
        customData: { content_name: 'creator_profile_listed' },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send CreatorProfileListed Meta event for ${creatorProfileId}: ${(error as Error).message}`,
      );
    }
  }

  async rejectCreatorProfile(
    adminUserId: string,
    creatorProfileId: string,
    rejectionReason?: string | null,
  ): Promise<CreatorProfileResponseDto> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: { id: true, creatorApproval: { select: { status: true } } },
    });
    if (!profile) {
      throw new NotFoundException('Creator not found');
    }

    await this.prisma.creatorApproval.upsert({
      where: { creatorId: creatorProfileId },
      create: {
        creatorId: creatorProfileId,
        status: ApprovalStatus.REJECTED,
        approvedById: adminUserId,
        approvedAt: new Date(),
        rejectionReason: rejectionReason?.trim() || null,
      },
      update: {
        status: ApprovalStatus.REJECTED,
        approvedById: adminUserId,
        approvedAt: new Date(),
        rejectionReason: rejectionReason?.trim() || null,
      },
    });

    // Rejection must clear isListed so the creator drops out of discovery.
    await recomputeCreatorListingState(this.prisma, creatorProfileId);

    const updated = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      include: creatorProfileWithRelationsInclude as any,
    });
    if (!updated) {
      throw new Error('Creator profile load failed');
    }

    this.logger.log(
      `[admin-action] REJECT creator=${creatorProfileId} by admin=${adminUserId} ` +
        `from=${profile.creatorApproval?.status ?? 'none'} to=${ApprovalStatus.REJECTED} ` +
        `hasReason=${Boolean(rejectionReason?.trim())}`,
    );

    return this.mapCreatorProfileResponseDto(updated);
  }

  async getCreatorProfileForCurrentUser(
    userId: string,
  ): Promise<CreatorProfileResponseDto> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      include: creatorProfileWithRelationsInclude as any,
    });

    if (!profile) {
      throw new NotFoundException('Creator profile not found');
    }

    const [orderCounts, topReviews] = await Promise.all([
      this.countCreatorOrders(profile.id),
      this.creatorReviews.listTopForCreator({ creatorId: profile.id }),
    ]);
    return this.mapCreatorProfileResponseDto(profile, orderCounts, topReviews);
  }

  async updateCreatorProfile(
    actingUserId: string,
    creatorProfileId: string,
    dto: UpdateCreatorProfileDto,
  ): Promise<CreatorProfileResponseDto> {
    // OTP gate temporarily disabled for creator profile edits — uncomment when re-enabling.
    // const profileForGate = await this.prisma.creatorProfile.findUnique({
    //   where: { id: creatorProfileId },
    //   select: { userId: true },
    // });
    // if (profileForGate?.userId === actingUserId) {
    //   await this.assertPhoneVerifiedForCreator(actingUserId);
    // }

    // Resolve any free-text "Other" facet selections to canonical options BEFORE
    // the transaction (it makes network/LLM calls): "Other" becomes a real slug
    // (matched or newly created), a kept generic "other", or is dropped. This is
    // the only place a creator's typed value is written to the shared catalog —
    // and only when they actually save.
    const resolvedFacetSelections =
      dto.facetSelections !== undefined
        ? await this.facetOtherResolver.resolveSelectionsForPersist(
            creatorProfileId,
            dto.facetSelections,
          )
        : undefined;

    const { response, becameListed, introChanged, underReview } =
      await this.prisma.$transaction(
        async (tx) => {
          const profile = await tx.creatorProfile.findUnique({
            where: { id: creatorProfileId },
          });

          if (!profile) {
            throw new NotFoundException('Creator not found');
          }

          const allowed =
            profile.userId === actingUserId ||
            (await this.isAdmin(actingUserId, tx));
          if (!allowed) {
            throw new ForbiddenException(
              'Not allowed to update this creator profile',
            );
          }

          if (dto.displayName !== undefined) {
            await this.syncUserDisplayName(tx, profile.userId, dto.displayName);
          }

          if (dto.phone !== undefined) {
            await this.syncUserPhoneIfChanged(tx, profile.userId, dto.phone);
          }

          if (dto.contactEmail !== undefined) {
            await this.syncUserEmailIfChanged(
              tx,
              profile.userId,
              dto.contactEmail,
            );
          }

          let nextIntroVideoKey: string | null | undefined = undefined;
          let nextIntroVideoUrl: string | null | undefined = undefined;
          if (dto.introVideoKey !== undefined) {
            const trimmed = dto.introVideoKey?.trim();
            if (trimmed) {
              // Profile already exists for this update flow; require a finalized key.
              // The presign endpoint returns a finalized key when profile exists.
              this.assertIntroVideoKeyOwner(creatorProfileId, trimmed);
              nextIntroVideoKey = trimmed;
              nextIntroVideoUrl = this.storage.buildCdnUrl(trimmed);
            } else {
              nextIntroVideoKey = null;
              nextIntroVideoUrl = null;
            }
          }

          let nextProfileImageKey: string | null | undefined = undefined;
          let nextProfileImageUrl: string | null | undefined = undefined;
          if (dto.profileImageKey !== undefined) {
            const trimmed = dto.profileImageKey?.trim();
            if (trimmed) {
              this.assertProfileImageKeyOwner(creatorProfileId, trimmed);
              nextProfileImageKey = trimmed;
              nextProfileImageUrl = this.storage.buildCdnUrl(trimmed);
            } else {
              nextProfileImageKey = null;
              nextProfileImageUrl = null;
            }
          }

          const data: Prisma.CreatorProfileUpdateInput = {};
          if (dto.displayName !== undefined) {
            data.displayName = dto.displayName.trim();
          }
          if (dto.city !== undefined) {
            data.city = dto.city?.trim() || null;
          }
          if (dto.countryName !== undefined) {
            data.countryName = dto.countryName?.trim() || null;
          }
          if (dto.stateName !== undefined) {
            data.stateName = dto.stateName?.trim() || null;
          }
          if (dto.bio !== undefined) {
            data.bio = dto.bio?.trim() || null;
          }
          if (dto.gender !== undefined) {
            data.gender = dto.gender;
          }
          if (dto.dateOfBirth !== undefined) {
            if (!dto.dateOfBirth) {
              data.dateOfBirth = null;
            } else {
              const d = new Date(dto.dateOfBirth);
              data.dateOfBirth = Number.isNaN(d.getTime()) ? null : d;
            }
          }
          if (dto.shippingAddress !== undefined) {
            data.shippingAddress = dto.shippingAddress?.trim() || null;
          }
          if (dto.contactEmail !== undefined) {
            const v = dto.contactEmail.trim();
            if (!v) {
              throw new BadRequestException('contactEmail cannot be empty');
            }
            data.contactEmail = v;
          }
          if (dto.instagramUrl !== undefined) {
            data.instagramUrl = dto.instagramUrl?.trim() || null;
          }
          if (dto.youtubeUrl !== undefined) {
            data.youtubeUrl = dto.youtubeUrl?.trim() || null;
          }
          if (dto.snapchatUrl !== undefined) {
            data.snapchatUrl = dto.snapchatUrl?.trim() || null;
          }
          if (dto.contentVolume !== undefined) {
            data.contentVolume = dto.contentVolume;
          }
          if (dto.collaborationCount !== undefined) {
            data.collaborationCount = dto.collaborationCount;
          }
          if (dto.travelRadius !== undefined) {
            data.travelRadius = dto.travelRadius;
          }
          if (dto.onLocationAvailable !== undefined) {
            data.onLocationAvailable = dto.onLocationAvailable;
          }
          if (dto.publicPageTemplate !== undefined) {
            data.publicPageTemplate = dto.publicPageTemplate;
          }
          if (nextIntroVideoKey !== undefined) {
            data.introVideoKey = nextIntroVideoKey;
            data.introVideoUrl = nextIntroVideoUrl;
            // The intro drives the card preview's effective source, so a change
            // (set, replaced, or removed) invalidates any existing rendition.
            // Reset status + attempts so the pipeline regenerates from scratch,
            // even if a prior source had exhausted its retry budget.
            data.previewVideoStatus = 'pending';
            data.previewVideoAttempts = 0;
          }
          if (nextProfileImageKey !== undefined) {
            data.profileImageKey = nextProfileImageKey;
            data.profileImageUrl = nextProfileImageUrl;
          }

          // Go Live carries the creator's acceptance of the Go-Live policies
          // (AI Content, Usage Rights, Payout, Creator Guidelines). Enforce it on
          // the publish path — previously this was a client-only gate the server
          // ignored — and record the acceptance time once, so the profile editor
          // reflects the creator's real consent instead of inferring it from
          // completeProfile.
          if (dto.goLive === true) {
            // Block a second submission while the profile is already awaiting a
            // decision (Self complete, or Awaiting review). The creator must
            // Withdraw first to edit and resubmit. Rejected/Building profiles are
            // NOT blocked — a rejected creator resubmits, a building one submits
            // for the first time.
            const currentApproval = await tx.creatorApproval.findUnique({
              where: { creatorId: creatorProfileId },
              select: { status: true },
            });
            const submittedStatus = currentApproval?.status;
            const alreadyAwaitingReview =
              submittedStatus === ApprovalStatus.SELF_COMPLETED ||
              (submittedStatus === ApprovalStatus.PENDING &&
                profile.completeProfile);
            if (alreadyAwaitingReview) {
              throw new ConflictException(
                'Your profile is already submitted and awaiting review. Withdraw it to make changes, then resubmit.',
              );
            }
            if (dto.acceptedGoLivePolicies !== true) {
              throw new BadRequestException(
                'You must accept the Go-Live policies to publish your profile.',
              );
            }
            if (!profile.goLivePoliciesAcceptedAt) {
              data.goLivePoliciesAcceptedAt = new Date();
            }

            // Capture attribution ONCE, on the first Go Live that completes the
            // profile. `profile.completeProfile` is the pre-update state, so a
            // withdraw→resubmit (already complete once) never overwrites the
            // original source. Blank/whitespace normalizes to null so an empty
            // cookie value does not masquerade as an attributed completion.
            if (!profile.completeProfile) {
              const utm = (v: string | undefined): string | null => {
                const t = v?.trim();
                return t ? t : null;
              };
              data.utmSource = utm(dto.utmSource);
              data.utmMedium = utm(dto.utmMedium);
              data.utmCampaign = utm(dto.utmCampaign);
            }
          }

          if (Object.keys(data).length > 0) {
            await tx.creatorProfile.update({
              where: { id: creatorProfileId },
              data,
            });
          }

          if (resolvedFacetSelections !== undefined) {
            const facetRows = await this.resolveFacetSelectionRows(
              tx,
              resolvedFacetSelections,
            );
            await this.replaceFacetSelections(tx, creatorProfileId, facetRows);
          }

          if (dto.profileLanguages !== undefined) {
            const langRows = await this.resolveLanguageRows(
              tx,
              dto.profileLanguages,
            );
            await this.replaceProfileLanguages(tx, creatorProfileId, langRows);
          }

          if (dto.restrictions) {
            const normalized = this.normalizeUniqueStrings(dto.restrictions);
            await (tx as any).creatorRestriction.deleteMany({
              where: { creatorId: creatorProfileId },
            });
            if (normalized.length > 0) {
              await (tx as any).creatorRestriction.createMany({
                data: normalized.map((restriction) => ({
                  creatorId: creatorProfileId,
                  restriction,
                })),
                skipDuplicates: true,
              });
            }
          }

          if (dto.packages) {
            await tx.creatorPackage.deleteMany({
              where: { creatorId: creatorProfileId },
            });
            await this.creatorPackageService.createPackages(
              tx,
              creatorProfileId,
              dto.packages,
            );
          }

          if (dto.addOns !== undefined) {
            await tx.creatorAddOn.deleteMany({
              where: { creatorId: creatorProfileId },
            });
            if (dto.addOns.length > 0) {
              const normalizedAddOns = await this.normalizeCreatorAddOns(
                tx,
                dto.addOns as any,
              );
              await tx.creatorAddOn.createMany({
                data: normalizedAddOns.map((addOn) => ({
                  creatorId: creatorProfileId,
                  name: addOn.name,
                  priceAmount: addOn.priceAmount,
                  description: addOn.description,
                })),
              });
            }
          }

          // Latch completeProfile / recompute isListed after all writes land.
          // Only an explicit Go Live (dto.goLive) may flip completeProfile to
          // true; a draft save persists data without publishing.
          const listingState = await recomputeCreatorListingState(
            tx,
            creatorProfileId,
            dto.goLive === true,
          );

          // A Go Live the server's own checklist rejects must fail, not return
          // 200 with nothing changed. Silently declining used to leave the
          // profile submitted-looking to the creator (the wizard marks the
          // Review step done on any successful response) while the approval row
          // sat untouched in Building — and `goLivePoliciesAcceptedAt` was
          // already stamped, which the editor then read as "reopened for
          // editing". Throwing rolls the whole transaction back, so the stamp
          // only ever lands on a submission that actually latched.
          if (dto.goLive === true && listingState?.completeProfile !== true) {
            const missing = listingState?.missing ?? [];
            throw new BadRequestException(
              missing.length > 0
                ? `Your profile is not ready to submit yet. Still needed: ${missing.join(', ')}.`
                : 'Your profile is not ready to submit yet. Finish the go-live checklist and try again.',
            );
          }

          const updated = await tx.creatorProfile.findUnique({
            where: { id: creatorProfileId },
            include: creatorProfileWithRelationsInclude as any,
          });

          if (!updated) {
            throw new Error('Creator profile update failed');
          }

          return {
            response: this.mapCreatorProfileResponseDto(updated),
            becameListed: listingState?.becameListed === true,
            introChanged: nextIntroVideoKey !== undefined,
            // A Go Live that completed the profile but did NOT list it: approval
            // is still pending (approval_first) or self-completed (profile_first).
            // That is the moment the "under review" drip should start.
            underReview:
              dto.goLive === true &&
              listingState?.completeProfile === true &&
              listingState?.isListed === false,
          };
        },
        { timeout: 30_000, maxWait: 10_000 },
      );

    // Fire the Meta "listed" conversion after the transaction commits, only on
    // the isListed false -> true transition (e.g. a creator completing their
    // profile after an earlier admin approval). Best-effort / fire-and-forget.
    if (becameListed) {
      void this.fireCreatorListedMetaEvent(creatorProfileId);
      // Now live to brands — start the drip that nudges them to post a few
      // updates (CreatorEvents) if they add none. Keyed by the creator id, so
      // it never double-starts; stops the moment they post their first update.
      void this.events.emit('creator-no-profile-events', {
        entityId: creatorProfileId,
      });
    }

    // Profile just completed but is not approved yet — reassure the creator it
    // is under review, and keep nudging until approval resolves it.
    if (underReview) {
      void this.events.emit('creator-profile-under-review', {
        entityId: creatorProfileId,
      });
    }

    // When the intro video changed: normalize the new file to a web-safe
    // H.264/AAC MP4 (the normalize job also re-triggers the card preview once
    // the final file is in place), and nudge the preview directly too so it
    // still regenerates if normalization is disabled or the intro was removed.
    if (introChanged) {
      void this.mediaNormalizeQueue.enqueueIntro(creatorProfileId);
      void this.previewQueue.enqueue(creatorProfileId);
    }

    return response;
  }

  async addOrUpdateAddOns(
    actingUserId: string,
    creatorProfileId: string,
    dto: AddCreatorAddOnsDto,
  ): Promise<CreatorProfileResponseDto> {
    return this.prisma.$transaction(
      async (tx) => {
        const profile = await tx.creatorProfile.findUnique({
          where: { id: creatorProfileId },
        });

        if (!profile) {
          throw new NotFoundException('Creator not found');
        }

        const allowed =
          profile.userId === actingUserId ||
          (await this.isAdmin(actingUserId, tx));
        if (!allowed) {
          throw new ForbiddenException(
            'Not allowed to update this creator profile',
          );
        }

        const payload = dto.addOns ?? [];
        // Slug-based update replaces all current add-ons in one go to avoid
        // name-matching issues and keep logic simple.
        await (tx as any).creatorAddOn.deleteMany({
          where: { creatorId: creatorProfileId },
        });

        if (payload.length > 0) {
          const normalizedAddOns = await this.normalizeCreatorAddOns(
            tx,
            payload as any,
          );
          await (tx as any).creatorAddOn.createMany({
            data: normalizedAddOns.map((addOn) => ({
              creatorId: creatorProfileId,
              name: addOn.name,
              priceAmount: addOn.priceAmount,
              description: addOn.description,
            })),
          });
        }

        const updated = await tx.creatorProfile.findUnique({
          where: { id: creatorProfileId },
          include: creatorProfileWithRelationsInclude as any,
        });

        if (!updated) {
          throw new Error('Creator profile update failed');
        }

        return this.mapCreatorProfileResponseDto(updated);
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  async deleteCreatorProfile(actingUserId: string, creatorProfileId: string) {
    await this.prisma.$transaction(
      async (tx) => {
        const profile = await tx.creatorProfile.findUnique({
          where: { id: creatorProfileId },
        });
        if (!profile) {
          throw new NotFoundException('Creator not found');
        }

        const allowed =
          profile.userId === actingUserId ||
          (await this.isAdmin(actingUserId, tx));
        if (!allowed) {
          throw new ForbiddenException(
            'Not allowed to delete this creator profile',
          );
        }

        await tx.creatorProfile.delete({ where: { id: creatorProfileId } });
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  async listCategorySuggestions(): Promise<CreatorSuggestionItemDto[]> {
    const rows = await this.prisma.creatorFacetOption.findMany({
      where: { dimension: CreatorFacetDimension.CONTENT_CATEGORY },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, label: true, slug: true },
    });
    return rows.map((r) => ({ id: r.id, name: r.label, slug: r.slug }));
  }

  async listRestrictionSuggestions(): Promise<CreatorSuggestionItemDto[]> {
    const suggestions = (await (
      this.prisma as any
    ).creatorRestrictionSuggestion.findMany({
      take: 100,
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    })) as CreatorSuggestionItemDto[];

    return suggestions;
  }
}
