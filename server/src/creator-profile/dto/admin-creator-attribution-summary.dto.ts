import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Query for the creator attribution report: the day window to count over. */
export class CreatorAttributionSummaryQueryDto {
  @ApiPropertyOptional({
    example: 30,
    description: 'Count completions in the last N days. Omit or 0 for all time.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  windowDays?: number;
}

/**
 * One UTM cohort of creators who finished their profile: every creator whose
 * first Go Live latched completeProfile while carrying this exact (source,
 * medium, campaign). A null tag surfaces as the empty string so a creator
 * tagged with only a source still groups into one bucket.
 */
export class CreatorAttributionSummaryRowDto {
  @ApiProperty({ example: 'notification' })
  source!: string;

  @ApiProperty({ example: 'whatsapp' })
  medium!: string;

  @ApiProperty({ example: 'creator-profile-incomplete-reminder' })
  campaign!: string;

  @ApiProperty({
    example: 8,
    description: 'Creators who completed their profile under this UTM.',
  })
  completions!: number;
}

/**
 * The creator side of the attribution report: how many profile completions
 * each UTM cohort drove, with the denominators so the attributed share reads.
 *
 * Unlike orders there is no money here — a completed profile is the conversion
 * — so cohorts carry a completion count only.
 */
export class AdminCreatorAttributionSummaryDto {
  @ApiProperty({
    example: 30,
    nullable: true,
    description: 'Window in days (completions in the last N days). Null = all time.',
  })
  windowDays!: number | null;

  @ApiProperty({
    example: 140,
    description: 'Total creators who completed their profile in the window.',
  })
  totalCompletions!: number;

  @ApiProperty({
    example: 22,
    description: 'Completions in the window that carried a utm_source.',
  })
  attributedCompletions!: number;

  @ApiProperty({
    type: [CreatorAttributionSummaryRowDto],
    description: 'Per-UTM cohorts, most completions first.',
  })
  rows!: CreatorAttributionSummaryRowDto[];
}
