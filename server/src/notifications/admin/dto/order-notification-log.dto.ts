import { ApiProperty } from '@nestjs/swagger';
import {
  NotificationChannel,
  NotificationLogStatus,
  NotificationRecipientRole,
} from '@prisma/client';
import { OrderNotificationStage } from '../../catalog/order-event-stages';

/** One send — or one deliberate skip — against this order. */
export class OrderNotificationLogRowDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'order-brief-accepted-for-brand' })
  eventKey!: string;

  @ApiProperty({
    example: 'Brief accepted — to brand',
    nullable: true,
    description: 'From the catalog. Null for an event that has since left it.',
  })
  eventLabel!: string | null;

  @ApiProperty({
    enum: NotificationRecipientRole,
    nullable: true,
    description: "The event's declared audience, null for a deprecated key.",
  })
  recipientRole!: NotificationRecipientRole | null;

  @ApiProperty({
    example: 'brand',
    nullable: true,
    description:
      'The profile this send was actually addressed to. Null for staff, ' +
      'who have no profile row to hold preferences.',
  })
  recipientProfileType!: string | null;

  @ApiProperty({
    example: 'ops@acme.com',
    description: 'Email or E.164 digits.',
  })
  toAddress!: string;

  @ApiProperty({ enum: NotificationChannel })
  channel!: NotificationChannel;

  @ApiProperty({ enum: NotificationLogStatus })
  status!: NotificationLogStatus;

  @ApiProperty({
    example: 0,
    description: '0 sent immediately; 1440 is the +24h row of the schedule.',
  })
  offsetMinutes!: number;

  @ApiProperty({ nullable: true })
  renderedSubject!: string | null;

  @ApiProperty({
    nullable: true,
    description: 'SES messageId or WhatsApp wamid — the provider-side handle.',
  })
  providerMessageId!: string | null;

  @ApiProperty({
    nullable: true,
    description:
      'Why it failed, verbatim from the send or from the provider callback ' +
      'that bounced it. Set on every FAILED, BOUNCED and COMPLAINED row.',
  })
  errorMessage!: string | null;

  @ApiProperty({
    nullable: true,
    example: 'opted_out',
    description: 'Why it was deliberately not sent. Set on SKIPPED rows.',
  })
  skippedReason!: string | null;

  @ApiProperty()
  queuedAt!: Date;

  @ApiProperty({ nullable: true })
  sentAt!: Date | null;

  @ApiProperty({ nullable: true })
  deliveredAt!: Date | null;

  @ApiProperty({ nullable: true })
  failedAt!: Date | null;

  @ApiProperty({ example: 0 })
  clickCount!: number;

  @ApiProperty({ nullable: true })
  firstClickedAt!: Date | null;
}

/** How a stage's rows came out, for the headline beside its heading. */
export class OrderNotificationStageCountsDto {
  @ApiProperty()
  total!: number;

  @ApiProperty({
    description: 'Confirmed by the provider (DELIVERED or READ).',
  })
  delivered!: number;

  @ApiProperty({ description: 'Handed to the provider, not yet confirmed.' })
  sent!: number;

  @ApiProperty({ description: 'Still on the queue.' })
  queued!: number;

  @ApiProperty({ description: 'FAILED, BOUNCED or COMPLAINED.' })
  failed!: number;

  @ApiProperty({ description: 'Deliberately not sent — see skippedReason.' })
  skipped!: number;
}

export class OrderNotificationStageGroupDto {
  @ApiProperty({ enum: OrderNotificationStage })
  stage!: OrderNotificationStage;

  @ApiProperty({ example: 'Brief' })
  label!: string;

  @ApiProperty({
    description: "True for the stage the order's status sits in right now.",
  })
  isCurrent!: boolean;

  @ApiProperty({ type: OrderNotificationStageCountsDto })
  counts!: OrderNotificationStageCountsDto;

  @ApiProperty({ type: [OrderNotificationLogRowDto] })
  rows!: OrderNotificationLogRowDto[];
}

export class OrderNotificationLogDto {
  @ApiProperty()
  orderId!: string;

  @ApiProperty({
    enum: OrderNotificationStage,
    description: "Where the order's current status puts it.",
  })
  currentStage!: OrderNotificationStage;

  @ApiProperty({ type: OrderNotificationStageCountsDto })
  totals!: OrderNotificationStageCountsDto;

  @ApiProperty({
    type: [OrderNotificationStageGroupDto],
    description: "In order of the order's life. Empty stages are omitted.",
  })
  stages!: OrderNotificationStageGroupDto[];

  @ApiProperty({
    description:
      'True when the log was truncated at the row cap — only reachable by ' +
      'an order with an extraordinary number of sends.',
  })
  truncated!: boolean;
}
