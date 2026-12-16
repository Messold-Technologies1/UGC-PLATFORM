import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Body for an admin force-cancelling an order at any open stage. The reason is
 * mandatory: it is written to the order as its cancellation reason, shown on
 * the admin list and carried into the support cancellation email both parties
 * receive, so a late cancellation always says why on the record.
 */
export class AdminForceCancelOrderDto {
  @ApiProperty({
    description: 'Why the order is being cancelled (required)',
    maxLength: 2000,
    example: 'Creator went unresponsive for 10 days; brand asked to cancel.',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  reason!: string;
}
