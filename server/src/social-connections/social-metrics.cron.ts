import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { RECONCILE_BACKSTOP_CRON } from '../util/reconcile-schedule';
import { SocialConnectionsService } from './social-connections.service';
import { SocialMetricsQueueService } from './social-metrics-queue.service';
import { InstagramMediaService } from './instagram-media.service';
import {
  IG_SYNC_PRIORITY,
  InstagramMediaQueueService,
} from './instagram-media-queue.service';

/**
 * Schedules the social-metrics pipeline. Each sync stores a single rolling
 * 30-day summary per connection (de-duplicated reach/views/profile-views) plus
 * current demographics — one row, overwritten each run. The cron only
 * *enqueues*; the queue/worker does the fetching so accounts are staggered and
 * rate limits respected.
 *
 * Cadence is ~every 3 days per connection: the cron runs daily but only enqueues
 * connections whose last sync is older than the interval (or in ERROR). That
 * gives even spacing, natural staggering, and automatic catch-up on missed runs.
 */
@Injectable()
export class SocialMetricsCron {
  private readonly logger = new Logger(SocialMetricsCron.name);
  private syncRunning = false;
  private reelSyncRunning = false;
  private reelReconcileRunning = false;
  private tokenRefreshRunning = false;

  constructor(
    private readonly config: ConfigService,
    private readonly service: SocialConnectionsService,
    private readonly queue: SocialMetricsQueueService,
    private readonly media: InstagramMediaService,
    private readonly mediaQueue: InstagramMediaQueueService,
  ) {}

  private enabled(): boolean {
    return this.config.get<string>('SOCIAL_METRICS_SYNC_ENABLED') !== 'false';
  }

  /**
   * Daily at 18:30 UTC (≈00:00 IST). Enqueues connections due for a refresh
   * (never synced, >3 days old, or in ERROR).
   */
  @Cron('30 18 * * *')
  async syncDue(): Promise<void> {
    if (!this.enabled()) {
      this.logger.warn(
        'social sync skipped: SOCIAL_METRICS_SYNC_ENABLED=false. Follower ' +
          'counts, reach and demographics will go stale, and a dead token ' +
          'will not be noticed until a creator or an admin opens the page.',
      );
      return;
    }
    if (this.syncRunning) {
      this.logger.warn(
        'social sync skipped: the previous run is still in flight.',
      );
      return;
    }
    this.syncRunning = true;
    try {
      const ids = await this.service.listConnectionIdsDueForSync();
      // Log the empty case too. This pass is how an invalidated token is
      // discovered at all (the sync is what calls Graph and gets the 190),
      // so a silent no-op run is worth being able to see.
      this.logger.log(
        `social sync: ${ids.length} connection(s) due (never synced, older ` +
          'than the interval, or retrying after an error)',
      );
      for (const id of ids) {
        // bulk: no per-job watchdog. With the whole batch queued at once,
        // sitting in `wait` is the normal state, not a stuck job — see
        // SocialMetricsQueueService.enqueue.
        await this.queue.enqueue(id, { bulk: true });
      }
      if (ids.length > 0) {
        this.logger.log(
          `social sync: enqueued ${ids.length} connection(s); the queue ` +
            'drains them under its rate limiter',
        );
      }
    } catch (err) {
      this.logger.error(
        `social sync failed: ${(err as Error)?.message}`,
        (err as Error)?.stack,
      );
    } finally {
      this.syncRunning = false;
    }
  }

  /**
   * Nightly reel-cache refresh, at 20:00 UTC so it does not collide with the
   * 18:30 metrics pass.
   *
   * Only touches caches that already exist. An InstagramMediaSyncState row is
   * created the first time a creator's gallery is opened, so a creator who has
   * never used the import feature is never synced — refreshing a cache nobody
   * looks at is rate-limit budget spent on nothing.
   *
   * Enqueued at the lowest priority, so it can never delay a creator waiting on
   * a spinner or the prewarm that follows an OAuth connect.
   */
  @Cron('0 20 * * *')
  async refreshStaleReelCaches(): Promise<void> {
    if (!this.enabled()) return;
    if (this.config.get<string>('IG_MEDIA_SYNC_ENABLED') === 'false') return;
    if (this.reelSyncRunning) return;
    this.reelSyncRunning = true;
    try {
      // Six days, not seven: refresh just before the TTL expires so a creator
      // opening the gallery finds it warm rather than mid-sync.
      const ids = await this.media.listConnectionIdsWithStaleCache(6);
      if (ids.length === 0) return;
      this.logger.log(
        `ig-media cron: enqueuing ${ids.length} stale reel cache(s)`,
      );
      for (const id of ids) {
        // `auto`: a connection that has never synced gets its first batch (and
        // its paging frontier); everything else gets a top-of-account refresh
        // that leaves however far the creator has paged untouched.
        await this.mediaQueue.enqueue(id, {
          priority: IG_SYNC_PRIORITY.cron,
          mode: 'auto',
        });
      }
    } catch (err) {
      this.logger.error(`ig-media cron failed: ${(err as Error)?.message}`);
    } finally {
      this.reelSyncRunning = false;
    }
  }

  /**
   * DB-truth backstop for syncs that never finished.
   *
   * The queue's watchdog and BullMQ's stalled checker both live in Redis, so
   * neither covers a process dying mid-walk or Redis losing the job. The
   * database does: a state still SYNCING long after anything could plausibly be
   * running means nothing is. Modelled on JobsService.processStuckWatermarks.
   *
   * Runs on the shared RECONCILE_BACKSTOP_CRON (hourly catch-all; see that
   * constant), phase-aligned with the watermark and ig-mirror backstops so all
   * three share a single database wake and the Neon compute can autosuspend
   * between them. This is only the safety net for a dead sync nobody is looking
   * at: a creator staring at a stuck spinner clears it instantly with the
   * Refresh button (the intended primary recovery — auto re-syncing is
   * deliberately avoided so Graph API budget is not silently re-spent), so an
   * abandoned sync being flagged up to ~1h late here is fine.
   */
  @Cron(RECONCILE_BACKSTOP_CRON)
  async reconcileStuckReelSyncs(): Promise<void> {
    if (!this.enabled()) return;
    if (this.config.get<string>('IG_MEDIA_SYNC_ENABLED') === 'false') return;
    if (this.reelReconcileRunning) return;
    this.reelReconcileRunning = true;
    try {
      await this.media.resetStuckSyncs();
    } catch (err) {
      this.logger.error(
        `ig-media reconcile failed: ${(err as Error)?.message}`,
      );
    } finally {
      this.reelReconcileRunning = false;
    }
  }

  /**
   * Refresh long-lived Instagram tokens nearing their 60-day expiry.
   *
   * Logs on every path, including the ones that do nothing. An Instagram
   * token that lapses is unrecoverable — the creator has to reconnect by
   * hand — so "the cron ran and had nothing to do" and "the cron never ran"
   * must not look the same in the logs. They used to: this logged only when
   * it refreshed at least one token, and returned silently when the sync
   * flag was off.
   */
  @Cron('0 3 * * *')
  async refreshTokens(): Promise<void> {
    if (!this.enabled()) {
      this.logger.warn(
        'social token refresh skipped: SOCIAL_METRICS_SYNC_ENABLED=false. ' +
          'Long-lived Instagram tokens expire 60 days after issue and cannot ' +
          'be recovered once they do.',
      );
      return;
    }
    if (this.tokenRefreshRunning) {
      this.logger.warn(
        'social token refresh skipped: the previous run is still in flight.',
      );
      return;
    }
    this.tokenRefreshRunning = true;
    try {
      const result = await this.service.refreshExpiringTokens('cron');
      if (result.skippedReason) {
        // Already warned in detail by the service; repeat the headline here
        // so the cron's own log line tells the whole story.
        this.logger.warn(
          `social token refresh: nothing done — ${result.skippedReason}`,
        );
        return;
      }
      this.logger.log(
        `social token refresh: due=${result.due} refreshed=${result.refreshed} ` +
          `failed=${result.failed}`,
      );
    } catch (err) {
      this.logger.error(
        `social token refresh failed: ${(err as Error)?.message}`,
        (err as Error)?.stack,
      );
    } finally {
      this.tokenRefreshRunning = false;
    }
  }
}
