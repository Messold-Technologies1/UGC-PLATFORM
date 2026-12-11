import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Query for the brand attribution report: the day window to count over. */
export class BrandAttributionSummaryQueryDto {
  @ApiPropertyOptional({
    example: 30,
    description: 'Count registrations in the last N days. Omit or 0 for all time.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  windowDays?: number;
}

/**
 * One UTM cohort of brand registrations: brands that signed up carrying this
 * exact (source, medium, campaign). A null tag surfaces as the empty string so
 * a brand tagged with only a source still groups into one bucket.
 */
export class BrandAttributionSummaryRowDto {
  @ApiProperty({ example: 'notification' })
  source!: string;

  @ApiProperty({ example: 'email' })
  medium!: string;

  @ApiProperty({ example: 'brand-welcome' })
  campaign!: string;

  @ApiProperty({
    example: 9,
    description: 'Brands that registered under this UTM.',
  })
  registrations!: number;
}

/**
 * The brand side of the attribution report: how many registrations each UTM
 * cohort drove, with the denominators so the attributed share reads. A
 * registration is the conversion — there is no money — so cohorts carry a
 * registration count only.
 */
export class AdminBrandAttributionSummaryDto {
  @ApiProperty({
    example: 30,
    nullable: true,
    description: 'Window in days (registrations in the last N days). Null = all time.',
  })
  windowDays!: number | null;

  @ApiProperty({
    example: 210,
    description: 'Total brands that registered in the window.',
  })
  totalRegistrations!: number;

  @ApiProperty({
    example: 34,
    description: 'Registrations in the window that carried a utm_source.',
  })
  attributedRegistrations!: number;

  @ApiProperty({
    type: [BrandAttributionSummaryRowDto],
    description: 'Per-UTM cohorts, most registrations first.',
  })
  rows!: BrandAttributionSummaryRowDto[];
}
