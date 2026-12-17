import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AdminOrderStageResponseDto {
  @ApiProperty()
  orderId!: string;

  @ApiProperty({ description: 'The stage the order was on before this call' })
  previousStatus!: string;

  @ApiProperty({ description: 'The stage it is on now' })
  status!: string;

  @ApiProperty({
    description:
      'Whether the brand and creator were notified. False when the admin turned notifications off, and also on a change that has no template of its own (a rollback).',
  })
  notified!: boolean;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Fields this change cleared, so the response can say what was undone (e.g. courier details on a rollback).',
  })
  cleared?: string[];

  @ApiPropertyOptional({ type: Date, nullable: true })
  deliveryDueAt?: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  deliveryGraceDeadlineAt?: Date | null;
}
