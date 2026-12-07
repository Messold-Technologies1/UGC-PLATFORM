import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SentryCron } from '@sentry/nestjs';

/** Nightly, well outside Indian business hours (20:00 UTC is ~01:30 IST). */
const PACKAGE_PRICE_REFRESH_CRON = '0 0 20 * * *';

import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CRON_TIMEZONE,
  PREVIEW_RECONCILE_CRON,
  RECONCILE_BACKSTOP_CRON,
} from '../util/reconcile-schedule';
import { PreviewVideoQueueService } from '../preview-video/preview-video-queue.service';
import { previewReconcileWhere } from '../preview-video/preview-reconcile.where';
import { MediaNormalizeQueueService } from '../media-normalize/media-normalize-queue.service';
import {
  introNormalizeOwedWhere,
  portfolioNormalizeOwedWhere,
} from '../media-normalize/media-normalize.reconcile';
import { FxService } from '../fx/fx.service';
import { refreshForeignPackagePrices } from '../fx/refresh-package-prices';
import { WatermarkQueueService } from './watermark-queue.service';

function isPrismaPoolTimeout(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: string }).code === 'P2024'
  );
}

/** How old a stuck `processing` row must be before the safety net reclaims it. */
const STALE_PROCESSING_MS = 600_000; // 10 min
/** Rows fetched per page while draining the preview backlog. */
const PREVIEW_RECONCILE_BATCH = 25;
/** Safety bound so one reconcile run can't spin unbounded on a huge/failing set. */
const PREVIEW_RECONCILE_MAX_PER_RUN = 2000;

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);
  private reconcileRunning = false;
  private previewReconcileRunning = false;
  private normalizeReconcileRunning = false;
  private priceRefreshRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly watermarkQueue: WatermarkQueueService,
    private readonly previewQueue: PreviewVideoQueueService,
    private readonly mediaNormalizeQueue: MediaNormalizeQueueService,
    private readonly fx: FxService,
  ) {}

  /**
   * DB-truth safety net for the watermark pipeline.
   *
   * The primary path is enqueue -> BullMQ worker, with a per-delivery delayed
   * "recheck" job recovering the common worker-crash case within ~2 minutes.
   * Those both live in Redis, so they cannot cover the cases where Redis itself
   * fails (enqueue dropped while Redis is down, key eviction, data loss). The
   * database is the source of truth — a row still `pending`/`failed`, or stuck
   * in `processing`, means a preview is genuinely owed — so a low-frequency scan
   * against the DB is the real backstop.
   *
   * Runs on RECONCILE_BACKSTOP_CRON (hourly catch-all; see that constant) rather
   * than continuously. It is now only the rare backstop for a preview that Redis
   * dropped AND no brand is looking at: the common case recovers on read via
   * WatermarkQueueService.redriveOnReadIfOwed the moment a brand opens the order,
   * so a preview nobody is waiting on being up to ~1h late is fine. Shares the
   * expression with the ig-mirror and reel-sync backstops so all three fire on
   * the same tick — one database wake serves every sweep and Neon can autosuspend
   * between them.
   *
   * This selects by state alone, NOT by attempt budget. Filtering out rows at
   * the cap is what let a delivery strand: a run killed mid-encode (OOM,
   * SIGTERM, a deploy) never reaches processDeliveryDirect's catch, so nothing
   * parks the row, and it sits non-terminal at the cap where every recovery
   * path ignores it — while assertDeliveryNotProcessing goes on refusing the
   * creator's uploads for that revision. processDeliveryDirect caps at claim
   * time instead, parking an exhausted delivery `dead` rather than running it,
   * so a poison delivery still is not re-driven forever: it goes terminal on
   * the next sweep and `dead` is excluded by the status filter below.
   */
  @Cron(RECONCILE_BACKSTOP_CRON, { timeZone: CRON_TIMEZONE })
  @SentryCron('watermark-reconcile', {
    // Nest accepts 6-field (second-precision) expressions;
    // Sentry monitors take standard 5-field crontab, so the
    // equivalent is spelled out rather than inferred.
    schedule: { type: 'crontab', value: '0 * * * *' },
    timezone: CRON_TIMEZONE,
  })
  async processStuckWatermarks(): Promise<void> {
    if (this.reconcileRunning) return;
    this.reconcileRunning = true;

    try {
      const staleBefore = new Date(Date.now() - 60_000); // 1 minute old
      const staleProcessingBefore = new Date(Date.now() - STALE_PROCESSING_MS);
      const stuck = await this.prisma.orderDelivery.findMany({
        where: {
          createdAt: { lte: staleBefore },
          order: { acceptedAt: null },
          OR: [
            { previewStatus: { in: ['pending', 'failed'] } },
            {
              previewStatus: 'processing',
              previewUpdatedAt: { lte: staleProcessingBefore },
            },
          ],
        },
        select: { id: true },
        take: 25,
      });

      if (stuck.length === 0) return;

      this.logger.log(`watermark_poller processing=${stuck.length}`);
      for (const d of stuck) {
        try {
          await this.watermarkQueue.processDeliveryDirect(d.id, 'poller');
        } catch {
          // logged inside processDeliveryDirect; next run retries
        }
      }
    } catch (err) {
      if (isPrismaPoolTimeout(err)) {
        this.logger.warn(
          'watermark_poller skipped: database connection pool busy (will retry)',
        );
        return;
      }
      throw err;
    } finally {
      this.reconcileRunning = false;
    }
  }

  /**
   * DB-truth backstop for the card-preview pipeline, and the slow-drip backfill
   * of pre-existing creators.
   *
   * The primary path is enqueue -> BullMQ worker (with an inline watchdog), fired
   * whenever a source video changes. This scan catches two cases that path
   * can't: a preview Redis dropped, and creators predating this feature (their
   * `previewVideoStatus` is NULL). The run-once backfill script does the initial
   * bulk; this just sweeps up stragglers.
   *
   * Runs twice a month (PREVIEW_RECONCILE_CRON) — preview generation is not
   * time-sensitive. Because it runs rarely, each run drains the owed rows
   * batch-by-batch (cursor-paged by id) up to a safety cap, rather than a fixed
   * page, so a sweep actually clears the backlog. `dead` rows and those past the
   * attempt budget are skipped by the shared predicate so a poison source isn't
   * re-driven forever.
   */
  @Cron(PREVIEW_RECONCILE_CRON, { timeZone: CRON_TIMEZONE })
  @SentryCron('preview-reconcile', {
    // Nest accepts 6-field (second-precision) expressions;
    // Sentry monitors take standard 5-field crontab, so the
    // equivalent is spelled out rather than inferred.
    schedule: { type: 'crontab', value: '0 3 1,15 * *' },
    // These two sweeps are backfills, not quick checks: up to
    // PREVIEW_RECONCILE_MAX_PER_RUN rows each, processed one at a time, and a
    // single video that hits the ffmpeg timeout costs five minutes on its own.
    // Without this, Sentry applies its 30-minute default and reports a healthy
    // long run as a timeout.
    maxRuntime: 360,
    timezone: CRON_TIMEZONE,
  })
  async processStuckPreviews(): Promise<void> {
    if (this.previewReconcileRunning) return;
    this.previewReconcileRunning = true;

    try {
      const staleProcessingBefore = new Date(Date.now() - STALE_PROCESSING_MS);
      const where = previewReconcileWhere(staleProcessingBefore);
      let cursor: string | undefined;
      let processed = 0;

      for (;;) {
        if (processed >= PREVIEW_RECONCILE_MAX_PER_RUN) {
          this.logger.warn(
            `preview_poller hit per-run cap ${PREVIEW_RECONCILE_MAX_PER_RUN}; remainder next run`,
          );
          break;
        }

        // Cursor-page by id: we only ever move forward, so a row that ends up
        // `failed` this run is not re-selected within the same run (avoids a
        // spin on a failing source); it is retried on the next sweep.
        const batch = await this.prisma.creatorProfile.findMany({
          where,
          select: { id: true },
          orderBy: { id: 'asc' },
          take: PREVIEW_RECONCILE_BATCH,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        if (batch.length === 0) break;

        this.logger.log(
          `preview_poller batch=${batch.length} processedSoFar=${processed}`,
        );
        for (const c of batch) {
          try {
            await this.previewQueue.processCreatorDirect(c.id, 'poller');
          } catch {
            // logged inside processCreatorDirect; next sweep retries
          }
        }
        cursor = batch[batch.length - 1].id;
        processed += batch.length;
      }

      if (processed > 0) {
        this.logger.log(`preview_poller done total=${processed}`);
      }
    } catch (err) {
      if (isPrismaPoolTimeout(err)) {
        this.logger.warn(
          'preview_poller skipped: database connection pool busy (will retry)',
        );
        return;
      }
      throw err;
    } finally {
      this.previewReconcileRunning = false;
    }
  }

  /**
   * DB-truth backstop + backfill for video normalization (portfolio + intro).
   *
   * New/replaced/mirrored videos enqueue their own normalize job; this sweep
   * catches anything Redis dropped and drains creators/videos predating the
   * feature (status NULL). The run-once backfill script does the initial bulk;
   * this is the safety net. Twice a month (PREVIEW_RECONCILE_CRON) — not
   * time-sensitive — cursor-paged, up to a per-run cap. `dead` rows and those
   * past the attempt budget are skipped by the shared predicates.
   */
  @Cron(PREVIEW_RECONCILE_CRON, { timeZone: CRON_TIMEZONE })
  @SentryCron('media-normalize-reconcile', {
    // Nest accepts 6-field (second-precision) expressions;
    // Sentry monitors take standard 5-field crontab, so the
    // equivalent is spelled out rather than inferred.
    schedule: { type: 'crontab', value: '0 3 1,15 * *' },
    // These two sweeps are backfills, not quick checks: up to
    // PREVIEW_RECONCILE_MAX_PER_RUN rows each, processed one at a time, and a
    // single video that hits the ffmpeg timeout costs five minutes on its own.
    // Without this, Sentry applies its 30-minute default and reports a healthy
    // long run as a timeout.
    maxRuntime: 360,
    timezone: CRON_TIMEZONE,
  })
  async processStuckMediaNormalize(): Promise<void> {
    if (this.normalizeReconcileRunning) return;
    this.normalizeReconcileRunning = true;

    try {
      const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);

      // Portfolio videos.
      const portfolioWhere = portfolioNormalizeOwedWhere(staleBefore);
      let cursor: string | undefined;
      let processed = 0;
      for (;;) {
        if (processed >= PREVIEW_RECONCILE_MAX_PER_RUN) {
          this.logger.warn(
            `normalize_poller (portfolio) hit per-run cap ${PREVIEW_RECONCILE_MAX_PER_RUN}`,
          );
          break;
        }
        const batch = await this.prisma.creatorPortfolioVideo.findMany({
          where: portfolioWhere,
          select: { id: true },
          orderBy: { id: 'asc' },
          take: PREVIEW_RECONCILE_BATCH,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        if (batch.length === 0) break;
        for (const v of batch) {
          try {
            await this.mediaNormalizeQueue.processDirect(
              'portfolio',
              v.id,
              'poller',
            );
          } catch {
            // logged inside processDirect
          }
        }
        cursor = batch[batch.length - 1].id;
        processed += batch.length;
      }

      // Intro videos.
      const introWhere = introNormalizeOwedWhere(staleBefore);
      let introCursor: string | undefined;
      let introProcessed = 0;
      for (;;) {
        if (introProcessed >= PREVIEW_RECONCILE_MAX_PER_RUN) {
          this.logger.warn(
            `normalize_poller (intro) hit per-run cap ${PREVIEW_RECONCILE_MAX_PER_RUN}`,
          );
          break;
        }
        const batch = await this.prisma.creatorProfile.findMany({
          where: introWhere,
          select: { id: true },
          orderBy: { id: 'asc' },
          take: PREVIEW_RECONCILE_BATCH,
          ...(introCursor ? { cursor: { id: introCursor }, skip: 1 } : {}),
        });
        if (batch.length === 0) break;
        for (const c of batch) {
          try {
            await this.mediaNormalizeQueue.processDirect(
              'intro',
              c.id,
              'poller',
            );
          } catch {
            // logged inside processDirect
          }
        }
        introCursor = batch[batch.length - 1].id;
        introProcessed += batch.length;
      }

      if (processed > 0 || introProcessed > 0) {
        this.logger.log(
          `normalize_poller done portfolio=${processed} intro=${introProcessed}`,
        );
      }
    } catch (err) {
      if (isPrismaPoolTimeout(err)) {
        this.logger.warn(
          'normalize_poller skipped: database connection pool busy (will retry)',
        );
        return;
      }
      throw err;
    } finally {
      this.normalizeReconcileRunning = false;
    }
  }

  /**
   * Re-convert the rupee price of every package priced in another currency.
   *
   * A creator outside India names their price in their own currency, and
   * `priceAmount` holds the rupee conversion of it. That rupee figure is the
   * real price -- what brands browse and what Razorpay charges -- so nothing
   * converts at checkout and a brand always pays the number they were shown.
   *
   * The cost of that is a price which would otherwise freeze at whatever the
   * rate was the day the creator saved, so this run is what keeps it honest.
   * Nightly is the right cadence: it bounds how far a price can lag the
   * market at roughly a day, which for the major pairs is a fraction of a
   * percent, while leaving the price fixed for the whole of any one visit.
   *
   * Rates are fetched once per currency, not once per package, and a failure
   * for one currency leaves those rows at their previous value rather than
   * abandoning the whole sweep. `priceInrUpdatedAt` is what makes a run that
   * has been quietly failing visible after the fact.
   */
  @Cron(PACKAGE_PRICE_REFRESH_CRON, { timeZone: CRON_TIMEZONE })
  @SentryCron('package-price-refresh', {
    // Nest accepts 6-field (second-precision) expressions;
    // Sentry monitors take standard 5-field crontab, so the
    // equivalent is spelled out rather than inferred.
    schedule: { type: 'crontab', value: '0 20 * * *' },
    timezone: CRON_TIMEZONE,
  })
  async refreshForeignPackagePrices(): Promise<void> {
    if (this.priceRefreshRunning) return;
    this.priceRefreshRunning = true;

    try {
      const { considered, updated, failedCurrencies } =
        await refreshForeignPackagePrices(this.prisma, this.fx);

      if (failedCurrencies.length > 0) {
        this.logger.warn(
          `price refresh: could not get rates for ${failedCurrencies.join(', ')}; ` +
            'those packages keep their previous rupee figure.',
        );
      }
      this.logger.log(
        `price refresh: updated ${updated}/${considered} foreign-currency packages`,
      );
    } catch (err) {
      this.logger.error(
        `price refresh failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.priceRefreshRunning = false;
    }
  }
}
