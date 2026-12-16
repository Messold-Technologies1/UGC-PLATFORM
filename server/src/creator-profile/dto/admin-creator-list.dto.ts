import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { CreatorFilterQueryDto } from './list-creators-query.dto';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApprovalStatus, CreatorGender } from '@prisma/client';
import { CreatorPortfolioVideoPreviewResponseDto } from './creator-profile-response.dto';
import { CreatorPublicListItemDto } from './creator-public-list-item.dto';
import { PendingCreatorContentCategoryDto } from './pending-creator-approval-list-item.dto';

export enum AdminCreatorListSegment {
  PENDING = 'pending',
  APPROVED = 'approved',
  NON_APPROVED = 'non_approved',
  INCOMPLETE = 'incomplete',
  SELF_COMPLETED = 'self_completed',
  WITHDRAWN = 'withdrawn',
  LISTED = 'listed',
  /// Listed AND every requirement met, including the post-listing intro video.
  LISTED_COMPLETE = 'listed_complete',
  /// Listed but still missing something — the outreach cohort.
  LISTED_INCOMPLETE = 'listed_incomplete',
  FEATURED = 'featured',
  /// Serving an admin ban right now. Its own stage because a ban leaves the
  /// creator's real stage untouched underneath — they return to it when the
  /// ban lapses — so a banned creator has to be lifted out of the stage they
  /// would otherwise still count towards.
  BANNED = 'banned',
}

export class AdminCreatorsListQueryDto extends CreatorFilterQueryDto {
  @ApiProperty({
    enum: AdminCreatorListSegment,
    example: AdminCreatorListSegment.LISTED,
  })
  @IsEnum(AdminCreatorListSegment)
  segment!: AdminCreatorListSegment;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    example: 'jane',
    description: 'Search by creator display name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

/**
 * The same search and filters the list takes, for the tab counts.
 *
 * The counts have to be computed against the identical predicate the rows
 * are, or a tab advertises a number you cannot get to by clicking it.
 */
export class AdminCreatorSegmentCountsQueryDto extends CreatorFilterQueryDto {
  @ApiPropertyOptional({ example: 'jane' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

/**
 * Cities in use across creators, for the admin filter menu.
 *
 * Derived from the creators that exist rather than a catalog, so every option
 * leads to at least one result somewhere. The facet filters (niche, creator
 * type, appearance, occupation, language) read the same shared catalog the
 * browse page does and need nothing here.
 */
export class AdminCreatorFilterOptionsDto {
  @ApiProperty({ example: ['Bengaluru', 'Mumbai'], type: [String] })
  cities!: string[];
}

export class AdminCreatorListItemDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Jane Doe' })
  displayName!: string;

  @ApiPropertyOptional({ example: '+919876543210', nullable: true })
  phone?: string | null;

  @ApiProperty({ example: true })
  phoneVerified!: boolean;

  @ApiPropertyOptional({ example: 'jane@example.com', nullable: true })
  contactEmail?: string | null;

  @ApiPropertyOptional({ example: 'Bengaluru', nullable: true })
  city?: string | null;

  @ApiPropertyOptional({ example: 'Karnataka', nullable: true })
  stateName?: string | null;

  @ApiPropertyOptional({ example: 'India', nullable: true })
  countryName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  bio?: string | null;

  @ApiPropertyOptional({ enum: CreatorGender, nullable: true })
  gender?: CreatorGender | null;

  @ApiPropertyOptional({ example: 28, nullable: true })
  age?: number | null;

  @ApiPropertyOptional({ nullable: true })
  instagramUrl?: string | null;

  @ApiPropertyOptional({ nullable: true })
  driveLink?: string | null;

  @ApiPropertyOptional({ nullable: true })
  profileImageUrl?: string | null;

  @ApiProperty({ type: [PendingCreatorContentCategoryDto] })
  contentCategories!: PendingCreatorContentCategoryDto[];

  @ApiProperty({ type: [CreatorPortfolioVideoPreviewResponseDto] })
  portfolioVideos!: CreatorPortfolioVideoPreviewResponseDto[];

  @ApiProperty({ enum: ApprovalStatus })
  approvalStatus!: ApprovalStatus;

  @ApiProperty({ example: false })
  completeProfile!: boolean;

  @ApiProperty({ example: false })
  isListed!: boolean;

  @ApiProperty({
    example: false,
    description:
      'Serving an admin ban right now. Independent of isListed, which a ban ' +
      'deliberately leaves alone so the creator returns to their own stage ' +
      'when it lapses.',
  })
  banned!: boolean;

  @ApiPropertyOptional({ nullable: true, description: 'When the ban lifts' })
  bannedUntil?: Date | null;

  @ApiPropertyOptional({ nullable: true })
  bannedReason?: string | null;

  @ApiPropertyOptional({ nullable: true })
  bannedDays?: number | null;

  @ApiPropertyOptional({
    example: 'notification',
    nullable: true,
    description:
      'utm_source captured when the profile was completed (last-touch): ' +
      '"notification" if a reminder drove it, else the acquisition source (e.g. "ig").',
  })
  utmSource!: string | null;

  @ApiPropertyOptional({
    example: 'email',
    nullable: true,
    description: 'utm_medium at completion (email/whatsapp/push, or e.g. "paid").',
  })
  utmMedium!: string | null;

  @ApiPropertyOptional({
    example: 'creator-profile-resubmit-reminder',
    nullable: true,
    description: 'utm_campaign at completion (the reminder event, or an ad campaign).',
  })
  utmCampaign!: string | null;

  @ApiProperty({ example: false })
  isFeatured!: boolean;

  @ApiProperty({
    example: false,
    description: "This brand's first order with the creator is free (₹0)",
  })
  firstOrderFreeEnabled!: boolean;

  @ApiPropertyOptional({ example: 1, nullable: true })
  featureRank?: number | null;

  @ApiPropertyOptional({ example: '2026-08-01T00:00:00.000Z', nullable: true })
  featuredUntil?: Date | null;

  @ApiPropertyOptional({ nullable: true })
  rejectionReason?: string | null;

  @ApiPropertyOptional({ nullable: true })
  rejectedAt?: Date | null;

  @ApiPropertyOptional({ nullable: true })
  approvedAt?: Date | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'When the creator last withdrew their profile for editing',
  })
  withdrawnAt?: Date | null;

  @ApiPropertyOptional({ example: '4.50', nullable: true })
  avgRating?: string | null;

  @ApiPropertyOptional({ example: 12 })
  reviewCount?: number;

  @ApiPropertyOptional({ example: '1500.00', nullable: true })
  startingPrice?: string | null;

  @ApiProperty({ example: true })
  onLocationAvailable!: boolean;

  @ApiPropertyOptional({
    example: 'Bipasha Roy',
    nullable: true,
    description: 'Admin who listed / approved this creator',
  })
  approvedByName?: string | null;

  @ApiPropertyOptional({
    example: 'Bipasha Roy',
    nullable: true,
    description:
      'Admin who sent this creator from Self complete to Awaiting review',
  })
  reviewSentByName?: string | null;

  @ApiPropertyOptional({
    example: 12400,
    nullable: true,
    description:
      "Follower count from the creator's live Instagram connection. Null when no Instagram is connected, when the connection has expired or been revoked, or when the last sync did not report a count.",
  })
  instagramFollowers?: number | null;

  @ApiPropertyOptional({
    example: 'jane.creates',
    nullable: true,
    description: 'Handle of the live Instagram connection, if any.',
  })
  instagramUsername?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Requirements this LISTED creator is still missing, re-evaluated live ' +
      '(Go-Live checklist + OTP verification + payout details; intro video is ' +
      'optional). Empty when nothing is missing. Only populated for the ' +
      'listed_complete / listed_incomplete segments.',
    example: ['OTP verification', 'Payout details'],
  })
  missingRequirements?: string[];

  @ApiProperty({
    example: 'k7m2p9qx',
    description:
      'Opaque public profile slug. Always valid; redirects to the name URL ' +
      'once a name has been revealed.',
  })
  publicSlug!: string;

  @ApiProperty({
    example: false,
    description:
      "True when an admin has revealed this creator's name on their public " +
      'page. The name shown there is `displayName`. Orders, chat and browse ' +
      'stay anonymous either way.',
  })
  publicNameRevealed!: boolean;

  @ApiPropertyOptional({
    example: 'riya-sharma',
    nullable: true,
    description: 'Canonical URL segment while the name is revealed.',
  })
  publicNameSlug?: string | null;

  @ApiProperty({
    example: false,
    description:
      'True when another creator has the same name, so this URL carries a ' +
      'numeric suffix (/riya-sharma-2) to keep the two pages apart.',
  })
  publicNameShared!: boolean;

  @ApiProperty()
  submittedAt!: Date;
}

export class AdminCreatorsListResponseDto {
  @ApiProperty({ type: [AdminCreatorListItemDto] })
  items!: AdminCreatorListItemDto[];

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;
}

export class AdminFirstOrderFreeDto {
  @ApiProperty({
    example: true,
    description: 'Enable or disable "first order free" for this creator',
  })
  @IsBoolean()
  enabled!: boolean;
}

export class AdminCreatorSegmentCountsDto {
  @ApiProperty({ example: 3 })
  pending!: number;

  @ApiProperty({ example: 42 })
  approved!: number;

  @ApiProperty({ example: 5 })
  nonApproved!: number;

  @ApiProperty({ example: 12 })
  incomplete!: number;

  @ApiProperty({ example: 6 })
  selfCompleted!: number;

  @ApiProperty({ example: 2 })
  withdrawn!: number;

  @ApiProperty({ example: 30 })
  listed!: number;

  @ApiProperty({ example: 18 })
  listedComplete!: number;

  @ApiProperty({ example: 12 })
  listedIncomplete!: number;

  @ApiProperty({ example: 5 })
  featured!: number;

  @ApiProperty({ example: 1, description: 'Creators serving a ban right now' })
  banned!: number;
}

/**
 * What the admin board sends after a drag: the run of creators from the very
 * first card through the furthest one the move touched, in their new order.
 * Only that leading run needs saving — everything past it still falls back to
 * the default newest-first ordering, which is what keeps a freshly listed
 * creator surfacing near the top instead of behind every arranged card.
 */
export class AdminSaveBrowseOrderDto {
  @ApiProperty({
    type: [String],
    example: ['uuid-first', 'uuid-second'],
    description:
      'Listed creator ids, starting at the first card on the board, in the ' +
      'order brands should see them. Each id at most once; every id must be ' +
      'a listed creator.',
  })
  @IsArray()
  @ArrayMaxSize(2000)
  @IsUUID('4', { each: true })
  creatorIds!: string[];
}

export class AdminBrowseOrderQueryDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

/**
 * A browse card as the admin board needs it: everything a brand's card
 * carries, plus the creator's real name. The public card deliberately shows
 * brands the opaque public slug in its `name`, which leaves an admin looking
 * at a wall of identifiers with no way to tell one creator from another.
 */
export class AdminBrowseOrderCreatorDto extends CreatorPublicListItemDto {
  @ApiProperty({ example: 'Jane Doe', description: "The creator's real name" })
  displayName!: string;
}

export class AdminBrowseOrderListResponseDto {
  @ApiProperty({ type: () => [AdminBrowseOrderCreatorDto] })
  items!: AdminBrowseOrderCreatorDto[];

  @ApiProperty({ example: 547 })
  total!: number;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 50 })
  limit!: number;

  @ApiProperty({
    required: false,
    nullable: true,
    example: '2026-10-16T04:00:00.000Z',
    description:
      'When the fortnightly reshuffle last rewrote this order. Null before ' +
      'the first run. Anything an admin drags after this is theirs until the ' +
      'next one.',
  })
  lastReshuffledAt!: string | null;

  @ApiProperty({
    example: '2026-11-01T04:00:00.000Z',
    description: 'When the next scheduled reshuffle will rewrite it.',
  })
  nextReshuffleAt!: string;
}

export class AdminCreatorPublicNameDto {
  @ApiProperty({
    example: true,
    description:
      "Show the creator's name (their profile `displayName`) on their public " +
      'page. False returns the page to the anonymous niche headline.',
  })
  @IsBoolean()
  reveal!: boolean;
}

export class AdminCreatorPublicNameResultDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: true })
  publicNameRevealed!: boolean;

  @ApiPropertyOptional({ example: 'Riya Sharma', nullable: true })
  publicDisplayName!: string | null;

  @ApiPropertyOptional({ example: 'riya-sharma', nullable: true })
  publicNameSlug!: string | null;

  @ApiProperty({ example: 'k7m2p9qx' })
  publicSlug!: string;

  @ApiProperty({
    example: 'riya-sharma',
    description:
      'Slug the public page is served from now: the name slug when a name is ' +
      'revealed, otherwise the opaque slug.',
  })
  canonicalSlug!: string;

  @ApiProperty({
    example: false,
    description:
      "True when another creator already has this name, so this one's URL " +
      'got a numeric suffix.',
  })
  publicNameShared!: boolean;
}
