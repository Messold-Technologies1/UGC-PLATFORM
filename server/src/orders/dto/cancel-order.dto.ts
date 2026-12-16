import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderCancellationReason } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelOrderDto {
  @ApiProperty({
    enum: OrderCancellationReason,
    description:
      'Which option the brand picked in the cancel dialog. Resolved to the sentence stored in cancellationReason and sent to the creator.',
    example: OrderCancellationReason.CAMPAIGN_POSTPONED,
  })
  @IsEnum(OrderCancellationReason)
  reasonCode!: OrderCancellationReason;

  @ApiPropertyOptional({
    description:
      'Anything the brand wants to add. Optional for every option except OTHER, which is nothing without it — the service enforces that rather than this DTO, since it depends on reasonCode.',
    maxLength: 2000,
    example: 'Shoot moved to next quarter.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
