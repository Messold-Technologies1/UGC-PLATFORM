import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

/** Audio MIME types a browser can realistically produce for a voice clip. */
export const VOICE_SAMPLE_CONTENT_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
] as const;

export class SetVoiceLanguageDto {
  @ApiProperty({
    example: 'tamil',
    description:
      "Catalog slug of the language to make primary. Must be one of the creator's own profile languages.",
  })
  @IsString()
  @MaxLength(64)
  languageSlug!: string;
}

export class PresignVoiceSampleUploadDto {
  @ApiProperty({ enum: VOICE_SAMPLE_CONTENT_TYPES, example: 'audio/webm' })
  @IsIn(VOICE_SAMPLE_CONTENT_TYPES as unknown as string[])
  contentType!: string;

  @ApiPropertyOptional({ example: 240000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  contentLength?: number;
}

export class SaveVoiceSampleDto {
  @ApiProperty({
    example: 'creator-voice/<creatorId>/<uuid>.webm',
    description: 'Key returned by the presign call, after the PUT succeeded.',
  })
  @IsString()
  @Matches(/^creator-voice\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]+$/i, {
    message: 'audioKey is not a voice-sample key',
  })
  audioKey!: string;

  @ApiProperty({
    example: 3,
    description:
      'Which of the ten scripted lines was read, 1-10. Must belong to the primary language.',
  })
  @IsInt()
  @Min(1)
  lineNumber!: number;

  @ApiPropertyOptional({
    example: 6200,
    description: 'Clip length in milliseconds, as measured by the browser.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  durationMs?: number;

  @ApiPropertyOptional({ example: 98304 })
  @IsOptional()
  @IsInt()
  @Min(1)
  sizeBytes?: number;

  @ApiPropertyOptional({ enum: VOICE_SAMPLE_CONTENT_TYPES })
  @IsOptional()
  @IsIn(VOICE_SAMPLE_CONTENT_TYPES as unknown as string[])
  contentType?: string;
}

export class VoiceLanguageOptionDto {
  @ApiProperty({ example: 'tamil' })
  slug!: string;

  @ApiProperty({ example: 'Tamil' })
  label!: string;

  @ApiProperty({
    example: true,
    description: 'Whether this is the language the creator records in.',
  })
  isPrimary!: boolean;

  @ApiProperty({
    example: true,
    description:
      'Whether scripted lines exist for this language. False means picking it falls back to the English lines.',
  })
  hasScripts!: boolean;
}

export class VoiceScriptLineDto {
  @ApiProperty({ example: '3f1c...' })
  id!: string;

  @ApiProperty({ example: 3 })
  lineNumber!: number;

  @ApiProperty({ example: 'Hello! This is my voice...' })
  text!: string;
}

export class VoiceSampleDto {
  @ApiProperty({ example: '9a2e...' })
  id!: string;

  @ApiProperty({ example: 'tamil' })
  languageSlug!: string;

  @ApiProperty({ example: 'Tamil' })
  languageLabel!: string;

  @ApiProperty({ example: 'Hello! This is my voice...' })
  scriptText!: string;

  @ApiProperty({ example: 'creator-voice/<creatorId>/<uuid>.webm' })
  audioKey!: string;

  @ApiProperty({ nullable: true, example: 'https://cdn.example.com/...' })
  audioUrl!: string | null;

  @ApiProperty({ nullable: true, example: 6200 })
  durationMs!: number | null;

  @ApiProperty({ example: '2026-12-21T10:00:00.000Z' })
  createdAt!: string;
}

export class VoiceSectionResponseDto {
  @ApiProperty({
    type: [VoiceLanguageOptionDto],
    description:
      "The creator's own profile languages, which are the only choices offered.",
  })
  languages!: VoiceLanguageOptionDto[];

  @ApiProperty({
    nullable: true,
    example: 'tamil',
    description:
      'Null when the creator speaks several languages and has not yet picked one to record in.',
  })
  primaryLanguageSlug!: string | null;

  @ApiProperty({
    type: [VoiceScriptLineDto],
    description:
      'The ten lines for the primary language. Empty until a primary language is chosen.',
  })
  scriptLines!: VoiceScriptLineDto[];

  @ApiProperty({
    example: false,
    description:
      'True when the primary language has no scripts of its own and the English lines are being shown instead.',
  })
  scriptsFallbackToEnglish!: boolean;

  @ApiProperty({ type: VoiceSampleDto, nullable: true })
  sample!: VoiceSampleDto | null;
}
