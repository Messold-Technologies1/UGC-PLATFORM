import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SentryCron } from '@sentry/nestjs';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationEventsService } from '../notifications/dispatch/notification-events.service';
import {
  CRON_TIMEZONE,
  RECONCILE_BACKSTOP_CRON,
} from '../util/reconcile-schedule';
import {
  CREATOR_OWES_DELIVERY_STATUSES,
  deliveryReminderKeyForDaysUntil,
  inGracePeriodWhere,
  kolkataCalendarDaysUntil,
} from './delivery-deadline.util';

/** Orders handled per run. Generous — a reminder is one enqueue, not a send. */
const REMINDER_MAX_PER_RUN = 500;
/**
 * How far ahead to scan for approaching deadlines. Three days comfortably
 * covers the two-day reminder: the exact day is decided by
 * {@link kolkataCalendarDaysUntil}, this only bounds the query.
 */
const SCAN_HORIZON_DAYS = 3;

/**
 * Reminds the creator as a delivery deadline approaches, and tells them when it
 * has slipped into the grace period.
 *
 * Like {@link OrderAutoAcceptService}, this is a plain query over database truth
 * rather than a schedule of its own: the deadline lives on the row
 * (`Order.deliveryDueAt`), set when the clock starts and moved whenever a
 * revision restarts it, so a per-order delayed job would have to survive days
 * in Redis and be cancelled-and-rescheduled on every revision. Here a delivery
 * writes a new status and the order simply stops matching.
 *
 * Re-emitting every hour is safe because each emit carries an `occurrenceKey` of
 * the deadline it is about: the notification log's unique constraint collapses
 * the repeats into one send per creator per deadline, and a deadline restarted
 * by a revision gets a new key and therefore a fresh set of reminders.
 *
 * Shares the hourly backstop expression so it rides the same database wake as
 * the other sweeps; see {@link RECONCILE_BACKSTOP_CRON} before giving it a
 * schedule of its own.
 */
@Injectable()
export class OrderDeliveryReminderService {
  private readonly logger = new Logger(OrderDeliveryReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: NotificationEventsService,
  ) {}

  @Cron(RECONCILE_BACKSTOP_CRON, { timeZone: CRON_TIMEZONE })
  @SentryCron('order-delivery-reminder', {
    // Nest accepts 6-field (second-precision) expressions; Sentry monitors take
    // standard 5-field crontab, so the equivalent is spelled out here.
    schedule: { type: 'crontab', value: '0 * * * *' },
    timezone: CRON_TIMEZONE,
  })
  async run(): Promise<void> {
    await this.remindBeforeDeadline();
    await this.noticeGraceBegan();
  }

  /**
   * Nudge creators whose deadline is 2 / 1 / 0 calendar days away, once per
   * deadline per stage. The window is every still-owed order inside the scan
   * horizon, not just the ones that crossed a day boundary this hour, so a run
   * missed to a deploy or outage does not silently cost a creator a reminder.
   */
  async remindBeforeDeadline(): Promise<void> {
    const now = new Date();
    const horizon = new Date(now.getTime() + SCAN_HORIZON_DAYS * 86_400_000);
    const upcoming = await this.prisma.order.findMany({
      where: {
        status: { in: CREATOR_OWES_DELIVERY_STATUSES },
        // Still before the deadline. Once it is past, the grace notice owns it.
        deliveryDueAt: { gt: now, lte: horizon },
      },
      orderBy: { deliveryDueAt: 'asc' },
      take: REMINDER_MAX_PER_RUN,
      select: { id: true, deliveryDueAt: true },
    });

    for (const order of upcoming) {
      if (!order.deliveryDueAt) continue;
      const key = deliveryReminderKeyForDaysUntil(
        kolkataCalendarDaysUntil(order.deliveryDueAt, now),
      );
      if (!key) continue;
      await this.events.emit(key, {
        entityId: order.id,
        occurrenceKey: order.deliveryDueAt.toISOString(),
      });
    }
  }

  /**
   * Tell creators whose deadline has just passed that the grace period has
   * begun, once per deadline. Keyed on the deadline, so a revision that sets a
   * new one earns a fresh notice.
   */
  async noticeGraceBegan(): Promise<void> {
    const inGrace = await this.prisma.order.findMany({
      where: inGracePeriodWhere(new Date()),
      orderBy: { deliveryDueAt: 'asc' },
      take: REMINDER_MAX_PER_RUN,
      select: { id: true, deliveryDueAt: true },
    });

    for (const order of inGrace) {
      if (!order.deliveryDueAt) continue;
      await this.events.emit('order-delivery-overdue-grace-for-creator', {
        entityId: order.id,
        occurrenceKey: order.deliveryDueAt.toISOString(),
      });
    }
  }
}
