import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, IsUUID } from 'class-validator';
import { OrderDeliveryAssetDto } from './order-delivery-asset.dto';

export class OrderDeliveryItemDto {
  @ApiProperty({ example: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ example: 'uuid' })
  @IsUUID()
  orderId!: string;

  @ApiProperty({ example: 'uuid' })
  @IsUUID()
  creatorId!: string;

  @ApiProperty({
    example: 0,
    description:
      'Number of revisions used so far for this order delivery (0 for the initial delivery).',
  })
  @IsInt()
  revisionsUsed!: number;

  @ApiProperty({ type: () => [OrderDeliveryAssetDto] })
  assets!: OrderDeliveryAssetDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string | null;

  @ApiPropertyOptional({
    description:
      'Brand revision notes this delivery was submitted in response to. Null for the initial delivery or a pending revision that has not been delivered yet.',
  })
  @IsOptional()
  @IsString()
  brandRevisionNote?: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiPropertyOptional({
    enum: ['pending', 'processing', 'ready', 'failed', 'dead'],
    description:
      'Watermark-preview state for this delivery. "pending"/"processing" means ' +
      'the brand-facing preview copies are still being generated. "dead" is ' +
      'terminal: the order never reached DELIVERED and only an admin retry ' +
      'can move it.',
  })
  @IsOptional()
  @IsString()
  previewStatus?: string;

  @ApiPropertyOptional({
    description:
      'ADMIN ONLY. Processing attempts spent on the brand-facing preview. ' +
      'Omitted from brand responses.',
  })
  @IsOptional()
  @IsInt()
  previewAttempts?: number;

  @ApiPropertyOptional({
    description:
      'ADMIN ONLY. Why the last preview attempt failed — the operator copy, ' +
      'written for whoever has to decide between retrying and asking the ' +
      'creator to re-upload. Never sent to brands or creators, who only ever ' +
      'get "we could not process this video".',
  })
  @IsOptional()
  @IsString()
  previewError?: string | null;

  @ApiPropertyOptional({
    description: 'ADMIN ONLY. When previewStatus last changed.',
  })
  @IsOptional()
  previewUpdatedAt?: Date | null;
}
