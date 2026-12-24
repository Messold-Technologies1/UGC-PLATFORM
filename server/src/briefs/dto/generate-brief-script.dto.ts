import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BriefContentType,
  BriefDurationBucket,
  BriefShootLocationKind,
  BriefToneStyle,
} from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * The brief, as it stands on screen, for AI script generation.
 *
 * Sent from the form's live state rather than read from a saved row: the brand
 * presses Generate while filling the brief in, before anything is saved. So
 * every field is optional here even though the form requires most of them —
 * what the server actually insists on is checked in the service, which needs
 * only enough to write about something real.
 *
 * Deliberately a subset of CreateBriefDto: no images, no audio, no shipping
 * flags, nothing that cannot be turned into a sentence of prompt.
 */
export class GenerateBriefScriptDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  brandName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  industry?: string;

  @ApiPropertyOptional({
    description: 'True for a physical product, false for a service.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  isProduct?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  productName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4_000)
  productDescription?: string;

  @ApiPropertyOptional({ enum: BriefDurationBucket })
  @IsOptional()
  @IsEnum(BriefDurationBucket)
  durationBucket?: BriefDurationBucket;

  @ApiPropertyOptional({ enum: BriefContentType, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @IsEnum(BriefContentType, { each: true })
  contentType?: BriefContentType[];

  @ApiPropertyOptional({ enum: BriefToneStyle, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @IsEnum(BriefToneStyle, { each: true })
  toneStyle?: BriefToneStyle[];

  @ApiPropertyOptional({ enum: BriefShootLocationKind })
  @IsOptional()
  @IsEnum(BriefShootLocationKind)
  shootLocationKind?: BriefShootLocationKind;

  @ApiPropertyOptional({ description: 'Key points the video must cover.' })
  @IsOptional()
  @IsString()
  @MaxLength(4_000)
  keyNoteToInclude?: string;

  @ApiPropertyOptional({ description: 'How the video should close.' })
  @IsOptional()
  @IsString()
  @MaxLength(1_000)
  ctaNote?: string;

  @ApiPropertyOptional({ description: "The brand's do's and don'ts." })
  @IsOptional()
  @IsString()
  @MaxLength(4_000)
  finalNotes?: string;

  @ApiPropertyOptional({
    description:
      "The booked creator's main content category, when the brief is being written against an order. Absent for a library brief, which has no creator yet.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  creatorNiche?: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Languages the booked creator speaks, most important first. The script is written in the first of these.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  creatorLanguages?: string[];
}

export class GeneratedBriefScriptsResponseDto {
  @ApiProperty({
    type: [String],
    description:
      'Three scripts, ready to drop into the script field. Different takes on the same brief, not rewordings of one.',
    example: [
      'HOOK: Three weeks in, and...',
      'HOOK: Nobody told me...',
      'HOOK: I almost returned this.',
    ],
  })
  scripts!: string[];
}
