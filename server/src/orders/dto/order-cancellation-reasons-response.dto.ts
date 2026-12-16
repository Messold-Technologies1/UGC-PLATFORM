import { ApiProperty } from '@nestjs/swagger';
import { OrderCancellationReason } from '@prisma/client';

export class OrderCancellationReasonOptionDto {
  @ApiProperty({ enum: OrderCancellationReason })
  code!: OrderCancellationReason;

  @ApiProperty({
    description: 'What the brand sees in the dropdown.',
    example: 'Campaign postponed',
  })
  label!: string;

  @ApiProperty({
    description:
      'Whether the brand must also type a note before this option can be submitted.',
  })
  requiresNote!: boolean;
}

export class OrderCancellationReasonsResponseDto {
  @ApiProperty({
    type: [OrderCancellationReasonOptionDto],
    description: 'In the order they should be shown.',
  })
  reasons!: OrderCancellationReasonOptionDto[];
}
