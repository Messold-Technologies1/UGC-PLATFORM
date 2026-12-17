import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderActionActorDto } from './order-action-actor.dto';

/**
 * One hand-made stage move, as the admin order page shows it (admin views
 * only — a brand or creator never sees who in support moved their order).
 */
export class OrderStageChangeDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'PRODUCT_RECEIVED' })
  fromStatus!: string;

  @ApiProperty({ example: 'PRODUCT_SHIPPED' })
  toStatus!: string;

  @ApiProperty({
    description: 'Whether the brand and creator were told about this move',
  })
  notified!: boolean;

  @ApiProperty({
    type: [String],
    description:
      'What the move undid, in the words the admin confirmed ("product receipt", "delivery deadline")',
  })
  cleared!: string[];

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiPropertyOptional({
    type: () => OrderActionActorDto,
    nullable: true,
    description: 'The admin who moved it; null if that user has been deleted',
  })
  actor?: OrderActionActorDto | null;
}
