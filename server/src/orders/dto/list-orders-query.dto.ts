import { ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

function toOptionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === true || value === false) return value;
  if (Array.isArray(value)) return toOptionalBoolean(value[0]);
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes') return true;
    if (s === 'false' || s === '0' || s === 'no') return false;
  }
  return undefined;
}

export class ListOrdersQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    enum: OrderStatus,
    description: 'Filter orders by lifecycle status',
  })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({
    description:
      'Filter orders to any of these lifecycle statuses (a status tab maps to ' +
      'several). Sent as a comma-separated list, e.g. "ACCEPTED,CREATOR_PAYMENT_DONE".',
    isArray: true,
    enum: OrderStatus,
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : value,
  )
  @IsEnum(OrderStatus, { each: true })
  statuses?: OrderStatus[];

  @ApiPropertyOptional({
    description: 'Filter orders by brand (BrandProfile id)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiPropertyOptional({
    description: 'Filter orders by agency (Agency id)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  agencyId?: string;

  @ApiPropertyOptional({
    example: true,
    description:
      'When true, list only orders whose promised due date falls on today ' +
      "(IST) with the delivery still owed. Today's date, not the remaining " +
      'hours: an order due at 1:19pm is due today all day. Takes precedence ' +
      'over inGracePeriod and statuses.',
  })
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  dueToday?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'When true, list only orders currently in the delivery grace period: ' +
      'today (IST) is after the promised due date and on or before the ' +
      'grace deadline, with the delivery still owed. Takes precedence over ' +
      'statuses.',
  })
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  inGracePeriod?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'When true, list only orders whose grace deadline date is already past ' +
      '(IST) with the delivery still owed by the creator. Takes precedence ' +
      'over dueToday, inGracePeriod and statuses.',
  })
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  overdue?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'When true, list only orders whose brief is accepted and which need a ' +
      'physical product the brand has not marked shipped yet. Takes ' +
      'precedence over overdue, dueToday, inGracePeriod and statuses.',
  })
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  awaitingProductShipment?: boolean;

  @ApiPropertyOptional({
    enum: ['BRAND', 'CREATOR', 'DISPUTE'],
    description:
      'Narrow a cancellation stage to how the order was ended. BRAND and ' +
      'CREATOR match Order.cancelledOnBehalfOf: the brand cancelled, or the ' +
      'creator rejected the brief. DISPUTE is the third way an order ends — ' +
      'an admin resolving a dispute in the brand\u2019s favour — which ' +
      'records no side, and is matched by a resolved-refunded dispute with ' +
      'no attributed side instead. Applied on top of the status filter, so ' +
      'it only ever narrows a list already scoped to a cancellation status.',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(['BRAND', 'CREATOR', 'DISPUTE'])
  cancelledBy?: 'BRAND' | 'CREATOR' | 'DISPUTE';

  @ApiPropertyOptional({
    example: 'acme',
    maxLength: 120,
    description:
      'Free-text search over the parties on the order and its id: creator ' +
      'display name, brand name, agency name, the client brand named on the ' +
      'brief, the agency credited with placing it, or an order id (a whole ' +
      'uuid, or the leading characters the UI shows as "Order #AB12CD34"). ' +
      'Applies across every lifecycle status, so the status tab badges count ' +
      'the matches in each stage.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  search?: string;
}
