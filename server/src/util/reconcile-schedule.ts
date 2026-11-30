/**
 * Shared schedule for the DB-truth backstop reconcile crons (watermark pipeline,
 * Instagram reel-mirror, Instagram reel-cache sync).
 *
 * These are the rare CATCH-ALL for the truly-abandoned case: a job that Redis
 * dropped or a process that crashed mid-work, which no one is actively looking
 * at. The common cases are handled without this timer:
 *   - the primary BullMQ path (worker + delayed recheck) recovers most failures
 *     within ~2 min;
 *   - user-facing paths recover on read — e.g. WatermarkQueueService
 *     .redriveOnReadIfOwed re-drives an owed preview the moment a brand opens the
 *     order, and a creator's "Refresh" re-drives a stuck reel sync — at zero
 *     extra database wake, because the read already woke the compute.
 *
 * So this only needs to sweep for work that nothing else will ever trigger.
 * Hourly (on the hour) is plenty, and all three crons share this ONE expression
 * so they fire on the same tick: the database wakes once, runs every sweep, then
 * gets a long clean idle window and can autosuspend (Neon serverless compute
 * bills for awake-time, not data). Staggered or more-frequent schedules poke the
 * compute around the clock and defeat autosuspend — the reason this was
 * consolidated. Keep them identical and do not speed one up to "recover quicker";
 * recovery speed for anything a user cares about comes from the on-read paths,
 * not from this backstop.
 *
 * Six-field expression (second minute hour dom month dow): second 0, minute 0 —
 * i.e. once an hour, on the hour.
 */
export const RECONCILE_BACKSTOP_CRON = '0 0 * * * *';

/**
 * Schedule for the card-preview reconcile (see JobsService.processStuckPreviews).
 *
 * Unlike the hourly backstop above, preview generation is NOT time-sensitive: a
 * source change enqueues its own job immediately, so the reconcile is only a
 * catch-all for the rare dropped job plus the slow-drip backfill of pre-existing
 * creators. The run-once backfill script does the initial bulk; this just sweeps
 * up stragglers. Twice a month is plenty, and each run drains the owed rows
 * batch-by-batch (cursor-paged) rather than a fixed 25, so a sweep clears the
 * backlog instead of nibbling at it.
 *
 * Six-field expression (second minute hour dom month dow): 03:00 UTC on the 1st
 * and 15th of every month.
 */
export const PREVIEW_RECONCILE_CRON = '0 0 3 1,15 * *';

/**
 * The timezone every scheduled job is interpreted in, and the one its Sentry
 * monitor expects check-ins in.
 *
 * Pinned rather than inherited. Without it, Nest reads the cron expressions in
 * the host's local timezone, so the same deploy fires at different instants on
 * a UTC box and an IST one, and the "03:00 UTC" in the comments above would
 * quietly stop being true. Pinning it also keeps the Sentry monitors honest:
 * a monitor whose timezone disagrees with the process reports healthy runs as
 * missed.
 */
export const CRON_TIMEZONE = 'UTC';
