import { ApiPropertyOptional } from '@nestjs/swagger';

import {
  VOICE_SAMPLE_MAX_SECONDS,
  VOICE_SAMPLE_MIN_SECONDS,
  VOICE_SAMPLE_SCRIPT_IDS,
} from '../creator-voice-sample-scripts';
import { CreatorContentVolumeBucket, CreatorGender } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  IsE164Phone,
  NormalizeE164Phone,
} from '../../common/phone/phone-e164.util';
import {
  CreatorAddOnCreateDto,
  CreatorPackageCreateDto,
} from './create-creator-profile.dto';
import { CreatorFacetSelectionInputDto } from './creator-facet-selection-input.dto';
import { CreatorProfileLanguageInputDto } from './creator-profile-language-input.dto';
import { PUBLIC_PAGE_TEMPLATE_IDS } from '../public-page-templates';

export class UpdateCreatorProfileDto {
  @ApiPropertyOptional({ example: 'Jane Doe' })
  @IsOptional()
  @IsString()
  displayName?: string;

  @ApiPropertyOptional({
    example: 'v3',
    enum: PUBLIC_PAGE_TEMPLATE_IDS,
    description:
      'Template the creator-facing public profile page renders with. Creators may change this at any time.',
  })
  @IsOptional()
  @IsString()
  @IsIn(PUBLIC_PAGE_TEMPLATE_IDS as unknown as string[])
  publicPageTemplate?: string;

  @ApiPropertyOptional({
    example: '+919876543210',
    description:
      'Updates User.phone (E.164). If the number changes, phoneVerified is cleared until OTP verification.',
  })
  @IsOptional()
  @IsString()
  @NormalizeE164Phone()
  @IsE164Phone()
  phone?: string;

  @ApiPropertyOptional({
    example: 'creator-profile/<profileId>/intro/<uuid>.mp4',
    description:
      'Intro video S3 key under creator-profile/<id>/intro/ from presign, or empty string to remove.',
  })
  @IsOptional()
  @IsString()
  introVideoKey?: string;

  @ApiPropertyOptional({
    example: 'creator-profile/<profileId>/voice-sample/<uuid>.webm',
    description:
      'Voice sample S3 key under creator-profile/<id>/voice-sample/ from presign, or empty string to remove. Send voiceSampleScriptId and voiceSampleDurationSeconds alongside it; both are stamped onto the recording and cleared with it.',
  })
  @IsOptional()
  @IsString()
  voiceSampleKey?: string;

  @ApiPropertyOptional({
    example: VOICE_SAMPLE_SCRIPT_IDS[0],
    enum: VOICE_SAMPLE_SCRIPT_IDS,
    description:
      'Which platform script the creator read. Required whenever voiceSampleKey sets a recording; ignored when clearing.',
  })
  @ValidateIf((dto: UpdateCreatorProfileDto) =>
    Boolean(dto.voiceSampleKey?.trim()),
  )
  @IsIn(VOICE_SAMPLE_SCRIPT_IDS)
  voiceSampleScriptId?: string;

  @ApiPropertyOptional({
    example: 31,
    description: `Clip length in whole seconds as measured in the browser (${VOICE_SAMPLE_MIN_SECONDS}-${VOICE_SAMPLE_MAX_SECONDS}). Required whenever voiceSampleKey sets a recording.`,
  })
  @ValidateIf((dto: UpdateCreatorProfileDto) =>
    Boolean(dto.voiceSampleKey?.trim()),
  )
  @IsInt()
  @Min(VOICE_SAMPLE_MIN_SECONDS)
  @Max(VOICE_SAMPLE_MAX_SECONDS)
  voiceSampleDurationSeconds?: number;

  @ApiPropertyOptional({
    example: 'creator-profile/<profileId>/profile-image/<uuid>.jpg',
    description:
      'Profile image S3 key under creator-profile/<id>/profile-image/ from presign, or empty string to remove.',
  })
  @IsOptional()
  @IsString()
  profileImageKey?: string;

  @ApiPropertyOptional({ example: 'India' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  countryName?: string;

  @ApiPropertyOptional({ example: 'Karnataka' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  stateName?: string;

  @ApiPropertyOptional({ example: 'Bengaluru' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  city?: string;

  @ApiPropertyOptional({ example: 'One line about the creator.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  bio?: string;

  @ApiPropertyOptional({ enum: CreatorGender })
  @IsOptional()
  @IsEnum(CreatorGender)
  gender?: CreatorGender;

  @ApiPropertyOptional({ example: '1995-04-15' })
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  shippingAddress?: string;

  @ApiPropertyOptional({ example: 'creator@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  contactEmail?: string;

  @ApiPropertyOptional({
    example: '@jane',
    description: 'Instagram handle or profile URL (plain string).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  instagramUrl?: string;

  @ApiPropertyOptional({
    example: '@jane',
    description: 'YouTube handle or profile URL (plain string).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  youtubeUrl?: string;

  @ApiPropertyOptional({
    example: '@jane',
    description: 'Snapchat handle or profile URL (plain string).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  snapchatUrl?: string;

  @ApiPropertyOptional({ enum: CreatorContentVolumeBucket })
  @IsOptional()
  @IsEnum(CreatorContentVolumeBucket)
  contentVolume?: CreatorContentVolumeBucket;

  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @IsInt()
  @Min(0)
  collaborationCount?: number;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @IsInt()
  @Min(0)
  travelRadius?: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  onLocationAvailable?: boolean;

  /**
   * When true, this update is an explicit "Go Live" — the backend may latch
   * `completeProfile` if the checklist is satisfied. When omitted/false the
   * update is a draft save: data is persisted but the profile is NOT published.
   */
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  goLive?: boolean;

  /**
   * Required when `goLive` is true. Creator must accept AI Content, Usage Rights,
   * Payout, and Creator Guidelines policies before going live.
   */
  @ApiPropertyOptional({
    description:
      'Must be true when goLive is true. Confirms acceptance of AI Content, Usage Rights, Payout, and Creator Guidelines policies.',
    example: true,
  })
  @ValidateIf((o: UpdateCreatorProfileDto) => o.goLive === true)
  @IsBoolean()
  @Equals(true, {
    message:
      'You must accept the AI Content, Usage Rights, Payout, and Creator Guidelines policies to go live.',
  })
  acceptedGoLivePolicies?: boolean;

  @ApiPropertyOptional({
    type: [CreatorFacetSelectionInputDto],
    description:
      'When provided, replaces non-language facet selections. Use profileLanguages for LANGUAGE.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatorFacetSelectionInputDto)
  facetSelections?: CreatorFacetSelectionInputDto[];

  @ApiPropertyOptional({ type: [CreatorProfileLanguageInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatorProfileLanguageInputDto)
  profileLanguages?: CreatorProfileLanguageInputDto[];

  @ApiPropertyOptional({ type: [CreatorPackageCreateDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreatorPackageCreateDto)
  packages?: CreatorPackageCreateDto[];

  @ApiPropertyOptional({ type: [CreatorAddOnCreateDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatorAddOnCreateDto)
  addOns?: CreatorAddOnCreateDto[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'Accepted for API compatibility; ignored when updating (persona tags were removed).',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  personaTags?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  restrictions?: string[];
}
