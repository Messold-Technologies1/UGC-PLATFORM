import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

import { VOICE_SAMPLE_MAX_BYTES } from '../creator-voice-sample-scripts';

export class PresignVoiceSampleUploadDto {
  @ApiProperty({
    example: 'audio/webm',
    description:
      'MIME type of the recording: audio/webm, audio/mp4, audio/mpeg, audio/ogg or audio/wav. Browsers pick this themselves — MediaRecorder reports what it produced.',
  })
  @IsString()
  contentType!: string;

  @ApiPropertyOptional({
    example: 'a505e890-eb10-48b4-920e-4a1c24f0b1f8',
    description:
      'Creator profile id to upload for. Required when the authenticated user is not the profile owner (e.g. admin). Owners may omit this to use their own profile.',
  })
  @IsOptional()
  @IsUUID()
  creatorProfileId?: string;

  @ApiPropertyOptional({
    example: 184_320,
    description: `Optional file size in bytes (max ${VOICE_SAMPLE_MAX_BYTES}).`,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(VOICE_SAMPLE_MAX_BYTES)
  contentLength?: number;
}
