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

/**
 * Why a notification the order's own history called for is not in the log.
 *
 * - `never_queued` — it was due and nothing was ever written. The finding.
 * - `not_due_yet` — a delayed row whose moment is too recent. Normal, and
 *   worth showing so an admin can say when it will go out.
 * - `event_inactive` — switched off in admin, deprecated, or gone from the
 *   catalog. Nothing was ever going to send; not a fault, but not silent
 *   either.
 * - `no_schedule` — the event is on, but has no active timing row to send
 *   from, so it can never fire. Almost always a misconfiguration.
 * - `stage_set_without_notifying` — support moved the order to this stage
 *   with notifications off. The silence was asked for.
 */
export type OrderNotificationGapReason =
  | 'never_queued'
  | 'not_due_yet'
  | 'event_inactive'
  | 'no_schedule'
  | 'stage_set_without_notifying';

export class OrderNotificationGapDto {
  @ApiProperty({ example: 'order-product-shipped-for-creator' })
  eventKey!: string;

  @ApiProperty({ nullable: true })
  eventLabel!: string | null;

  @ApiProperty({ enum: NotificationRecipientRole, nullable: true })
  recipientRole!: NotificationRecipientRole | null;

  @ApiProperty({
    enum: NotificationChannel,
    nullable: true,
    description:
      'Null when the whole event could never fire, so no one channel is at fault.',
  })
  channel!: NotificationChannel | null;

  @ApiProperty({
    nullable: true,
    description: 'Which schedule row was expected to send. Null with channel.',
  })
  offsetMinutes!: number | null;

  @ApiProperty({
    description: "The order's own timestamp that says this moment happened.",
  })
  momentAt!: Date;

  @ApiProperty({
    nullable: true,
    description: "momentAt plus the row's offset — when it should have gone.",
  })
  dueAt!: Date | null;

  @ApiProperty({
    enum: [
      'never_queued',
      'not_due_yet',
      'event_inactive',
      'no_schedule',
      'stage_set_without_notifying',
    ],
  })
  reason!: OrderNotificationGapReason;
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

  @ApiProperty({
    type: [OrderNotificationGapDto],
    description:
      'Notifications this stage called for that are not in the log at all.',
  })
  gaps!: OrderNotificationGapDto[];

  @ApiProperty({
    description: 'Of those gaps, how many were due and never written.',
  })
  neverQueued!: number;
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
      'Across every stage: notifications that were due and never written. ' +
      'The number that means something is wrong with this order.',
  })
  neverQueued!: number;

  @ApiProperty({
    nullable: true,
    description:
      'The oldest row in the whole delivery log — where its history begins. ' +
      'Null when the engine has never logged anything. Nothing before this ' +
      'instant is reported as missing: the notifiers the engine replaced ' +
      'wrote nothing here, so an older moment with no row was still sent.',
  })
  logStartedAt!: Date | null;

  @ApiProperty({
    description:
      "True when part of this order's life happened before the delivery log " +
      'began, so its earliest notifications are not in here and were not ' +
      'checked for. Lets the page say so rather than imply nobody was told.',
  })
  predatesLog!: boolean;

  @ApiProperty({
    description:
      'True when the log was truncated at the row cap — only reachable by ' +
      'an order with an extraordinary number of sends. Gap detection is ' +
      'unaffected: it reads presence from a separate count over every row.',
  })
  truncated!: boolean;
}
