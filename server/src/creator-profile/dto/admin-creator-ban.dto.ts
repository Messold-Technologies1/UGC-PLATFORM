import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { OrderStatus } from '@prisma/client';
import { MAX_CREATOR_BAN_DAYS } from '../creator-ban.util';

/** One order standing between a creator and a ban. */
export class CreatorBanBlockingOrderDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  @ApiProperty({ example: 'Standard' })
  packageNameSnapshot!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Buying brand or agency, whichever placed it',
  })
  buyerName?: string | null;

  @ApiProperty()
  createdAt!: Date;
}

/**
 * Whether a creator can be banned right now, and what is in the way.
 *
 * Always returns the blocking orders rather than a bare boolean: when a ban is
 * refused the admin's next question is "which orders?", and answering it in the
 * same response is what lets the dialog list them instead of sending the admin
 * off to the orders tab to find out.
 */
export class CreatorBanStatusDto {
  @ApiProperty({ description: 'Serving a ban right now' })
  banned!: boolean;

  @ApiPropertyOptional({ nullable: true, description: 'When the ban lifts' })
  bannedUntil?: Date | null;

  @ApiPropertyOptional({ nullable: true })
  bannedAt?: Date | null;

  @ApiPropertyOptional({ nullable: true })
  bannedReason?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Ban length the admin set, in days',
  })
  bannedDays?: number | null;

  @ApiProperty({
    description: 'No orders in flight, so a ban can be applied',
  })
  canBan!: boolean;

  @ApiProperty({
    type: () => [CreatorBanBlockingOrderDto],
    description:
      'Orders still in flight. Empty when the creator can be banned.',
  })
  blockingOrders!: CreatorBanBlockingOrderDto[];
}

export class BanCreatorDto {
  @ApiProperty({
    description: 'How many days the ban runs for, from now',
    minimum: 1,
    maximum: MAX_CREATOR_BAN_DAYS,
    example: 14,
  })
  @IsInt()
  @Min(1)
  @Max(MAX_CREATOR_BAN_DAYS)
  days!: number;

  @ApiProperty({
    description: 'Why the creator is being banned (required)',
    maxLength: 2000,
    example: 'Repeatedly missed delivery deadlines without notice.',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  reason!: string;
}
