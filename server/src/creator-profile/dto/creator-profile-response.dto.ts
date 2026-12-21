import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CreatorTopReviewDto } from '../../creator-reviews/dto/creator-top-review.dto';
import {
  ApprovalStatus,
  CreatorAgeGroup,
  CreatorContentVolumeBucket,
  CreatorFacetDimension,
  CreatorGender,
} from '@prisma/client';

export class CreatorProfileLanguageResponseDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'english' })
  slug!: string;

  @ApiProperty({ example: 'English' })
  label!: string;
}

export class CreatorFacetSelectionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: CreatorFacetDimension })
  dimension!: CreatorFacetDimension;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty({
    description:
      'Niche ordering (CONTENT_CATEGORY only): 0 = primary, 1..2 = secondary.',
  })
  rank!: number;

  @ApiProperty({
    required: false,
    nullable: true,
    description: 'Free text when slug is "other".',
  })
  customLabel!: string | null;
}

export class CreatorPersonaTagResponseDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Clean aesthetic' })
  tag!: string;
}

export class CreatorRestrictionResponseDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'swimwear / beachwear' })
  restriction!: string;
}

export class CreatorPackageResponseDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Basic' })
  name!: string;

  @ApiProperty({
    example: ['1 Video', 'Basic editing'],
    type: [String],
  })
  deliverables!: string[];

  @ApiProperty({ example: 60, description: 'Max 60 seconds.' })
  videoLengthSeconds!: number;

  @ApiProperty({ example: '500' })
  priceAmount!: string;

  @ApiPropertyOptional({
    example: 'USD',
    description:
      "Currency the creator typed their price in. INR when they priced in " +
      'rupees, in which case priceAmountOriginal is null.',
  })
  priceCurrency?: string;

  @ApiPropertyOptional({
    example: '100',
    description: 'The amount as typed, in priceCurrency.',
    nullable: true,
  })
  priceAmountOriginal?: string | null;

  @ApiProperty({ example: 5 })
  deliveryDays!: number;

  @ApiProperty({
    example: 2,
    description: 'Maximum number of revision cycles included in this package.',
  })
  maxRevisions!: number;
}

export class CreatorAddOnResponseDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'On-location shoot fee' })
  name!: string;

  @ApiProperty({ example: '499.00' })
  priceAmount!: string;

  @ApiPropertyOptional({
    example: 'Travel and setup for in-store shoots',
  })
  description?: string | null;
}

export class CreatorPortfolioVideoPreviewResponseDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'uuid' })
  creatorId!: string;

  @ApiProperty({ example: 'https://cdn.example.com/creator-portfolio/...mp4' })
  videoUrl!: string;

  @ApiPropertyOptional({
    example: 'https://cdn.example.com/creator-portfolio/...jpg',
  })
  thumbnailUrl?: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class CreatorVoiceSampleResponseDto {
  @ApiProperty({ example: 'hindi' })
  languageSlug!: string;

  @ApiProperty({
    example: 'Hindi',
    description:
      'Display label for languageSlug. Falls back to the slug itself if the ' +
      'creator has since removed that language from their profile.',
  })
  languageLabel!: string;

  @ApiProperty({
    description:
      'The scripted line the creator read, snapshotted at record time so a ' +
      'later correction to the script catalog cannot change what an existing ' +
      'clip claims to say.',
  })
  scriptText!: string;

  @ApiPropertyOptional({
    example: 'https://cdn.example.com/creator-voice/...webm',
    nullable: true,
  })
  audioUrl!: string | null;

  @ApiPropertyOptional({
    example: 7200,
    nullable: true,
    description:
      'Clip length in milliseconds, measured by the browser before upload. ' +
      'Null when the client could not decode the file.',
  })
  durationMs!: number | null;

  @ApiProperty()
  createdAt!: Date;
}

export class CreatorProfileResponseDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Jane Doe' })
  displayName!: string;

  @ApiProperty({
    example: 'janedoe',
    description:
      'Unique public profile URL slug (lowercase, no spaces). May include a numeric suffix on collision (e.g. janedoe-4821).',
  })
  publicSlug!: string;

  @ApiPropertyOptional({
    example: 'Riya Sharma',
    nullable: true,
    description:
      "Admin-revealed real name, returned ONLY by the public-profile-by-slug " +
      'endpoint that the public page renders from. Null (the default) keeps ' +
      'the creator anonymous. Never present on orders, chat or brand browse.',
  })
  publicDisplayName?: string | null;

  @ApiPropertyOptional({
    example: 'riya-sharma',
    nullable: true,
    description:
      'Canonical public URL segment while a name is revealed. Requests on ' +
      '`publicSlug` redirect here.',
  })
  publicNameSlug?: string | null;

  @ApiProperty({
    example: 'v3',
    description:
      'Template id the public profile page renders with. Clients fall back to their default template for unknown ids.',
  })
  publicPageTemplate!: string;

  @ApiPropertyOptional({
    example: '+919876543210',
    nullable: true,
    description:
      'Account phone from User (E.164). Omitted when the viewer is not the profile owner or an admin.',
  })
  phone?: string | null;

  @ApiPropertyOptional({
    example: true,
    description:
      'Whether the account phone has passed SMS verification. Omitted (not sent) when the viewer is not the profile owner or an admin.',
  })
  phoneVerified?: boolean;

  @ApiPropertyOptional({
    example: 'approved',
    nullable: true,
    description:
      'Last phone OTP outcome on User (`approved` when verification succeeded). ' +
      'Omitted when the viewer is not the profile owner or an admin.',
  })
  phoneOtpLastStatus?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.example.com/creator-profile/<id>/intro/<uuid>.mp4',
    description: 'CDN URL for the creator intro video (optional).',
  })
  introVideoUrl?: string | null;

  @ApiPropertyOptional({
    example:
      'https://cdn.example.com/creator-profile/<id>/profile-image/<uuid>.jpg',
    description: 'CDN URL for the creator profile image (optional).',
  })
  profileImageUrl?: string | null;

  @ApiPropertyOptional({ example: 'India' })
  countryName?: string | null;

  @ApiPropertyOptional({ example: 'Karnataka' })
  stateName?: string | null;

  @ApiPropertyOptional({ example: 'Bengaluru' })
  city?: string | null;

  @ApiPropertyOptional({ example: 'One line about the creator.' })
  bio?: string | null;

  @ApiPropertyOptional({ enum: CreatorGender })
  gender?: CreatorGender | null;

  @ApiPropertyOptional({ example: '1995-04-15' })
  dateOfBirth?: string | null;

  @ApiPropertyOptional({
    description: 'Completed age in years (from dateOfBirth).',
  })
  age?: number | null;

  @ApiPropertyOptional({ enum: CreatorAgeGroup })
  ageGroup?: CreatorAgeGroup | null;

  @ApiPropertyOptional()
  shippingAddress?: string | null;

  @ApiPropertyOptional({
    example: 'creator@example.com',
    description:
      'Omitted when the viewer is not the profile owner or an admin.',
  })
  contactEmail?: string | null;

  @ApiPropertyOptional({
    description:
      'Omitted when the viewer is not the profile owner or an admin.',
  })
  instagramUrl?: string | null;

  @ApiPropertyOptional({
    description:
      'Omitted when the viewer is not the profile owner or an admin.',
  })
  youtubeUrl?: string | null;

  @ApiPropertyOptional({
    description:
      'Omitted when the viewer is not the profile owner or an admin.',
  })
  snapchatUrl?: string | null;

  @ApiPropertyOptional({ enum: CreatorContentVolumeBucket })
  contentVolume?: CreatorContentVolumeBucket | null;

  @ApiProperty()
  collaborationCount!: number;

  @ApiPropertyOptional({
    example: '4.75',
    description: 'Average rating from completed order reviews (string decimal)',
  })
  avgRating?: string | null;

  @ApiProperty({ example: 12, description: 'Number of brand reviews received' })
  reviewCount!: number;

  @ApiProperty({
    example: 24,
    description:
      'Paid orders assigned to this creator (excludes unpaid checkout drafts).',
  })
  totalOrders!: number;

  @ApiProperty({
    example: 18,
    description:
      'Orders successfully completed (ACCEPTED or CREATOR_PAYMENT_DONE / paid out).',
  })
  completedOrders!: number;

  @ApiPropertyOptional({
    example: 200000,
    description:
      'Sum of creator payouts (paise, after platform fee) across CREATOR_PAYMENT_DONE orders. Omitted for non-owner viewers.',
  })
  totalEarningsPaise?: number;

  @ApiPropertyOptional({ example: 15 })
  travelRadius?: number | null;

  @ApiProperty({ example: true })
  onLocationAvailable!: boolean;

  @ApiPropertyOptional({
    enum: ApprovalStatus,
    example: ApprovalStatus.APPROVED,
  })
  approvalStatus?: ApprovalStatus;

  @ApiProperty({
    description:
      'One-way latch: true once the creator has met every Go-Live requirement.',
    example: false,
  })
  completeProfile!: boolean;

  @ApiProperty({
    description:
      'Discovery gate = approved AND completeProfile. Brands only see listed creators.',
    example: false,
  })
  isListed!: boolean;

  @ApiPropertyOptional({
    description: "The creator's 'first order free' promo is enabled.",
    example: false,
  })
  firstOrderFree?: boolean;

  @ApiPropertyOptional({
    description:
      "Promo enabled AND the viewing brand hasn't ordered from this creator yet (their next order would be free). Only set for a brand viewer.",
    example: false,
  })
  firstOrderFreeEligible?: boolean;

  @ApiProperty({
    description:
      'Whether the creator has accepted the Go-Live policies (AI Content, Usage Rights, Payout, Creator Guidelines).',
    example: false,
  })
  acceptedGoLivePolicies!: boolean;

  @ApiPropertyOptional({
    example: 'Does not meet guidelines.',
  })
  rejectionReason?: string | null;

  @ApiProperty({
    type: () => [CreatorProfileLanguageResponseDto],
    description: 'Languages the creator can create in.',
  })
  profileLanguages!: CreatorProfileLanguageResponseDto[];

  @ApiProperty({ type: () => [CreatorFacetSelectionResponseDto] })
  facetSelections!: CreatorFacetSelectionResponseDto[];

  @ApiProperty({ type: () => [CreatorRestrictionResponseDto] })
  restrictions!: CreatorRestrictionResponseDto[];

  @ApiProperty({ type: () => [CreatorPackageResponseDto] })
  packages!: CreatorPackageResponseDto[];

  @ApiProperty({ type: () => [CreatorAddOnResponseDto] })
  addOns!: CreatorAddOnResponseDto[];

  @ApiProperty({
    type: () => [CreatorTopReviewDto],
    description: 'Top-rated brand reviews (up to 3), highest rating first.',
  })
  topReviews!: CreatorTopReviewDto[];

  @ApiPropertyOptional({
    type: () => CreatorVoiceSampleResponseDto,
    nullable: true,
    description:
      'The creator reading one scripted line aloud, so a brand can hear their ' +
      'voice and pronunciation before booking. Null until they record one.',
  })
  voiceSample!: CreatorVoiceSampleResponseDto | null;
}
