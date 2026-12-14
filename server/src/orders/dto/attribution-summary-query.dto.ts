import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Query for the admin attribution report. The only knob is the window: how
 * many days back to count orders. Omit it (or pass 0) for all time.
 */
export class AttributionSummaryQueryDto {
  @ApiPropertyOptional({
    example: 30,
    description:
      'Count orders placed in the last N days. Omit or 0 for all time. ' +
      'Capped at 365.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  windowDays?: number;
}
