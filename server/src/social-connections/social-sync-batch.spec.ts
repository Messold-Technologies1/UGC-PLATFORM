import type { ConfigService } from '@nestjs/config';

import { SocialConnectionsService } from './social-connections.service';
import { SocialMetricsQueueService } from './social-metrics-queue.service';
import { SocialMetricsCron } from './social-metrics.cron';
import type { InstagramClient } from './instagram.client';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationEventsService } from '../notifications/dispatch/notification-events.service';
import type { InstagramMediaService } from './instagram-media.service';
import type { InstagramMediaQueueService } from './instagram-media-queue.service';

/**
 * Regression tests for the nightly sync stampede.
 *
 * On 13 Dec 2026 several hundred Instagram syncs failed inside the same 100ms
 * window, each having been open ~620ms — they started together and died
 * together. The cause was not Meta and not the accounts: the cron enqueued the
 * entire due set, every enqueue armed a 15s watchdog, and after 15s nearly all
 * of those jobs were still in `wait` because the worker's limiter only starts
 * ~2 syncs a second. Every watchdog then "rescued" its job by running the sync
 * inline, bypassing the limiter and the concurrency cap, and fired the whole
 * batch at Graph at once. The failures marked the rows ERROR, ERROR rows are
 * due again the next night with no staleness check, and so the herd grew.
 */

function configOf(values: Record<string, unknown> = {}) {
  return {
    get: (key: string, fallback?: unknown) =>
      key in values ? values[key] : fallback,
  } as unknown as ConfigService;
}

/** The first argument of the first call, typed so the assertions stay safe. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  const calls = mock.mock.calls as unknown as Record<string, unknown>[][];
  return calls[0][0];
}

/** Every call's second argument, typed the same way. */
function secondArgs(mock: jest.Mock): unknown[] {
  const calls = mock.mock.calls as unknown as unknown[][];
  return calls.map((call) => call[1]);
}

/**
 * Two-lane variant: the retry lane and the refresh lane are separate queries,
 * so tests that care about the split need to answer them independently.
 */
function serviceWithLanes(
  retrying: { id: string }[],
  refreshing: { id: string }[],
  config: ConfigService = configOf(),
) {
  const findMany = jest
    .fn()
    .mockResolvedValueOnce(retrying)
    .mockResolvedValueOnce(refreshing);
  const service = new SocialConnectionsService(
    { socialConnection: { findMany } } as unknown as PrismaService,
    config,
    { isConfigured: () => true } as unknown as InstagramClient,
    {} as unknown as NotificationEventsService,
  );
  return { service, findMany };
}

describe('listConnectionIdsDueForSync — bounded and rotating', () => {
  it('caps the whole batch so one bad night cannot compound into a bigger one', async () => {
    const { service, findMany } = serviceWithLanes([], []);

    await service.listConnectionIdsDueForSync();

    const calls = findMany.mock.calls as unknown as Record<string, unknown>[][];
    const retryTake = calls[0][0].take as number;
    const refreshTake = calls[1][0].take as number;
    // The refresh lane only claims what the retry lane left, so the two
    // together can never exceed the cap however full the retry lane is.
    expect(retryTake).toBeLessThanOrEqual(1500);
    expect(refreshTake).toBe(1500);
  });

  it('takes the longest-untouched connections first in both lanes', async () => {
    const { service, findMany } = serviceWithLanes([], []);

    await service.listConnectionIdsDueForSync();

    // `updatedAt`, deliberately, not `lastSyncedAt`: a failed sync leaves
    // lastSyncedAt pointing at the last SUCCESS, so a connection failing
    // nightly for a week still looks owed a sync from a week ago.
    const calls = findMany.mock.calls as unknown as Record<string, unknown>[][];
    expect(calls[0][0]).toMatchObject({ orderBy: { updatedAt: 'asc' } });
    expect(calls[1][0]).toMatchObject({ orderBy: { updatedAt: 'asc' } });
  });

  it('honours SOCIAL_METRICS_MAX_BATCH', async () => {
    const { service, findMany } = serviceWithLanes(
      [],
      [],
      configOf({ SOCIAL_METRICS_MAX_BATCH: 50 }),
    );

    await service.listConnectionIdsDueForSync();

    // 30% of 50.
    expect(firstArg(findMany)).toMatchObject({ take: 15 });
  });

  it('falls back to the default when the override is not a number', async () => {
    const { service, findMany } = serviceWithLanes(
      [],
      [],
      configOf({ SOCIAL_METRICS_MAX_BATCH: 'all of them' }),
    );

    await service.listConnectionIdsDueForSync();

    expect(firstArg(findMany)).toMatchObject({ take: 450 });
  });

  it('still returns the ids it found', async () => {
    const { service } = serviceWithLanes([], [{ id: 'a' }, { id: 'b' }]);

    await expect(service.listConnectionIdsDueForSync()).resolves.toEqual([
      'a',
      'b',
    ]);
  });
});

describe('the ERROR retry lane', () => {
  it('reserves part of the batch for connections in ERROR', async () => {
    const { service, findMany } = serviceWithLanes([], []);

    await service.listConnectionIdsDueForSync();

    // 30% of 1500.
    expect(firstArg(findMany)).toMatchObject({
      where: { status: 'ERROR' },
      take: 450,
      orderBy: { updatedAt: 'asc' },
    });
  });

  it('gives the rest of the batch to stale healthy connections', async () => {
    const { service, findMany } = serviceWithLanes(
      [{ id: 'e1' }, { id: 'e2' }],
      [],
    );

    await service.listConnectionIdsDueForSync();

    const refreshLane = (
      findMany.mock.calls as unknown as Record<string, unknown>[][]
    )[1][0];
    expect(refreshLane).toMatchObject({
      where: { status: 'ACTIVE' },
      take: 1498,
    });
  });

  it('returns the retry lane first, then the refresh lane', async () => {
    const { service } = serviceWithLanes(
      [{ id: 'broken-1' }, { id: 'broken-2' }],
      [{ id: 'stale-1' }],
    );

    await expect(service.listConnectionIdsDueForSync()).resolves.toEqual([
      'broken-1',
      'broken-2',
      'stale-1',
    ]);
  });

  it('never lets the retry lane swallow the whole batch', async () => {
    // A large stuck population monopolising the batch is the reason the cap
    // exists; reserving a lane must not undo that.
    const { service, findMany } = serviceWithLanes(
      [],
      [],
      configOf({
        SOCIAL_METRICS_RETRY_SHARE: 5,
        SOCIAL_METRICS_MAX_BATCH: 100,
      }),
    );

    await service.listConnectionIdsDueForSync();

    expect(firstArg(findMany)).toMatchObject({ take: 100 });
  });

  it('falls back to the default share when the override is nonsense', async () => {
    const { service, findMany } = serviceWithLanes(
      [],
      [],
      configOf({
        SOCIAL_METRICS_RETRY_SHARE: 'lots',
      }),
    );

    await service.listConnectionIdsDueForSync();

    expect(firstArg(findMany)).toMatchObject({ take: 450 });
  });

  it('skips the retry query entirely when the share is zero', async () => {
    const { service, findMany } = serviceWithLanes(
      [],
      [],
      configOf({
        SOCIAL_METRICS_RETRY_SHARE: 0,
      }),
    );

    await service.listConnectionIdsDueForSync();

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(firstArg(findMany)).toMatchObject({ where: { status: 'ACTIVE' } });
  });
});

describe('listFailingConnectionIds — the admin re-sync action', () => {
  it('takes every failing connection, not a share of the batch', async () => {
    const { service, findMany } = serviceWithLanes([], []);

    await service.listFailingConnectionIds();

    // Deliberately not the nightly retry lane's 30%: this is someone asking
    // for all of them, now.
    expect(firstArg(findMany)).toMatchObject({
      where: { platform: 'INSTAGRAM', status: 'ERROR' },
      orderBy: { updatedAt: 'asc' },
      take: 1000,
    });
  });

  it('bounds how much work one click can create', async () => {
    const { service, findMany } = serviceWithLanes([], []);

    await service.listFailingConnectionIds(99_999);

    expect(firstArg(findMany)).toMatchObject({ take: 1000 });
  });

  it('honours a smaller explicit limit', async () => {
    const { service, findMany } = serviceWithLanes([], []);

    await service.listFailingConnectionIds(25);

    expect(firstArg(findMany)).toMatchObject({ take: 25 });
  });

  it('returns the ids it found', async () => {
    const { service } = serviceWithLanes([{ id: 'broken-1' }], []);

    await expect(service.listFailingConnectionIds()).resolves.toEqual([
      'broken-1',
    ]);
  });
});

describe('the cron enqueues in bulk mode', () => {
  it('marks every nightly enqueue bulk, so no per-job watchdog is armed', async () => {
    const enqueue = jest.fn().mockResolvedValue(undefined);
    const cron = new SocialMetricsCron(
      configOf(),
      {
        listConnectionIdsDueForSync: jest
          .fn()
          .mockResolvedValue(['c1', 'c2', 'c3']),
      } as unknown as SocialConnectionsService,
      { enqueue } as unknown as SocialMetricsQueueService,
      {} as unknown as InstagramMediaService,
      {} as unknown as InstagramMediaQueueService,
    );

    await cron.syncDue();

    expect(enqueue).toHaveBeenCalledTimes(3);
    expect(secondArgs(enqueue)).toEqual([
      { bulk: true },
      { bulk: true },
      { bulk: true },
    ]);
  });
});

/** Enough of a BullMQ worker for the watchdog's diagnostics logging. */
function workerStub() {
  return { isRunning: () => true, isPaused: () => false };
}

/** A queue stub good enough for enqueue()'s happy path. */
function queueStub(pending: { wait: number; delayed: number }) {
  return {
    getJob: jest.fn().mockResolvedValue(null),
    add: jest.fn().mockResolvedValue(undefined),
    getJobCounts: jest
      .fn()
      .mockResolvedValue({ ...pending, active: 0, failed: 0 }),
    getWorkers: jest.fn().mockResolvedValue([]),
  };
}

function queueService(pending = { wait: 0, delayed: 0 }) {
  const svc = new SocialMetricsQueueService(
    configOf(),
    {} as unknown as SocialConnectionsService,
  );
  const queue = queueStub(pending);
  (svc as unknown as { queue: unknown }).queue = queue;
  (svc as unknown as { rateMax: number }).rateMax = 2;
  const sync = jest
    .spyOn(svc, 'processConnectionDirect')
    .mockResolvedValue(undefined);
  return { svc, queue, sync };
}

describe('enqueue watchdog arming', () => {
  afterEach(() => jest.restoreAllMocks());

  it('arms a watchdog for a one-off enqueue (a creator pressing Refresh)', async () => {
    const { svc } = queueService();
    const timer = jest.spyOn(global, 'setTimeout');

    await svc.enqueue('c1');

    expect(timer).toHaveBeenCalled();
  });

  it('arms none for a bulk enqueue — this is the stampede fix', async () => {
    const { svc } = queueService();
    const timer = jest.spyOn(global, 'setTimeout');

    await svc.enqueue('c1', { bulk: true });

    // Several hundred of these fired at once is what put ~2000 concurrent
    // requests on one box and failed the whole batch at ~620ms.
    expect(timer).not.toHaveBeenCalled();
  });
});

describe('the watchdog stands down behind a backlog', () => {
  afterEach(() => jest.restoreAllMocks());

  async function runWatchdog(svc: SocialMetricsQueueService) {
    await (
      svc as unknown as {
        watchdog(id: string, jobId: string): Promise<void>;
      }
    ).watchdog('c1', 'sync-c1');
  }

  it('does not rescue a job queued behind more work than the limiter can start', async () => {
    // 800 pending, limiter 2/sec, 15s watchdog -> ~30 drainable. Not stuck.
    const { svc, sync } = queueService({ wait: 800, delayed: 0 });
    (svc as unknown as { worker: unknown }).worker = workerStub();

    await runWatchdog(svc);

    expect(sync).not.toHaveBeenCalled();
  });

  it('counts delayed jobs as pending too', async () => {
    const { svc, sync } = queueService({ wait: 10, delayed: 400 });
    (svc as unknown as { worker: unknown }).worker = workerStub();

    await runWatchdog(svc);

    expect(sync).not.toHaveBeenCalled();
  });

  it('still rescues a genuinely unconsumed job when the queue is quiet', async () => {
    // The watchdog exists for a real failure mode (a stale consumer leaving a
    // job unclaimed); the fix must not disable it.
    const { svc, sync } = queueService({ wait: 1, delayed: 0 });
    (svc as unknown as { worker: unknown }).worker = workerStub();

    await runWatchdog(svc);

    expect(sync).toHaveBeenCalledWith('c1', 'watchdog');
  });
});
