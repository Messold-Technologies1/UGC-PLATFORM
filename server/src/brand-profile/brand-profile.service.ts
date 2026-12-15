import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  BrandCategory,
  OrderStatus,
  Prisma,
  RoleName,
  UserStatus,
} from '@prisma/client';
import { BrandAccessService } from '../brand-access/brand-access.service';
import {
  brandRegistrationEventId,
  MetaCapiService,
  splitFullName,
  type MetaBrowserAttribution,
} from '../meta-capi/meta-capi.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import {
  ownerPhoneVerified,
  phonesMatch,
} from './brand-profile-completeness.util';
import { CreateBrandProfileDto } from './dto/create-brand-profile.dto';
import { UpdateBrandProfileDto } from './dto/update-brand-profile.dto';
import {
  PresignBrandLogoUploadDto,
  PresignUploadResponseDto,
} from './dto/presign-brand-logo-upload.dto';
import { PresignBrandPronunciationUploadDto } from './dto/presign-brand-pronunciation-upload.dto';
import { BrandsListResponseDto } from './dto/brands-list-response.dto';
import { AdminBrandDetailDto } from './dto/admin-brand-detail.dto';
import { AdminBrandAttributionSummaryDto } from './dto/admin-brand-attribution-summary.dto';
import { AdminBrandWishlistsResponseDto } from './dto/admin-brand-wishlists.dto';
import { BrandProfileResponseDto } from './dto/brand-profile-response.dto';
import { ListBrandsQueryDto } from './dto/list-brands-query.dto';
import { BrandUserStatusDto } from './dto/brand-user-status.dto';
import { BrandCategoryOptionsResponseDto } from './dto/brand-category-options-response.dto';
import { BRAND_CATEGORY_OPTIONS } from './brand-category-options';
import { NotificationEventsService } from '../notifications/dispatch/notification-events.service';
import { ConfigService } from '@nestjs/config';
import { WalletService } from '../wallet/wallet.service';
import { resolveSignupWelcomeCreditPaise } from '../wallet/signup-welcome-credit.util';

const ONGOING_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.BRIEF_SUBMISSION_PENDING,
  OrderStatus.BRIEF_SUBMITTED,
  OrderStatus.BRIEF_ACCEPTED,
  OrderStatus.PRODUCT_SHIPPED,
  OrderStatus.PRODUCT_RECEIVED,
  OrderStatus.DELIVERED,
  OrderStatus.REVISION_REQUESTED,
  OrderStatus.REVISION_SUBMITTED,
  OrderStatus.DISPUTED,
];

@Injectable()
export class BrandProfileService {
  private readonly logger = new Logger(BrandProfileService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly brandAccess: BrandAccessService,
    private readonly events: NotificationEventsService,
    private readonly metaCapi: MetaCapiService,
    private readonly wallet: WalletService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Grant the brand its welcome credit, when the feature is switched on. Amount
   * and on/off switch come from the environment, are entirely separate from the
   * order-completion reward, and are shared with agency registration — one
   * switch covers both buyer types.
   *
   * Runs inside the registration transaction: a brand cannot end up registered
   * without the credit, nor credited for a registration that rolled back.
   * Idempotent — one per brand, checked here and enforced by a partial unique
   * index on the ledger. Existing brands are never backfilled.
   */
  private async awardBrandSignupCredit(
    tx: any,
    brandProfileId: string,
  ): Promise<void> {
    const amountPaise = resolveSignupWelcomeCreditPaise({
      enabled: this.config.get<string>('SIGNUP_WELCOME_CREDIT_ENABLED'),
      amountPaise: this.config.get<string | number>(
        'SIGNUP_WELCOME_CREDIT_PAISE',
      ),
    });
    if (amountPaise <= 0) return;
    if (
      await this.wallet.hasSignupWelcomeCredit({ brandId: brandProfileId }, tx)
    )
      return;

    await this.wallet.creditSignupWelcome(
      {
        brandId: brandProfileId,
        amountPaise,
        reason: 'Welcome reward for registering',
      },
      tx,
    );
    this.logger.log(
      `[credits] brand=${brandProfileId} registered → ${amountPaise} paise welcome credit (non-refundable)`,
    );
  }

  private assertTempBrandLogoKeyOwner(userId: string, key: string): void {
    if (!this.storage.isTempBrandLogoKeyForUser(userId, key)) {
      throw new BadRequestException('Invalid logoKey');
    }
  }

  private assertTempBrandPronunciationAudioKeyOwner(
    userId: string,
    key: string,
  ): void {
    if (!this.storage.isTempBrandPronunciationAudioKeyForUser(userId, key)) {
      throw new BadRequestException('Invalid brandPronunciationAudioKey');
    }
  }

  private assertBrandLogoKeyForContext(
    userId: string,
    key: string,
    signupEmail?: string,
  ): void {
    if (signupEmail) {
      if (!this.storage.isTempBrandLogoKeyForSignup(signupEmail, key)) {
        throw new BadRequestException('Invalid logoKey');
      }
      return;
    }
    this.assertTempBrandLogoKeyOwner(userId, key);
  }

  private assertBrandPronunciationKeyForContext(
    userId: string,
    key: string,
    signupEmail?: string,
  ): void {
    if (signupEmail) {
      if (
        !this.storage.isTempBrandPronunciationAudioKeyForSignup(
          signupEmail,
          key,
        )
      ) {
        throw new BadRequestException('Invalid brandPronunciationAudioKey');
      }
      return;
    }
    this.assertTempBrandPronunciationAudioKeyOwner(userId, key);
  }

  /**
   * Creates a user-owned brand profile inside an existing interactive transaction
   * (e.g. combined with user signup). Caller runs finalizeBrandProfileAssetsAndLoad after commit.
   */
  async runCreateOwnedBrandProfileInTransaction(
    tx: any,
    userId: string,
    dto: CreateBrandProfileDto,
    opts?: { signupEmail?: string; forcePrimaryBrandRole?: boolean },
  ): Promise<string> {
    const logoKey = dto.logoKey?.trim();
    if (logoKey) {
      this.assertBrandLogoKeyForContext(userId, logoKey, opts?.signupEmail);
    }

    const pronunciationAudioKey = dto.brandPronunciationAudioKey?.trim();
    if (pronunciationAudioKey) {
      this.assertBrandPronunciationKeyForContext(
        userId,
        pronunciationAudioKey,
        opts?.signupEmail,
      );
    }

    const selectedCategories = [...new Set(dto.categories ?? [])];
    const includesOther = selectedCategories.includes(BrandCategory.OTHER);
    const otherCategoryLabel = includesOther
      ? (dto.otherCategoryLabel ?? '').trim()
      : '';
    if (includesOther && !otherCategoryLabel) {
      throw new BadRequestException(
        'otherCategoryLabel is required for OTHER category',
      );
    }

    const brandRole = await tx.role.findUnique({
      where: { name: RoleName.BRAND },
      select: { id: true },
    });
    if (!brandRole) {
      throw new NotFoundException('BRAND role not configured');
    }

    const currentUser: any = await tx.user.findUnique({
      where: { id: userId },
      select: {
        primaryRoleId: true,
        primaryRole: { select: { name: true } },
        creatorProfile: { select: { id: true } },
      } as any,
    });
    if (!currentUser) {
      throw new NotFoundException('User not found');
    }

    // One email = one workspace. Never turn a creator account into a brand.
    if (
      currentUser.creatorProfile ||
      currentUser.primaryRole?.name === RoleName.CREATOR
    ) {
      throw new ConflictException(
        'This email is already registered as a creator. Sign in as a creator instead of creating a brand profile.',
      );
    }

    const existing = await tx.brandProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Brand profile already exists');
    }

    const created = await tx.brandProfile.create({
      data: {
        userId,
        brandName: dto.brandName?.trim() || null,
        contactFullName: dto.contactFullName.trim(),
        contactEmail: (dto.contactEmail ?? '').trim() || null,
        contactPhone: dto.contactPhone?.trim() || null,
        website: dto.website?.trim() || null,
        instagramUrl: dto.instagramUrl?.trim() || null,
        productType: dto.productType ?? null,
        otherCategoryLabel: includesOther ? otherCategoryLabel : null,
        emailNotificationsEnabled: true,
        whatsappNotificationsEnabled: true,
        // Attribution for this registration, read from the gc_utm cookie at
        // sign-up. Blank/whitespace normalizes to null so an empty cookie value
        // does not masquerade as an attributed registration. Captured only
        // here, on create — this method throws above if a profile already
        // exists, so it never overwrites an earlier source.
        utmSource: dto.utmSource?.trim() || null,
        utmMedium: dto.utmMedium?.trim() || null,
        utmCampaign: dto.utmCampaign?.trim() || null,
      } as any,
      select: { id: true },
    });

    if (selectedCategories.length) {
      await tx.brandProfileBrandCategory.createMany({
        data: selectedCategories.map((category) => ({
          brandProfileId: created.id,
          category,
        })),
        skipDuplicates: true,
      });
    }

    await tx.userRole.upsert({
      where: { userId_roleId: { userId, roleId: brandRole.id } },
      create: { userId, roleId: brandRole.id },
      update: {},
    });

    if (opts?.forcePrimaryBrandRole) {
      if (
        currentUser.primaryRoleId &&
        currentUser.primaryRoleId !== brandRole.id
      ) {
        throw new ConflictException(
          'This email already has a different primary role',
        );
      }
      await tx.user.update({
        where: { id: userId },
        data: { primaryRoleId: brandRole.id } as any,
      });
    } else if (!currentUser.primaryRoleId && !currentUser.creatorProfile) {
      await tx.user.update({
        where: { id: userId },
        data: { primaryRoleId: brandRole.id } as any,
      });
    }

    return created.id;
  }

  // Keep this mapping loosely typed because Prisma client types can lag behind
  // generation in some monorepo/dev setups.
  private mapBrandProfile(profile: any): BrandProfileResponseDto {
    const categories: BrandCategory[] =
      profile.brandCategories?.map(
        (b: { category: BrandCategory }) => b.category,
      ) ?? [];

    const contactPhone = profile.contactPhone ?? null;
    const ownerPhone = profile.user?.phone ?? null;
    const phoneOtpLastStatus = profile.user?.phoneOtpLastStatus ?? null;
    // Display semantics are stricter than the partner-link gate: this flag says
    // "the number shown here is itself verified", which requires it to BE the
    // owner's verified number. The gate only asks whether a verified human owns
    // the account. Both compose the same primitives so the shared notion of
    // "OTP approved" cannot drift between them.
    const contactPhoneVerified =
      phonesMatch(contactPhone, ownerPhone) &&
      ownerPhoneVerified({
        phoneVerified: profile.user?.phoneVerified,
        phoneOtpLastStatus,
      });

    return {
      id: profile.id,
      userId: profile.userId ?? null,
      email: profile.user?.email ?? profile.contactEmail ?? '',
      contactFullName: profile.contactFullName ?? null,
      contactEmail: profile.contactEmail ?? null,
      contactPhone,
      contactPhoneVerified,
      phoneOtpLastStatus,
      brandName: profile.brandName,
      brandPronunciationAudioKey: profile.brandPronunciationAudioKey ?? null,
      brandPronunciationAudioUrl: profile.brandPronunciationAudioUrl ?? null,
      logoKey: profile.logoKey ?? null,
      logoUrl: profile.logoUrl ?? null,
      website: profile.website ?? null,
      instagramUrl: profile.instagramUrl ?? null,
      productType: profile.productType ?? null,
      categories,
      otherCategoryLabel: profile.otherCategoryLabel ?? null,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }

  getBrandCategoryOptions(): BrandCategoryOptionsResponseDto {
    return { items: [...BRAND_CATEGORY_OPTIONS] };
  }

  async presignBrandLogoUpload(
    userId: string,
    dto: PresignBrandLogoUploadDto,
  ): Promise<PresignUploadResponseDto> {
    const key = this.storage.buildObjectKey({
      kind: 'brand_logo',
      userId,
      contentType: dto.contentType,
    });

    return this.storage.createPresignedPutUpload({
      key,
      contentType: dto.contentType,
      contentLength: dto.contentLength,
    });
  }

  async presignBrandPronunciationUpload(
    userId: string,
    dto: PresignBrandPronunciationUploadDto,
  ): Promise<PresignUploadResponseDto> {
    const key = this.storage.buildObjectKey({
      kind: 'brand_pronunciation_audio',
      userId,
      contentType: dto.contentType,
    });

    return this.storage.createPresignedPutUpload({
      key,
      contentType: dto.contentType,
      contentLength: dto.contentLength,
    });
  }

  private async finalizeBrandProfileAssetsAndLoad(params: {
    brandProfileId: string;
    actorUserId: string;
    logoKey?: string;
    pronunciationAudioKey?: string;
  }): Promise<BrandProfileResponseDto> {
    const { brandProfileId, logoKey, pronunciationAudioKey } = params;
    const assetData: Record<string, string> = {};
    if (logoKey) {
      const finalLogoKey = await this.storage.finalizeBrandLogoKey({
        tempKey: logoKey,
        brandProfileId,
        deleteTemp: true,
      });
      assetData.logoKey = finalLogoKey;
      assetData.logoUrl = this.storage.buildCdnUrl(finalLogoKey);
    }
    if (pronunciationAudioKey) {
      const finalPKey = await this.storage.finalizeBrandPronunciationAudioKey({
        tempKey: pronunciationAudioKey,
        brandProfileId,
        deleteTemp: true,
      });
      assetData.brandPronunciationAudioKey = finalPKey;
      assetData.brandPronunciationAudioUrl =
        this.storage.buildCdnUrl(finalPKey);
    }
    if (Object.keys(assetData).length) {
      await this.prisma.brandProfile.update({
        where: { id: brandProfileId },
        data: assetData as any,
      });
    }

    const profile = await this.prisma.brandProfile.findUnique({
      where: { id: brandProfileId },
      select: {
        id: true,
        userId: true,
        contactFullName: true,
        contactEmail: true,
        contactPhone: true,
        brandName: true,
        brandPronunciationAudioKey: true,
        brandPronunciationAudioUrl: true,
        logoKey: true,
        logoUrl: true,
        website: true,
        instagramUrl: true,
        productType: true,
        otherCategoryLabel: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            email: true,
            phone: true,
            phoneVerified: true,
            phoneOtpLastStatus: true,
          },
        },
        brandCategories: { select: { category: true } },
      } as any,
    });

    if (!profile) {
      throw new NotFoundException('Brand profile not found');
    }

    return this.mapBrandProfile(profile);
  }

  /** Public wrapper for auth signup orchestration after commit. */
  async finalizeOwnedBrandProfileAssets(params: {
    brandProfileId: string;
    actorUserId: string;
    logoKey?: string;
    pronunciationAudioKey?: string;
  }): Promise<BrandProfileResponseDto> {
    const profile = await this.finalizeBrandProfileAssetsAndLoad(params);
    void this.events.emit('brand-welcome', {
      entityId: params.brandProfileId,
    });
    // Start the "never ordered" re-engagement drip from signup. It stops the
    // moment the brand pays for an order or saves a creator (at which point the
    // wishlist drip takes over), so the two never overlap.
    void this.events.emit('brand-never-ordered', {
      entityId: params.brandProfileId,
    });
    return profile;
  }

  /**
   * Authenticated brand setup. Creates the owned brand profile for a user who
   * already has a session but no BrandProfile — the single point both signup
   * routes pass through (email+password at the role-choice step, Google on the
   * brand setup screen), and so where the BrandRegistration conversion is
   * reported to Meta.
   *
   * `meta` carries the attribution read in the user's own browser; it is only
   * used for that event.
   */
  async createOwnedBrandProfileForUser(
    userId: string,
    dto: CreateBrandProfileDto,
    meta?: MetaBrowserAttribution,
  ): Promise<BrandProfileResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const contactFullName =
      dto.contactFullName?.trim() ||
      user.name?.trim() ||
      user.email.split('@')[0] ||
      'Brand';

    if (!contactFullName) {
      throw new BadRequestException('contactFullName is required');
    }

    const logoKey = dto.logoKey?.trim();
    const pronunciationAudioKey = dto.brandPronunciationAudioKey?.trim();

    const brandProfileId = await this.prisma.$transaction(
      async (tx) => {
        const createdId = await this.runCreateOwnedBrandProfileInTransaction(
          tx,
          userId,
          {
            ...dto,
            contactFullName,
            // contactEmail is optional at signup — mail falls back to User.email.
            ...(dto.contactEmail?.trim()
              ? { contactEmail: dto.contactEmail.trim().toLowerCase() }
              : {}),
            ...(dto.contactPhone?.trim()
              ? { contactPhone: dto.contactPhone.trim() }
              : {}),
          },
          { forcePrimaryBrandRole: true },
        );
        // Registration and its welcome credit move together.
        await this.awardBrandSignupCredit(tx, createdId);
        return createdId;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    const profile = await this.finalizeOwnedBrandProfileAssets({
      brandProfileId,
      actorUserId: userId,
      logoKey,
      pronunciationAudioKey,
    });

    void this.fireBrandRegistrationMetaEvent({
      brandProfileId,
      brandName: profile.brandName,
      email: dto.contactEmail?.trim() || user.email,
      phone: dto.contactPhone?.trim() || null,
      contactFullName,
      meta,
    });

    return profile;
  }

  /**
   * Send the Meta "BrandRegistration" conversion via the Conversions API,
   * deduplicated against the browser pixel's copy by a shared event id derived
   * from the brand profile. Best-effort and fire-and-forget: never blocks or
   * fails brand setup. No-op when the brand dataset is not configured.
   */
  private async fireBrandRegistrationMetaEvent(params: {
    brandProfileId: string;
    brandName: string | null;
    email: string | null;
    phone: string | null;
    contactFullName: string;
    meta?: MetaBrowserAttribution;
  }): Promise<void> {
    if (!this.metaCapi.enabledFor('brand')) return;
    try {
      // The browser pixel builds the same id, so Meta counts the pair once.
      await this.metaCapi.sendEvent({
        audience: 'brand',
        eventName: 'BrandRegistration',
        eventId: brandRegistrationEventId(params.brandProfileId),
        // The browser fires this too, from the page the request came from.
        actionSource: 'website',
        ...(params.meta?.sourceUrl
          ? { eventSourceUrl: params.meta.sourceUrl }
          : {}),
        userData: {
          email: params.email,
          phone: params.phone,
          ...splitFullName(params.contactFullName),
          fbp: params.meta?.fbp,
          fbc: params.meta?.fbc,
          clientIpAddress: params.meta?.ipAddress,
          clientUserAgent: params.meta?.userAgent,
        },
        customData: {
          ...(params.brandName ? { brand_name: params.brandName } : {}),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send BrandRegistration Meta event for ${params.brandProfileId}: ${(error as Error).message}`,
      );
    }
  }

  async listBrands(query: ListBrandsQueryDto): Promise<BrandsListResponseDto> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 50);
    const skip = (page - 1) * limit;
    const search = query.search?.trim() || '';
    const like = search
      ? { contains: search, mode: 'insensitive' as const }
      : null;

    const where = {
      deletedAt: null,
      brandProfile: {
        isNot: null,
      },
      AND: [
        {
          OR: [
            { primaryRole: { name: RoleName.BRAND } },
            { userRoles: { some: { role: { name: RoleName.BRAND } } } },
          ],
        },
        ...(like
          ? [
              {
                OR: [
                  { email: like },
                  { name: like },
                  { brandProfile: { is: { brandName: like } } },
                  { brandProfile: { is: { contactFullName: like } } },
                  { brandProfile: { is: { contactPhone: like } } },
                ],
              },
            ]
          : []),
      ],
    };

    const [total, users] = await this.prisma.$transaction([
      this.prisma.user.count({ where } as any),
      this.prisma.user.findMany({
        where: where as any,
        take: limit,
        skip,
        orderBy: { createdAt: 'desc' },
        include: {
          brandProfile: {
            include: {
              brandCategories: { select: { category: true } },
              _count: { select: { orders: true, wishlists: true } },
            },
          },
        } as any,
      }),
    ]);

    const brandIds = users
      .map((user: any) => user.brandProfile?.id as string | undefined)
      .filter((id): id is string => Boolean(id));
    const ongoingByBrandId = new Map<string, number>();
    if (brandIds.length > 0) {
      const ongoingGroups = await this.prisma.order.groupBy({
        by: ['brandId'],
        where: {
          brandId: { in: brandIds },
          status: { in: ONGOING_ORDER_STATUSES },
        },
        _count: { _all: true },
      });
      for (const group of ongoingGroups) {
        // `brandId` is nullable on Order, so groupBy types the key as
        // `string | null` even though the `in: brandIds` filter above makes a
        // null group impossible. Skip rather than assert, so a future schema
        // change cannot put a `null` key into the map.
        if (!group.brandId) continue;
        ongoingByBrandId.set(group.brandId, group._count._all);
      }
    }

    return {
      items: users.map((user: any) => ({
        userId: user.id,
        brandProfileId: user.brandProfile?.id ?? null,
        email: user.email,
        name: user.name ?? null,
        brandName: user.brandProfile?.brandName ?? null,
        contactFullName: user.brandProfile?.contactFullName ?? null,
        contactPhone: user.brandProfile?.contactPhone ?? null,
        categories:
          user.brandProfile?.brandCategories?.map(
            (bc: { category: BrandCategory }) => bc.category,
          ) ?? [],
        logoUrl: user.brandProfile?.logoUrl ?? null,
        status: user.status,
        utmSource: user.brandProfile?.utmSource ?? null,
        utmMedium: user.brandProfile?.utmMedium ?? null,
        orderCount: user.brandProfile?._count?.orders ?? 0,
        ongoingOrderCount: user.brandProfile?.id
          ? (ongoingByBrandId.get(user.brandProfile.id) ?? 0)
          : 0,
        wishlistCount: user.brandProfile?._count?.wishlists ?? 0,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      })),
      total,
      page,
      limit,
    };
  }

  /**
   * UTM attribution for brand registrations — the brand twin of the order and
   * creator attribution reports.
   *
   * A "registration" is any BrandProfile; the window keys off createdAt, which
   * is stamped when the brand signs up — the moment the UTM is captured. There
   * is no money here (a registration is the conversion), so cohorts carry a
   * registration count only.
   */
  async getBrandAttributionSummary(params: {
    windowDays?: number;
  }): Promise<AdminBrandAttributionSummaryDto> {
    const windowDays =
      params.windowDays && params.windowDays > 0 ? params.windowDays : null;

    const registeredWhere: Prisma.BrandProfileWhereInput = windowDays
      ? {
          createdAt: {
            gte: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000),
          },
        }
      : {};

    const attributedWhere: Prisma.BrandProfileWhereInput = {
      ...registeredWhere,
      utmSource: { not: null },
    };

    // Resolved outside the $transaction tuple so TypeScript keeps the precise
    // groupBy shape (inlined, `_count` widens to `true | {...}`).
    const groupedQuery = this.prisma.brandProfile.groupBy({
      by: ['utmSource', 'utmMedium', 'utmCampaign'],
      where: attributedWhere,
      _count: { _all: true },
      orderBy: { _count: { utmSource: 'desc' } },
    });

    const [totalRegistrations, attributedRegistrations, grouped] =
      await this.prisma.$transaction([
        this.prisma.brandProfile.count({ where: registeredWhere }),
        this.prisma.brandProfile.count({ where: attributedWhere }),
        groupedQuery,
      ]);

    const rows = grouped
      .map((g) => ({
        source: g.utmSource ?? '',
        medium: g.utmMedium ?? '',
        campaign: g.utmCampaign ?? '',
        registrations: g._count._all,
      }))
      .sort((a, b) => b.registrations - a.registrations);

    return {
      windowDays,
      totalRegistrations,
      attributedRegistrations,
      rows,
    };
  }

  /**
   * Admin brand-detail header, keyed on BrandProfile.id (the id carried on each
   * admin brand-list row as `brandProfileId`, and used by Order.brandId and
   * BrandWishlist.brandId).
   */
  async getBrandForAdmin(brandProfileId: string): Promise<AdminBrandDetailDto> {
    const brand = await this.prisma.brandProfile.findUnique({
      where: { id: brandProfileId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            status: true,
            statusChangedAt: true,
            statusChangedBy: { select: { email: true, name: true } },
          },
        },
        brandCategories: { select: { category: true } },
      },
    });
    if (!brand) throw new NotFoundException('Brand not found');

    return {
      brandProfileId: brand.id,
      userId: brand.userId ?? brand.user?.id ?? null,
      email: brand.user?.email ?? brand.contactEmail ?? null,
      name: brand.user?.name ?? null,
      brandName: brand.brandName ?? null,
      contactFullName: brand.contactFullName ?? null,
      contactEmail: brand.contactEmail ?? null,
      contactPhone: brand.contactPhone ?? null,
      website: brand.website ?? null,
      instagramUrl: brand.instagramUrl ?? null,
      logoUrl: brand.logoUrl ?? null,
      categories: brand.brandCategories.map((bc) => bc.category),
      status: brand.user?.status ?? null,
      statusChangedAt: brand.user?.statusChangedAt ?? null,
      statusChangedByName: brand.user?.statusChangedBy?.name ?? null,
      statusChangedByEmail: brand.user?.statusChangedBy?.email ?? null,
      createdAt: brand.createdAt,
      updatedAt: brand.updatedAt,
    };
  }

  /**
   * Admin: list a brand's wishlists (named creator shortlists) with the
   * creators in each, for the admin brand-detail page. Keyed on
   * BrandProfile.id (== BrandWishlist.brandId).
   */
  async listBrandWishlistsForAdmin(
    brandProfileId: string,
  ): Promise<AdminBrandWishlistsResponseDto> {
    const rows = await this.prisma.brandWishlist.findMany({
      where: { brandId: brandProfileId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { creators: true } },
        creators: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            creator: {
              select: {
                id: true,
                displayName: true,
                profileImageUrl: true,
                city: true,
              },
            },
          },
        },
      },
    });

    return {
      items: rows.map((w) => ({
        id: w.id,
        name: w.name,
        creatorCount: w._count.creators,
        shareEnabled: w.shareEnabled,
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
        creators: w.creators.map((wc) => ({
          id: wc.creator.id,
          displayName: wc.creator.displayName ?? null,
          profileImageUrl: wc.creator.profileImageUrl ?? null,
          city: wc.creator.city ?? null,
        })),
      })),
    };
  }

  /**
   * Deactivate or reactivate a brand user.
   *
   * Deactivating flips `User.status` to DEACTIVATED, which every access path
   * already enforces — login, `/me`, the admin guard, the workspace guard and
   * password reset all require ACTIVE. Nothing is deleted, so the brand, its
   * orders and its wishlists stay intact and reactivating restores access.
   *
   * Ongoing orders do NOT block this the way they blocked deletion: that guard
   * existed to prevent irreversible data loss, and a deactivation can simply be
   * undone. The admin UI shows the ongoing count so the call is made with it in
   * view.
   */
  async setBrandUserActive(
    adminUserId: string,
    userId: string,
    active: boolean,
  ): Promise<BrandUserStatusDto> {
    if (adminUserId === userId) {
      // Without this an admin holding a brand profile could lock themselves out.
      throw new BadRequestException('You cannot change your own status');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        deletedAt: true,
        status: true,
        statusChangedAt: true,
        brandProfile: { select: { id: true } },
      },
    });

    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }
    if (!user.brandProfile) {
      throw new BadRequestException('User does not have brand access');
    }

    const status = active ? UserStatus.ACTIVE : UserStatus.DEACTIVATED;
    if (user.status === status) {
      // Already in the requested state — report it rather than writing again,
      // and keep the existing stamp so a no-op cannot claim credit for someone
      // else's change.
      return {
        userId: user.id,
        status,
        statusChangedAt: user.statusChangedAt,
      };
    }

    const [updated] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        // Stamped alongside the status itself, so the two can never disagree
        // about who put the account in its current state.
        data: {
          status,
          statusChangedAt: new Date(),
          statusChangedById: adminUserId,
        },
        select: { id: true, status: true, statusChangedAt: true },
      }),
      // Drop their sessions so deactivation takes effect immediately rather
      // than when the refresh token happens to expire. Harmless when
      // reactivating — they simply log in again.
      this.prisma.session.deleteMany({ where: { userId } }),
    ]);

    this.logger.log(
      `brand user ${updated.id} set to ${updated.status} by admin ${adminUserId}`,
    );

    return {
      userId: updated.id,
      status: updated.status,
      statusChangedAt: updated.statusChangedAt,
    };
  }

  async getBrandProfileForActor(params: {
    actorUserId: string;
    brandProfileId?: string;
  }): Promise<BrandProfileResponseDto> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId ?? null,
    });
    if (!ctx.brandProfileId) {
      throw new NotFoundException('Brand profile not found');
    }
    const profile = await this.prisma.brandProfile.findUnique({
      where: { id: ctx.brandProfileId },
      select: {
        id: true,
        userId: true,
        contactFullName: true,
        contactEmail: true,
        contactPhone: true,
        brandName: true,
        brandPronunciationAudioKey: true,
        brandPronunciationAudioUrl: true,
        logoKey: true,
        logoUrl: true,
        website: true,
        instagramUrl: true,
        productType: true,
        otherCategoryLabel: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            email: true,
            phone: true,
            phoneVerified: true,
            phoneOtpLastStatus: true,
          },
        },
        brandCategories: { select: { category: true } },
      } as any,
    });
    if (!profile) {
      throw new NotFoundException('Brand profile not found');
    }
    return this.mapBrandProfile(profile);
  }

  async updateBrandProfileForActor(params: {
    actorUserId: string;
    dto: UpdateBrandProfileDto;
    brandProfileId?: string;
  }): Promise<BrandProfileResponseDto> {
    const dto = params.dto;
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId ?? null,
    });
    // A managing agency runs the brand's campaigns, not its identity. Letting
    // one rewrite the brand name, logo or contact details would let it change
    // who the creator thinks they are dealing with, and would undermine the
    // completeness gate the brand had to pass to connect the agency at all.
    this.brandAccess.assertNotActingAsAgency(ctx, 'Editing the brand profile');
    const brandProfileId = ctx.brandProfileId;
    if (!brandProfileId) {
      throw new NotFoundException('Brand profile not found');
    }
    const userId = params.actorUserId;
    const existing: any = await this.prisma.brandProfile.findUnique({
      where: { id: brandProfileId },
      select: {
        id: true,
        logoKey: true,
        brandPronunciationAudioKey: true,
        otherCategoryLabel: true,
      },
    } as any);
    if (!existing) {
      throw new NotFoundException('Brand profile not found');
    }

    const trimmedName =
      dto.brandName === undefined ? undefined : dto.brandName.trim();
    if (trimmedName !== undefined && !trimmedName) {
      throw new BadRequestException('brandName cannot be empty');
    }

    let website: string | null | undefined;
    if (dto.website === undefined) {
      website = undefined;
    } else if (dto.website === null) {
      website = null;
    } else {
      website = dto.website.trim() || null;
    }

    let instagramUrl: string | null | undefined;
    if (dto.instagramUrl === undefined) {
      instagramUrl = undefined;
    } else if (dto.instagramUrl === null) {
      instagramUrl = null;
    } else {
      instagramUrl = dto.instagramUrl.trim() || null;
    }

    const data: Record<string, unknown> = {};
    if (trimmedName !== undefined) {
      data.brandName = trimmedName;
    }
    if (website !== undefined) {
      data.website = website;
    }
    if (instagramUrl !== undefined) {
      data.instagramUrl = instagramUrl;
    }

    if (dto.contactFullName !== undefined) {
      const v = dto.contactFullName.trim();
      if (!v) {
        throw new BadRequestException('contactFullName cannot be empty');
      }
      data.contactFullName = v;
    }
    if (dto.contactEmail !== undefined) {
      // Empty/null clears contactEmail; outbound mail then falls back to User.email.
      data.contactEmail = (dto.contactEmail ?? '').trim() || null;
    }
    if (dto.contactPhone !== undefined) {
      const v = dto.contactPhone.trim();
      if (v.length < 7) {
        throw new BadRequestException('contactPhone is too short');
      }
      data.contactPhone = v;
    }

    if (dto.productType !== undefined) {
      data.productType = dto.productType;
    }

    const logoKeyRaw = dto.logoKey;
    if (logoKeyRaw !== undefined) {
      if (logoKeyRaw === null || logoKeyRaw === '') {
        data.logoKey = null;
        data.logoUrl = null;
      } else {
        const logoKey = logoKeyRaw.trim();
        if (this.storage.isTempBrandLogoKeyForUser(userId, logoKey)) {
          this.assertTempBrandLogoKeyOwner(userId, logoKey);
          const finalLogoKey = await this.storage.finalizeBrandLogoKey({
            tempKey: logoKey,
            brandProfileId: existing.id,
            deleteTemp: true,
          });
          data.logoKey = finalLogoKey;
          data.logoUrl = this.storage.buildCdnUrl(finalLogoKey);
        } else if (logoKey === (existing.logoKey ?? '')) {
          // Unchanged final key from the client; leave logo as-is.
        } else {
          throw new BadRequestException('Invalid logoKey');
        }
      }
    }

    let pronunciationAudioToDelete: string | null = null;
    const pronunciationKeyRaw = dto.brandPronunciationAudioKey;
    if (pronunciationKeyRaw !== undefined) {
      if (pronunciationKeyRaw === null || pronunciationKeyRaw === '') {
        data.brandPronunciationAudioKey = null;
        data.brandPronunciationAudioUrl = null;
        if (existing.brandPronunciationAudioKey) {
          pronunciationAudioToDelete = existing.brandPronunciationAudioKey;
        }
      } else {
        const pKey = pronunciationKeyRaw.trim();
        if (
          this.storage.isTempBrandPronunciationAudioKeyForUser(userId, pKey)
        ) {
          this.assertTempBrandPronunciationAudioKeyOwner(userId, pKey);
          if (
            existing.brandPronunciationAudioKey &&
            existing.brandPronunciationAudioKey !== pKey
          ) {
            pronunciationAudioToDelete = existing.brandPronunciationAudioKey;
          }
          const finalPKey =
            await this.storage.finalizeBrandPronunciationAudioKey({
              tempKey: pKey,
              brandProfileId: existing.id,
              deleteTemp: true,
            });
          data.brandPronunciationAudioKey = finalPKey;
          data.brandPronunciationAudioUrl = this.storage.buildCdnUrl(finalPKey);
        } else if (pKey === (existing.brandPronunciationAudioKey ?? '')) {
          // unchanged final key
        } else {
          throw new BadRequestException('Invalid brandPronunciationAudioKey');
        }
      }
    }

    const hasScalarUpdates = Object.keys(data).length > 0;
    const hasCategoryUpdates = dto.categories !== undefined;

    if (!hasScalarUpdates && !hasCategoryUpdates) {
      return this.getBrandProfileForActor({
        actorUserId: userId,
        brandProfileId,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      if (hasScalarUpdates) {
        await tx.brandProfile.update({
          where: { id: brandProfileId },
          data: data as any,
        });
      }
      if (hasCategoryUpdates) {
        const uniqueCategories = [...new Set(dto.categories ?? [])];
        const includesOther = uniqueCategories.includes(BrandCategory.OTHER);
        const existingOther = existing.otherCategoryLabel ?? null;
        const requestedOther =
          dto.otherCategoryLabel === undefined
            ? undefined
            : dto.otherCategoryLabel;

        if (includesOther) {
          const label =
            requestedOther === undefined
              ? (existingOther ?? '')
              : (requestedOther ?? '');
          const trimmed = String(label).trim();
          if (!trimmed) {
            throw new BadRequestException(
              'otherCategoryLabel is required for OTHER category',
            );
          }
          await tx.brandProfile.update({
            where: { id: brandProfileId },
            data: { otherCategoryLabel: trimmed } as any,
          });
        } else {
          // If OTHER is not selected, clear any stored custom label.
          await tx.brandProfile.update({
            where: { id: brandProfileId },
            data: { otherCategoryLabel: null } as any,
          });
        }

        await tx.brandProfileBrandCategory.deleteMany({
          where: { brandProfileId: existing.id },
        });
        if (uniqueCategories.length) {
          await tx.brandProfileBrandCategory.createMany({
            data: uniqueCategories.map((category) => ({
              brandProfileId: existing.id,
              category,
            })),
            skipDuplicates: true,
          });
        }
      }
    });

    if (pronunciationAudioToDelete) {
      try {
        await this.storage.deleteObjectIfExists(pronunciationAudioToDelete);
      } catch {
        // non-fatal
      }
    }

    return this.getBrandProfileForActor({
      actorUserId: userId,
      // resolveBrandContext reports "no brand" as null; this method's param is
      // optional, and it converts back to null itself on the way in.
      brandProfileId: ctx.brandProfileId ?? undefined,
    });
  }
}
