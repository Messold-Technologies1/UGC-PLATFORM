import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ADMIN_SETTABLE_ORDER_STAGES } from '../admin-order-stage.util';

export class AdminSetOrderStageDto {
  @ApiProperty({
    enum: ADMIN_SETTABLE_ORDER_STAGES,
    description: 'The stage to move the order to',
    example: 'PRODUCT_SHIPPED',
  })
  @IsIn([...ADMIN_SETTABLE_ORDER_STAGES])
  status!: (typeof ADMIN_SETTABLE_ORDER_STAGES)[number];

  @ApiPropertyOptional({
    description:
      'Send the brand and creator the same mail / WhatsApp the real transition sends. Defaults to true; turn it off when correcting a mis-click.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  notify?: boolean;

  @ApiPropertyOptional({
    example: 'BlueDart',
    description: 'Courier / carrier name. Required for PRODUCT_SHIPPED.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  courierName?: string;

  @ApiPropertyOptional({
    example: 'AWB123456789',
    description: 'Tracking ID. Optional on PRODUCT_SHIPPED.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  trackingId?: string;

  @ApiPropertyOptional({
    description:
      'Dispatch date (calendar day, YYYY-MM-DD). Required for PRODUCT_SHIPPED.',
    example: '2026-05-12',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'dispatchDate must be YYYY-MM-DD',
  })
  dispatchDate?: string;
}
