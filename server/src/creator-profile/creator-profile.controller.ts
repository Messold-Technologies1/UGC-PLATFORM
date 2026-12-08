import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequiredWorkspace } from '../auth/decorators/required-workspace.decorator';
import { readBrandProfileIdFromRequest } from '../brand-access/brand-context.util';
import {
  FirstOrderFreeEligibleRequestDto,
  FirstOrderFreeEligibleResponseDto,
} from './dto/first-order-free-eligible.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { WorkspacePermissionGuard } from '../auth/guards/workspace-permission.guard';
import { ListCreatorsQueryDto } from './dto/list-creators-query.dto';
import { CreatorSearchAnalyticsService } from './creator-search-analytics.service';
import { AUTH_COOKIE_NAMES } from '../auth/auth.service';

/**
 * Set by the browse page's server-side prefetch of page 1. That request is a
 * page render, not somebody searching: it carries no cookies (its response is
 * shared between viewers and cached, so it must not be keyed to one of them),
 * which made every one of them look like an anonymous visitor filtering.
 */
const PREFETCH_HEADER = 'x-gocollab-prefetch';
import { UpdateCreatorProfileDto } from './dto/update-creator-profile.dto';
import { CreatorsPublicListResponseDto } from './dto/creators-public-list-response.dto';
import { CreatorProfileResponseDto } from './dto/creator-profile-response.dto';
import { CreatorProfileService } from './creator-profile.service';
import {
  PresignProfileIntroVideoUploadDto,
  PresignUploadResponseDto,
} from './dto/presign-profile-intro-video-upload.dto';
import {
  PresignProfileImageUploadDto,
  PresignProfileImageUploadResponseDto,
} from './dto/presign-profile-image-upload.dto';
import { PresignVoiceSampleUploadDto } from './dto/presign-voice-sample-upload.dto';
import { CreatorSuggestionItemDto } from './dto/creator-suggestion-item.dto';
import { CreatorFacetOptionsResponseDto } from './dto/creator-facet-options-response.dto';
import { CreatorLanguageOptionsResponseDto } from './dto/creator-language-options-response.dto';
import { CreatorAddOnOptionsResponseDto } from './dto/creator-addon-options-response.dto';
import { AddCreatorAddOnsDto } from './dto/add-creator-addons.dto';
import { CreatorPayoutDetailsService } from './creator-payout-details.service';
import { CreatorUnavailabilityService } from './creator-unavailability.service';
import { UpsertCreatorPayoutDetailsDto } from './dto/upsert-creator-payout-details.dto';
import { CreatorPayoutDetailsMaskedDto } from './dto/creator-payout-details-masked.dto';
import { CreatorProfileCompletenessDto } from './dto/creator-profile-completeness.dto';
import {
  CreatorUnavailabilityDto,
  UpsertCreatorUnavailabilityDto,
} from './dto/creator-unavailability.dto';
import { SuggestedCreatorsResponseDto } from './dto/suggested-creators-response.dto';
import { CreatorReviewsService } from '../creator-reviews/creator-reviews.service';
import { ListCreatorRatingReviewsQueryDto } from '../creator-reviews/dto/list-creator-rating-reviews-query.dto';
import { ListCreatorRatingReviewsResponseDto } from '../creator-reviews/dto/list-creator-rating-reviews-response.dto';
import { CreatorDemoVideosService } from '../creator-demo-videos/creator-demo-videos.service';
import { DemoVideoResponseDto } from '../creator-demo-videos/dto/demo-video-response.dto';
import { Throttle } from '@nestjs/throttler';
import { CreatorBioGeneratorService } from './creator-bio-generator.service';
import {
  GenerateCreatorBioDto,
  GeneratedBioResponseDto,
} from './dto/generate-creator-bio.dto';
import { FacetOtherResolverService } from './facet-other-resolver.service';
import {
  ResolveFacetOtherDto,
  FacetOtherResolveResponseDto,
} from './dto/resolve-facet-other.dto';
import { CreatorEngagementService } from './creator-engagement.service';
import { RecordCreatorEngagementDto } from './dto/record-creator-engagement.dto';

@ApiTags('Creators')
@ApiBearerAuth()
@Controller('creators')
export class CreatorProfileController {
  constructor(
    private readonly creatorProfileService: CreatorProfileService,
    private readonly creatorPayoutDetailsService: CreatorPayoutDetailsService,
    private readonly creatorUnavailabilityService: CreatorUnavailabilityService,
    private readonly creatorReviewsService: CreatorReviewsService,
    private readonly creatorDemoVideosService: CreatorDemoVideosService,
    private readonly creatorBioGeneratorService: CreatorBioGeneratorService,
    private readonly facetOtherResolverService: FacetOtherResolverService,
    private readonly creatorEngagementService: CreatorEngagementService,
    private readonly searchAnalytics: CreatorSearchAnalyticsService,
  ) {}

  @Post(':id/engagement')
  @HttpCode(HttpStatus.NO_CONTENT)
  // Generous, because it is one call per profile opened and the browse grid is
  // meant to be clicked through — but bounded, because the route is public and
  // the count it feeds decides where a creator sits on the board.
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Record a profile view or an add-to-cart against a creator',
    description:
      'Both already go to the Meta pixel; this keeps our own dated copy, ' +
      'which is what the fortnightly browse reshuffle is ranked on. ' +
      'Fire-and-forget: it answers 204 whether or not the count landed, so a ' +
      'drawer never fails to open because a counter did.',
  })
  @ApiNoContentResponse({ description: 'Recorded, or quietly dropped' })
  async recordEngagement(
    @Param('id') id: string,
    @Body() dto: RecordCreatorEngagementDto,
  ): Promise<void> {
    await this.creatorEngagementService.record(id, dto.kind);
  }

  @Post('facets/resolve-other')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Canonicalize a free-text "Other" facet value with AI',
    description:
      'Maps the typed value to an existing option (synonym/typo), adds it to the catalog as a new option if it is a valid new value, or rejects it if inappropriate/invalid.',
  })
  @ApiOkResponse({ type: FacetOtherResolveResponseDto })
  async resolveFacetOther(
    @Body() dto: ResolveFacetOtherDto,
  ): Promise<FacetOtherResolveResponseDto> {
    // Read-only classification — writes to the catalog happen only on profile save.
    return this.facetOtherResolverService.classify(dto.dimension, dto.text);
  }

  @Post('profile/generate-bio')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Generate a short creator bio with AI',
    description:
      'Generates a brand-facing first-person bio from the wizard signals (niche, creator type, languages, location, age, gender). The creator name is never included. Returns 503 when AI is not configured.',
  })
  @ApiCreatedResponse({ type: GeneratedBioResponseDto })
  async generateBio(
    @Body() dto: GenerateCreatorBioDto,
  ): Promise<GeneratedBioResponseDto> {
    const bio = await this.creatorBioGeneratorService.generateBio(dto);
    return { bio };
  }

  @Post('profile/uploads/presign-intro-video')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Presigned URL for creator intro video upload',
    description:
      'Returns a presigned PUT upload; key is under creator-profile/<id>/intro/. Pass creatorProfileId when acting as admin (JWT user has no creator row). Owners may omit it and their profile is resolved from the JWT.',
  })
  @ApiCreatedResponse({ type: PresignUploadResponseDto })
  async presignProfileIntroVideoUpload(
    @Body() dto: PresignProfileIntroVideoUploadDto,
    @Req()
    req: Request & { user: { id: string } },
  ): Promise<PresignUploadResponseDto> {
    return this.creatorProfileService.presignProfileIntroVideoUpload(
      req.user.id,
      dto,
    );
  }

  @Post('profile/uploads/presign-voice-sample')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Presigned URL for a creator voice sample upload',
    description:
      'Returns a presigned PUT upload for the mandatory portfolio voice sample; key is under creator-profile/<id>/voice-sample/. Audio content types only. Pass creatorProfileId when acting as admin (JWT user has no creator row). Owners may omit it and their profile is resolved from the JWT.',
  })
  @ApiCreatedResponse({ type: PresignUploadResponseDto })
  async presignVoiceSampleUpload(
    @Body() dto: PresignVoiceSampleUploadDto,
    @Req()
    req: Request & { user: { id: string } },
  ): Promise<PresignUploadResponseDto> {
    return this.creatorProfileService.presignVoiceSampleUpload(req.user.id, dto);
  }

  @Post('profile/uploads/presign-profile-image')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Presigned URL for creator profile image upload',
    description:
      'Returns a presigned PUT upload; key is under creator-profile/<id>/profile-image/. Pass creatorProfileId when acting as admin (JWT user has no creator row). Owners may omit it and their profile is resolved from the JWT.',
  })
  @ApiCreatedResponse({ type: PresignProfileImageUploadResponseDto })
  async presignProfileImageUpload(
    @Body() dto: PresignProfileImageUploadDto,
    @Req()
    req: Request & { user: { id: string } },
  ): Promise<PresignProfileImageUploadResponseDto> {
    return this.creatorProfileService.presignProfileImageUpload(
      req.user.id,
      dto,
    );
  }

  @Post('first-order-free-eligible')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary: "Per-brand 'first order free' eligibility for a set of creators",
    description:
      'Returns the subset of the given creators whose first order is free for the signed-in brand (promo enabled AND no prior order with them). Empty for guests. Kept separate from the cacheable creators list so the per-brand flag is never shared-cached.',
  })
  @ApiOkResponse({ type: FirstOrderFreeEligibleResponseDto })
  async firstOrderFreeEligible(
    @Body() dto: FirstOrderFreeEligibleRequestDto,
    @Req() req: Request & { user?: { id: string } },
  ): Promise<FirstOrderFreeEligibleResponseDto> {
    const eligibleCreatorIds =
      await this.creatorProfileService.firstOrderFreeEligibleIds({
        actorUserId: req.user?.id ?? null,
        brandProfileId: readBrandProfileIdFromRequest(req),
        creatorIds: dto.creatorIds ?? [],
      });
    return { eligibleCreatorIds };
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary: 'List creators (paginated)',
    description:
      'Discovery list for brands and guests: does not include phone numbers or Instagram URLs. Use admin pending-approvals or creator detail as admin/owner for those fields. When a brand is signed in, each card carries a per-brand "first order free" eligibility flag.',
  })
  @ApiOkResponse({ type: CreatorsPublicListResponseDto })
  async listCreators(
    @Query() query: ListCreatorsQueryDto,
    @Req() req: Request & { user?: { id: string }; cookies?: Record<string, string> },
  ): Promise<CreatorsPublicListResponseDto> {
    const actorUserId = req.user?.id ?? null;
    const brandProfileId = readBrandProfileIdFromRequest(req) ?? null;
    const result = await this.creatorProfileService.listCreators(query, {
      actorUserId,
      brandProfileId,
    });

    // Recorded here rather than in the service: `listCreators` is also called
    // internally by the admin order board, and that is not somebody searching.
    // Page 1 only — infinite scroll fetches pages 2..n with the same filters,
    // which continues a search rather than starting a new one. The call is
    // fire-and-forget inside the service, so discovery never waits on it.
    const isPrefetch = req.headers?.[PREFETCH_HEADER] === '1';
    if ((query.page ?? 1) === 1 && !isPrefetch) {
      this.searchAnalytics.record({
        query,
        actorUserId,
        activeBrandProfileId: brandProfileId,
        // No user, but a token was sent: OptionalJwtAuthGuard ignores one it
        // cannot verify and answers 200, so a signed-in brand whose 15-minute
        // token aged out mid-session would otherwise be filed as a stranger.
        hadLapsedSession:
          !actorUserId && Boolean(req.cookies?.[AUTH_COOKIE_NAMES.accessToken]),
        resultCount: result.total,
      });
    }

    return result;
  }

  @Get('facet-options')
  @ApiOperation({
    summary: 'List predefined creator facet options (catalog)',
  })
  @ApiOkResponse({ type: CreatorFacetOptionsResponseDto })
  async listFacetOptions(): Promise<CreatorFacetOptionsResponseDto> {
    return this.creatorProfileService.listFacetOptions();
  }

  @Get('facet-options/languages')
  @ApiOperation({
    summary: 'List creator language facet options (catalog)',
    description:
      'Returns CreatorFacetOption rows with dimension LANGUAGE (slug, label, sortOrder), for profile language pickers and filters.',
  })
  @ApiOkResponse({ type: CreatorLanguageOptionsResponseDto })
  async listCreatorLanguageOptions(): Promise<CreatorLanguageOptionsResponseDto> {
    return this.creatorProfileService.listCreatorLanguageOptions();
  }

  @Get('add-on-options')
  @ApiOperation({
    summary: 'List predefined creator add-on options (catalog)',
  })
  @ApiOkResponse({ type: CreatorAddOnOptionsResponseDto })
  async listAddOnOptions(): Promise<CreatorAddOnOptionsResponseDto> {
    return this.creatorProfileService.listAddOnOptions();
  }

  @Get('suggestions/categories')
  @ApiOperation({
    summary: "List creator's category facet options (catalog)",
    description:
      'Returns CreatorFacetOption rows for dimension CONTENT_CATEGORY (same slugs as facetSelections).',
  })
  @ApiOkResponse({ type: () => [CreatorSuggestionItemDto] })
  async listCategorySuggestions(): Promise<CreatorSuggestionItemDto[]> {
    return this.creatorProfileService.listCategorySuggestions();
  }

  @Get('suggestions/restrictions')
  @ApiOperation({ summary: 'List creator restriction suggestions' })
  @ApiOkResponse({ type: () => [CreatorSuggestionItemDto] })
  async listRestrictionSuggestions(): Promise<CreatorSuggestionItemDto[]> {
    return this.creatorProfileService.listRestrictionSuggestions();
  }

  @Get('profile/me')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary: 'Get creator profile for the authenticated user',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async getMyCreatorProfile(
    @Req()
    req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.getCreatorProfileForCurrentUser(
      req.user.id,
    );
  }

  @Get('profile/me/completeness')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      "What the signed-in creator's profile is still missing, re-evaluated live (Go-Live checklist + OTP verification + payout details)",
  })
  @ApiOkResponse({ type: CreatorProfileCompletenessDto })
  async getMyProfileCompleteness(
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorProfileCompletenessDto> {
    return this.creatorProfileService.getCompletenessForCurrentCreator(
      req.user.id,
    );
  }

  @Get('profile/me/payout-details')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Get payout details for manual transfers (masked; full account/UPI only visible to admins)',
  })
  @ApiOkResponse({ type: CreatorPayoutDetailsMaskedDto })
  async getMyPayoutDetails(
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorPayoutDetailsMaskedDto> {
    return this.creatorPayoutDetailsService.getMaskedForCurrentCreator(
      req.user.id,
    );
  }

  @Patch('profile/me/payout-details')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Partially update bank / UPI details for manual creator payouts (only provided fields are changed)',
  })
  @ApiOkResponse({ type: CreatorPayoutDetailsMaskedDto })
  async patchMyPayoutDetails(
    @Body() dto: UpsertCreatorPayoutDetailsDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorPayoutDetailsMaskedDto> {
    return this.creatorPayoutDetailsService.upsertForCurrentCreator(
      req.user.id,
      dto,
    );
  }

  @Get('profile/me/unavailability')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Get the authenticated creator scheduled unavailability (null when available / no schedule)',
  })
  @ApiOkResponse({ type: CreatorUnavailabilityDto })
  async getMyUnavailability(
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorUnavailabilityDto | null> {
    return this.creatorUnavailabilityService.getForCurrentCreator(req.user.id);
  }

  @Put('profile/me/unavailability')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Set or update the authenticated creator unavailability date range (can be future-dated)',
  })
  @ApiOkResponse({ type: CreatorUnavailabilityDto })
  async upsertMyUnavailability(
    @Body() dto: UpsertCreatorUnavailabilityDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorUnavailabilityDto> {
    return this.creatorUnavailabilityService.upsertForCurrentCreator(
      req.user.id,
      dto,
    );
  }

  @Delete('profile/me/unavailability')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiOperation({
    summary: 'Clear scheduled unavailability (creator becomes available)',
  })
  async clearMyUnavailability(
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.creatorUnavailabilityService.clearForCurrentCreator(req.user.id);
  }

  @Get(':id/rating-reviews')
  @ApiOperation({
    summary: 'List brand ratings and reviews for a creator (paginated)',
  })
  @ApiOkResponse({ type: ListCreatorRatingReviewsResponseDto })
  async listCreatorRatingReviews(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListCreatorRatingReviewsQueryDto,
  ): Promise<ListCreatorRatingReviewsResponseDto> {
    return this.creatorReviewsService.listForCreator({
      creatorId: id,
      query,
    });
  }

  @Get(':id/suggested')
  @ApiOperation({
    summary: 'Suggested creators for a profile page (same content category)',
    description:
      'Public discovery helper for brand (or guest) creator profile pages: returns up to five other approved creators sharing at least one CONTENT_CATEGORY facet with the anchor. Only available when the anchor creator is approved (404 otherwise). No authentication required.',
  })
  @ApiOkResponse({ type: () => SuggestedCreatorsResponseDto })
  async listSuggestedCreators(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SuggestedCreatorsResponseDto> {
    return this.creatorProfileService.listSuggestedCreators(id);
  }

  @Get('public/:slug')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary: 'Get creator by public profile slug',
    description:
      'Public discovery endpoint keyed by the creator publicSlug (unique; base from display name with optional numeric suffix on collision). Same visibility rules as GET /creators/:id.',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async getCreatorByPublicSlug(
    @Param('slug') slug: string,
    @Req()
    req: Request & { user?: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.getCreatorByPublicSlug(
      req.user?.id ?? null,
      slug,
      readBrandProfileIdFromRequest(req),
    );
  }

  @Get('demo-intro-videos')
  @ApiOperation({
    summary:
      'List active example intro videos for the wizard "watch a few examples" gallery',
    description:
      'Declared ahead of GET /creators/:id so the literal path always wins the match.',
  })
  @ApiOkResponse({ type: [DemoVideoResponseDto] })
  async listDemoIntroVideos(): Promise<DemoVideoResponseDto[]> {
    return this.creatorDemoVideosService.listActive();
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary: 'Get creator by creator profile id (public)',
    description:
      'Public discovery endpoint. Phone, verification flag, and Instagram URL are only present for the profile owner and admins; anonymous and other authenticated viewers do not receive those properties.',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async getCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Req()
    req: Request & { user?: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.getCreatorById(
      req.user?.id ?? null,
      id,
      readBrandProfileIdFromRequest(req),
    );
  }

  @Patch(':id')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Update creator profile (replace languages/facets/persona/restrictions/packages/addOns if provided)',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async updateCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCreatorProfileDto,
    @Req()
    req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.updateCreatorProfile(
      req.user.id,
      id,
      dto,
    );
  }

  @Patch(':id/withdraw')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Withdraw a submitted (Self complete / Awaiting review) profile back to Building so it can be edited and resubmitted',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async withdrawCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.withdrawCreatorProfileForEditing(
      req.user.id,
      id,
    );
  }

  @Patch(':id/add-ons')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Add or update add-ons for a creator profile (by name, append-only)',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async addOrUpdateAddOns(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddCreatorAddOnsDto,
    @Req()
    req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.addOrUpdateAddOns(req.user.id, id, dto);
  }

  @Delete(':id')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiOperation({ summary: 'Delete creator profile' })
  async deleteCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Req()
    req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.creatorProfileService.deleteCreatorProfile(req.user.id, id);
  }
}
