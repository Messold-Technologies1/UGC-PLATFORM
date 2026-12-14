import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { NotificationChannel } from '@prisma/client';

export class NotificationClickQueryDto {
  @ApiPropertyOptional({
    example: 30,
    description: 'Count messages sent in the last N days. Omit or 0 for all time.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  windowDays?: number;
}

export class NotificationClickRecipientsQueryDto extends NotificationClickQueryDto {
  @ApiProperty({ example: 'order-brief-accepted-for-brand' })
  @IsString()
  eventKey!: string;

  @ApiPropertyOptional({ enum: NotificationChannel })
  @IsOptional()
  @IsIn(Object.values(NotificationChannel))
  channel?: NotificationChannel;
}

/** One (event, channel) row of the click report. */
export class NotificationClickSummaryRowDto {
  @ApiProperty({ example: 'order-brief-accepted-for-brand' })
  eventKey!: string;

  @ApiProperty({ example: 'Brief accepted — to brand', nullable: true })
  label!: string | null;

  @ApiProperty({ enum: NotificationChannel, example: NotificationChannel.EMAIL })
  channel!: NotificationChannel;

  @ApiProperty({ example: 120, description: 'Messages sent in the window.' })
  sent!: number;

  @ApiProperty({
    example: 34,
    description: 'Of those, how many had their button clicked at least once.',
  })
  clickedRecipients!: number;

  @ApiProperty({ example: 41, description: 'Total clicks (repeat clicks counted).' })
  totalClicks!: number;

  @ApiProperty({
    example: 28,
    description: 'clickedRecipients / sent as a percentage, 0-100 (rounded).',
  })
  clickRate!: number;
}

export class NotificationClickSummaryDto {
  @ApiProperty({ example: 30, nullable: true })
  windowDays!: number | null;

  @ApiProperty({ type: [NotificationClickSummaryRowDto] })
  rows!: NotificationClickSummaryRowDto[];
}

/** One recipient who clicked, for the event drill-down. */
export class NotificationClickRecipientDto {
  @ApiProperty({ enum: NotificationChannel })
  channel!: NotificationChannel;

  @ApiProperty({ example: 'brand', nullable: true })
  recipientProfileType!: string | null;

  @ApiProperty({ nullable: true })
  recipientProfileId!: string | null;

  @ApiProperty({
    example: 'contact@acme.com',
    description: 'Email address or phone the message went to.',
  })
  toAddress!: string;

  @ApiProperty({ example: 2, description: 'How many times this recipient clicked.' })
  clickCount!: number;

  @ApiProperty({ format: 'date-time' })
  firstClickedAt!: string;

  @ApiProperty({ format: 'date-time' })
  lastClickedAt!: string;
}

export class NotificationClickRecipientsDto {
  @ApiProperty({ example: 'order-brief-accepted-for-brand' })
  eventKey!: string;

  @ApiProperty({ type: [NotificationClickRecipientDto] })
  recipients!: NotificationClickRecipientDto[];
}

/** One order that was opened from a notification click. */
export class OrderClickRowDto {
  @ApiProperty({ description: 'The order whose notification was clicked.' })
  orderId!: string;

  @ApiProperty({ example: 'order-brief-accepted-for-brand' })
  eventKey!: string;

  @ApiProperty({ example: 'Brief accepted — to brand', nullable: true })
  label!: string | null;

  @ApiProperty({ enum: NotificationChannel, description: 'The medium (channel) clicked.' })
  channel!: NotificationChannel;

  @ApiProperty({
    example: 'brand',
    nullable: true,
    description: 'Who opened it (brand / creator / agency).',
  })
  recipientProfileType!: string | null;

  @ApiProperty({ example: 'contact@acme.com' })
  toAddress!: string;

  @ApiProperty({ example: 1 })
  clickCount!: number;

  @ApiProperty({ format: 'date-time' })
  firstClickedAt!: string;

  @ApiProperty({ format: 'date-time' })
  lastClickedAt!: string;
}

export class OrderClicksDto {
  @ApiProperty({ example: 30, nullable: true })
  windowDays!: number | null;

  @ApiProperty({ type: [OrderClickRowDto] })
  rows!: OrderClickRowDto[];
}
