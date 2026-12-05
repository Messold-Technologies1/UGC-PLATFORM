import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import ffmpegStatic from 'ffmpeg-static';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { NotificationEventsService } from '../notifications/dispatch/notification-events.service';
import { OrderRealtimeNotifier } from '../realtime/order-realtime.notifier';
import {
  computeAutoAcceptAt,
  resolveAutoAcceptDays,
} from '../orders/delivery-deadline.util';
import { assertEncodedVideoFrames } from './ffmpeg-output.util';

// Prefer an explicit FFMPEG_PATH (set to the system ffmpeg in production —
// ffmpeg-static ships a glibc binary that can't run on Alpine/musl). Fall back
// to the bundled static binary for local dev, then to a PATH lookup.
const ffmpegPath: string =
  process.env.FFMPEG_PATH || (ffmpegStatic as unknown as string) || 'ffmpeg';

/**
 * Threads x264 may use, and the reason this is not left to x264.
 *
 * x264 sizes its thread pool from the CPU count it detects, and inside a
 * container that is the HOST's core count, not the share the container is
 * actually allowed. On a 72-core host it opened 72 threads (plus 16 for
 * lookahead) and allocated per-thread frame buffers for a 2160x3840 source up
 * front — gigabytes before a single frame encoded. The kernel killed it during
 * allocation, which surfaced as `frame= 0` repeated in the progress output and
 * then `ffmpeg exited with code null` (null = killed by a signal, not an exit
 * code). Every attempt died the same way, so the delivery was parked `dead`
 * and the creator was told to re-upload a file that was never the problem.
 *
 * A small fixed pool is the fix: watermarking is throughput work spread across
 * WATERMARK_CONCURRENCY jobs, not a latency-sensitive single encode, so wide
 * per-job parallelism buys little and costs memory linearly.
 */
function encodeThreads(): number {
  const raw = Number(process.env.WATERMARK_FFMPEG_THREADS);
  if (Number.isFinite(raw) && raw >= 1) return Math.floor(raw);
  return 4;
}

/**
 * Height cap for the brand-facing preview; 0 or negative disables it.
 *
 * The preview is a watermarked throwaway — once the brand accepts, they get
 * the original files and this copy stops being shown at all. Re-encoding a 4K
 * source at full resolution to produce it costs memory quadratically in the
 * frame size (the thing that was killing these encodes) and ~2.7x the wall
 * clock, measured, for a copy nobody keeps.
 */
function previewMaxHeight(): number | null {
  const raw = process.env.WATERMARK_MAX_HEIGHT?.trim();
  if (raw === undefined || raw === '') return 1080;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

/** Shape of a delivery asset as persisted in OrderDelivery.assets JSON. */
export interface StoredDeliveryAsset {
  key: string;
  kind: 'video' | 'image';
  url: string;
  sha256?: string | null;
  previewKey?: string | null;
  previewUrl?: string | null;
}

function contentTypeForKey(key: string): string {
  const ext = key.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'mov':
      return 'video/quicktime';
    case 'webm':
      return 'video/webm';
    case 'mp4':
    default:
      return 'video/mp4';
  }
}

const PREVIEW_ERROR_MAX_CHARS = 1000;

/**
 * Render a failure into the single line stored on the delivery row.
 *
 * ffmpeg's message leads with the diagnosis ("width not divisible by 2", "moov
 * atom not found") and then drags a 4 KB stderr tail behind it, while this
 * column exists to be read at a glance in a query result. Keep the head, where
 * the actual error is, and cap the rest.
 */
/**
 * The last `maxChars` of ffmpeg's stderr, cut back to a line boundary.
 *
 * Which END of the output you keep is the whole question, and the two
 * truncators here answer it differently on purpose. {@link
 * describePreviewError} keeps the HEAD, because an Error's message leads with
 * the diagnosis. The stderr fed INTO that message is the other way round: the
 * head is ffmpeg's banner and input metadata, and the part worth reading — the
 * last `frame= ... fps=` progress line — is at the very end.
 *
 * So a timeout that attached a 4 KB tail would have had exactly that line cut
 * off first by the 1000-char cap, leaving a stored reason made entirely of
 * build flags. Trim here, to something that survives intact.
 */
export function ffmpegStderrTail(stderr: string, maxChars = 400): string {
  const trimmed = stderr.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const tail = trimmed.slice(-maxChars);
  // The cut almost always lands mid-line. Drop that partial first line so the
  // stored reason starts somewhere readable — unless it is the only line
  // there, in which case a truncated line beats no line at all.
  const firstBreak = tail.search(/[\r\n]/);
  if (firstBreak < 0) return tail.trim();
  const whole = tail.slice(firstBreak).trim();
  return whole || tail.trim();
}

export function describePreviewError(error: unknown): string {
  const raw: string | undefined =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : JSON.stringify(error);
  const text = (raw ?? 'Unknown error').trim() || 'Unknown error';
  return text.length > PREVIEW_ERROR_MAX_CHARS
    ? `${text.slice(0, PREVIEW_ERROR_MAX_CHARS)}…`
    : text;
}

export interface FfmpegBudgets {
  /** Kill after this long with no output at all: the process is stuck. */
  idleMs: number;
  /** Absolute ceiling, however chatty the process stays. */
  hardMs: number;
}

/**
 * Resolve the two limits runFfmpeg runs an encode under.
 *
 * Two separate limits, because "slow" and "stuck" are different faults and
 * the old single wall-clock cap could not tell them apart.
 *
 * The cap used to be a flat 180s for any encode. That is not a budget, it
 * is a bet on the file: the SAME work takes ~30s on four idle cores and
 * several minutes on a throttled container or a long 4K upload, so a
 * perfectly healthy encode that happened to land on a busy box was killed
 * mid-run, and six retries later the delivery was parked `dead` — the
 * creator's video never reached the brand and the order never left
 * BRIEF_ACCEPTED. The timeout was also the one error path that threw away
 * ffmpeg's stderr, so `previewError` read "ffmpeg timed out after
 * 180000ms" and nothing else: no way to tell a slow encode from a hung one
 * without reproducing it.
 *
 * IDLE is the real health check. ffmpeg writes a `frame= ... time= ...`
 * stats line to stderr roughly twice a second while it is working
 * (measured max gap between chunks on a 71s 4K source: 0.44s), so silence
 * means stuck, not slow, whatever the machine's speed. A progressing
 * encode is left alone however long it takes.
 *
 * HARD is only a backstop for a process that stays chatty forever — the
 * `-loop 1` endless-input class of bug — so a worker slot can never be
 * held for good. It must stay below WATERMARK_JOB_TIMEOUT_MS, which bounds
 * the whole download → encode → upload job, and that in turn below
 * STALE_PROCESSING_MS in WatermarkQueueService, past which another
 * instance may reclaim the row and encode the same file twice.
 *
 * 10 minutes is ~17x the measured wall clock for a 71s 4K source on
 * four cores (36s), so no legitimate encode reaches it and the idle
 * watchdog above is what actually ends a bad one.
 *
 * The floors are deliberate: these are the last guard against a typo in the
 * environment turning every encode into an instant kill. They are also why
 * runFfmpeg takes its budgets as an argument — a test cannot drive a 30s
 * floor in reasonable time, so it passes its own.
 */
export function resolveFfmpegBudgets(
  env: NodeJS.ProcessEnv = process.env,
): FfmpegBudgets {
  const idleMs = Math.max(
    30_000,
    Number(env.WATERMARK_FFMPEG_IDLE_TIMEOUT_MS) || 120_000,
  );
  return {
    idleMs,
    hardMs: Math.max(
      idleMs,
      Number(env.WATERMARK_FFMPEG_TIMEOUT_MS) || 600_000,
    ),
  };
}

@Injectable()
export class WatermarkService {
  private readonly logger = new Logger(WatermarkService.name);
  private readonly text: string;
  /** Review window a delivery's auto-accept deadline is measured with. */
  private readonly autoAcceptDays: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly realtime: OrderRealtimeNotifier,
    private readonly events: NotificationEventsService,
    config: ConfigService,
  ) {
    this.text = config.get<string>('WATERMARK_TEXT', 'Go Collab');
    // Resolved once, like the watermark text above: ConfigService reads the
    // environment at boot, so a change needs a restart either way.
    this.autoAcceptDays = resolveAutoAcceptDays(
      config.get<string>('ORDER_AUTO_ACCEPT_DAYS'),
    );
  }

  /**
   * Generate watermarked preview copies for every asset of a delivery and
   * record their URLs back onto the delivery. Idempotent: assets that already
   * have a preview are skipped, so retries/reconciles are safe.
   */
  async watermarkDelivery(deliveryId: string): Promise<void> {
    const delivery = await this.prisma.orderDelivery.findUnique({
      where: { id: deliveryId },
      select: {
        id: true,
        orderId: true,
        revisionNumber: true,
        assets: true,
        order: { select: { acceptedAt: true } },
      },
    });

    if (!delivery) {
      this.logger.warn(`watermark: delivery ${deliveryId} not found`);
      return;
    }

    // Once accepted the brand is entitled to the raw files — nothing to do.
    if (delivery.order?.acceptedAt) {
      await this.markStatus(deliveryId, 'ready');
      return;
    }

    const assets = this.parseAssets(delivery.assets);
    if (assets.length === 0) {
      await this.markStatus(deliveryId, 'ready');
      return;
    }

    try {
      let changed = false;
      for (const asset of assets) {
        if (asset.previewUrl && asset.previewKey) continue; // already done
        const { previewKey, previewUrl } =
          await this.buildPreviewForAsset(asset);
        asset.previewKey = previewKey;
        asset.previewUrl = previewUrl;
        changed = true;
      }

      if (changed) {
        await this.prisma.orderDelivery.update({
          where: { id: deliveryId },
          data: {
            assets: assets as unknown as object,
            previewStatus: 'ready',
            previewUpdatedAt: new Date(),
            previewError: null,
          },
        });
      } else {
        await this.markStatus(deliveryId, 'ready');
      }
      this.logger.log(
        `watermark: delivery ${deliveryId} ready (${assets.length} assets)`,
      );

      await this.promoteOrderAfterPreviewReady({
        orderId: delivery.orderId,
        revisionNumber: delivery.revisionNumber,
      });

      // Real-time nudge so the brand UI refetches without a manual reload.
      await this.realtime
        .emitDeliveryWatermarkReady({
          orderId: delivery.orderId,
          revisionNumber: delivery.revisionNumber,
        })
        .catch((err) =>
          this.logger.warn(
            `watermark: realtime notify failed for ${deliveryId}: ${(err as Error)?.message}`,
          ),
        );
    } catch (err) {
      await this.markStatus(deliveryId, 'failed', err).catch(() => undefined);
      this.logger.error(
        `watermark: delivery ${deliveryId} failed: ${(err as Error)?.message}`,
      );
      throw err; // let the queue retry
    }
  }

  private async markStatus(
    deliveryId: string,
    status: 'pending' | 'processing' | 'ready' | 'failed' | 'dead',
    error?: unknown,
  ): Promise<void> {
    await this.prisma.orderDelivery.update({
      where: { id: deliveryId },
      data: {
        previewStatus: status,
        previewUpdatedAt: new Date(),
        // A run that got anywhere clears the previous reason, so the column
        // always describes the LATEST attempt rather than any attempt ever.
        previewError: error === undefined ? null : describePreviewError(error),
      },
    });
  }

  /**
   * Move the order to DELIVERED / REVISION_SUBMITTED once brand-facing previews
   * are ready. Idempotent for queue retries and reconcile runs.
   */
  private async promoteOrderAfterPreviewReady(params: {
    orderId: string;
    revisionNumber: number;
  }): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        status: true,
        deliveredAt: true,
        deliveryDueAt: true,
      },
    });
    if (!order) return;

    const targetStatus =
      params.revisionNumber > 0 ? 'REVISION_SUBMITTED' : 'DELIVERED';

    if (String(order.status) === targetStatus) return;

    const allowedPriorStatuses =
      params.revisionNumber > 0
        ? ['REVISION_REQUESTED']
        : ['BRIEF_ACCEPTED', 'PRODUCT_RECEIVED'];

    if (!allowedPriorStatuses.includes(String(order.status))) {
      this.logger.warn(
        `watermark: skip status promote ${order.id} ${order.status} -> ${targetStatus}`,
      );
      return;
    }

    const deliveredAt =
      params.revisionNumber > 0
        ? new Date()
        : (order.deliveredAt ?? new Date());

    await this.prisma.order.update({
      where: { id: order.id },
      data: {
        status: targetStatus as any,
        deliveredAt,
        // The brand's review clock starts here, and only here: this is the one
        // place an order becomes something a brand can accept. A resubmit after
        // a revision lands here too, so it restarts the clock rather than
        // inheriting the deadline from the original delivery.
        autoAcceptAt: computeAutoAcceptAt({
          deliveryDueAt: order.deliveryDueAt,
          deliveredAt,
          days: this.autoAcceptDays,
        }),
      },
    });

    void this.realtime
      .emitOrderContentDelivered({
        orderId: order.id,
        status: targetStatus,
        revisionNumber: params.revisionNumber,
        deliveredAt,
      })
      .catch((err) =>
        this.logger.warn(
          `watermark: content_delivered realtime failed for ${order.id}: ${(err as Error)?.message}`,
        ),
      );

    void this.events.emit('order-content-delivered-for-brand', {
      entityId: order.id,
      // A re-delivery after a revision is a separate notification.
      occurrenceKey: `rev-${params.revisionNumber}`,
      occurredAt: deliveredAt,
    });
  }

  private parseAssets(value: unknown): StoredDeliveryAsset[] {
    if (!Array.isArray(value)) return [];
    return value
      .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object')
      .map(
        (a): StoredDeliveryAsset => ({
          key: String(a.key ?? ''),
          kind: a.kind === 'image' ? 'image' : 'video',
          url: String(a.url ?? ''),
          sha256: typeof a.sha256 === 'string' ? a.sha256 : null,
          previewKey: typeof a.previewKey === 'string' ? a.previewKey : null,
          previewUrl: typeof a.previewUrl === 'string' ? a.previewUrl : null,
        }),
      )
      .filter((a) => a.key);
  }

  private async buildPreviewForAsset(
    asset: StoredDeliveryAsset,
  ): Promise<{ previewKey: string; previewUrl: string }> {
    if (asset.kind === 'image') {
      // Images are small enough to buffer; sharp wants a buffer anyway.
      const source = await this.storage.getObjectBuffer(asset.key);
      const out = await this.watermarkImage(source);
      const previewKey = this.storage.buildDeliveryPreviewKey(asset.key);
      await this.storage.putObjectBuffer({
        key: previewKey,
        body: out,
        contentType: contentTypeForKey(previewKey),
      });
      return { previewKey, previewUrl: this.storage.buildCdnUrl(previewKey) };
    }

    // video — normalize the preview container to mp4/H.264 for broad playback.
    // Never buffered: the source streams S3 → disk and the result streams
    // disk → S3, so a 500 MiB delivery costs no resident memory beyond
    // ffmpeg's own frame buffers.
    const previewKey = this.storage.buildDeliveryPreviewKey(asset.key, 'mp4');
    await this.watermarkVideo(asset.key, previewKey);
    return { previewKey, previewUrl: this.storage.buildCdnUrl(previewKey) };
  }

  /** A transparent SVG that tiles the watermark text diagonally. */
  private watermarkSvg(width: number, height: number): Buffer {
    const fontSize = Math.max(20, Math.round(Math.min(width, height) / 16));
    const tileW = fontSize * 9;
    const tileH = fontSize * 6;
    const safe = this.text.replace(/[&<>]/g, '');
    return Buffer.from(
      // font-family must resolve to a font installed in the container
      // (ttf-dejavu → "DejaVu Sans"); otherwise librsvg renders blank glyphs.
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
        <defs>
          <pattern id="wm" width="${tileW}" height="${tileH}" patternTransform="rotate(-30)" patternUnits="userSpaceOnUse">
            <text x="0" y="${Math.round(tileH / 2)}" font-family="DejaVu Sans, sans-serif" font-weight="bold" font-size="${fontSize}" fill="rgba(255,255,255,0.45)" stroke="rgba(0,0,0,0.28)" stroke-width="1.5">${safe}</text>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#wm)"/>
      </svg>`,
    );
  }

  private async watermarkImage(source: Buffer): Promise<Buffer> {
    const img = sharp(source, { failOn: 'none' });
    const meta = await img.metadata();
    const width = meta.width ?? 1080;
    const height = meta.height ?? 1080;
    const overlay = await sharp(this.watermarkSvg(width, height))
      .png()
      .toBuffer();
    return img
      .composite([{ input: overlay, top: 0, left: 0 }])
      .jpeg({ quality: 82 })
      .toBuffer();
  }

  /**
   * Watermarks the video at `sourceKey` and uploads the result to `previewKey`.
   *
   * Download and upload both stream, and the upload happens inside the same
   * `try` as the encode so the temp directory still exists while it runs — the
   * `finally` must not delete `outPath` out from under an in-flight multipart.
   */
  private async watermarkVideo(
    sourceKey: string,
    previewKey: string,
  ): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), 'wm-'));
    const srcExt = sourceKey.split('.').pop()?.toLowerCase() || 'mp4';
    const inPath = join(dir, `in.${srcExt}`);
    const wmPath = join(dir, 'wm.png');
    const outPath = join(dir, 'out.mp4');
    try {
      await this.storage.downloadToFile(sourceKey, inPath);
      // Square watermark canvas; scale2ref (no w/h args) stretches it to the
      // video's actual dimensions so the tiled text covers the whole frame,
      // whether the video is landscape or a vertical reel.
      const wmPng = await sharp(this.watermarkSvg(1080, 1080)).png().toBuffer();
      await writeFile(wmPath, wmPng);

      // Even dimensions, plus an optional downscale. `-2` keeps the aspect
      // ratio AND rounds to an even width, so when the cap applies it already
      // guarantees what the crop guarantees otherwise.
      const cap = previewMaxHeight();
      const baseChain =
        cap === null
          ? '[0:v]crop=trunc(iw/2)*2:trunc(ih/2)*2[basesrc];'
          : `[0:v]scale=-2:'min(${cap},ih)',crop=trunc(iw/2)*2:trunc(ih/2)*2[basesrc];`;

      const stderr = await this.runFfmpeg([
        '-y',
        // The stats line is this encode's heartbeat: runFfmpeg kills a process
        // that stops writing to stderr. It is on by default at the default
        // loglevel, but asking for it explicitly means lowering the loglevel
        // later cannot silently turn every long encode into a "stalled" kill.
        '-stats',
        '-i',
        inPath,
        // `-loop 1` makes the still watermark an ENDLESS source. scale2ref
        // pulls from both of its inputs in lockstep, so a single-frame image
        // ends the whole video branch at the first frame: on ffmpeg 7 that
        // yields an output with ZERO video frames (audio only) while ffmpeg
        // still exits 0. `-shortest` below ends the output with the video.
        '-loop',
        '1',
        '-i',
        wmPath,
        '-filter_complex',
        // [1:v]=watermark, scaled to match the (evened) video, then overlaid
        // full-frame over it.
        //
        // The base is scaled (when WATERMARK_MAX_HEIGHT applies) and cropped
        // to even dimensions FIRST, and the watermark is matched to that
        // reference. scale2ref passes the video through
        // untouched, so without this an odd-sized source (1079x1920 off a crop
        // or a screen recording) reaches libx264 as-is and it refuses outright:
        // "width not divisible by 2". That is an instant, every-attempt failure
        // that burns the retry budget and parks the delivery `dead`, which the
        // creator reads as "we couldn't process this video".
        //
        // The other two ffmpeg pipelines here are immune by accident — both
        // scale with `-2`, which already forces evenness. This one does no
        // scaling at all, so it has to say so explicitly. Cropping (at most one
        // row/column) rather than scaling keeps the preview pixel-exact.
        //
        // `shortest=1` on the overlay is what actually ends the graph. The
        // `-shortest` output flag below is not enough on its own: with a
        // video-only delivery (no audio track at all — B-roll, a text-only
        // edit, music added later by the brand) the only finite stream feeding
        // the muxer is the video, the `-loop 1` watermark never ends, and
        // ffmpeg runs FOREVER. In production that means every attempt burns the
        // full WATERMARK_FFMPEG_TIMEOUT_MS before being killed, and the
        // delivery still ends up `dead` — just 18 minutes later instead of 2.
        baseChain +
          '[1:v][basesrc]scale2ref[wm][base];' +
          '[base][wm]overlay=0:0:format=auto:shortest=1',
        // Cap the thread pool BEFORE -c:v so it applies to the encoder (see
        // encodeThreads: x264 otherwise sizes it from the host's core count and
        // allocates itself out of memory).
        '-threads',
        String(encodeThreads()),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '26',
        '-pix_fmt',
        'yuv420p',
        // Transcode rather than `-c:a copy`. The MP4 muxer accepts far more
        // than AAC — Opus, Vorbis, FLAC, ALAC, PCM and AC-3 all mux without
        // complaint — so a copy does not usually FAIL. It silently produces a
        // preview no browser will play: the brand opens the delivery and gets
        // a video with dead audio. The key's `.mp4` is no guarantee of what is
        // inside either, since it is derived from the browser's content-type,
        // which the client defaults to video/mp4 whenever the browser reports
        // none. Both sibling pipelines already encode to AAC
        // (PreviewVideoService, MediaNormalizeService — the latter explicitly
        // treats any non-AAC audio as "must transcode"); this was the holdout,
        // and delivery files never pass through normalization on their way here.
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        // Belt and braces alongside the overlay's own `shortest=1`, which is
        // what actually bounds the graph (see the filter comment). Left in
        // because it costs nothing and `-loop 1` makes input 1 endless.
        '-shortest',
        outPath,
      ]);
      assertEncodedVideoFrames(stderr);

      await this.storage.uploadStream({
        key: previewKey,
        body: createReadStream(outPath),
        contentType: 'video/mp4',
      });
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Run ffmpeg under {@link FfmpegBudgets}, resolving with the stderr tail.
   *
   * Public, and taking its budgets as an argument, so the watchdogs can be
   * driven in a test without waiting out the production floors.
   */
  runFfmpeg(
    args: string[],
    budgets: FfmpegBudgets = resolveFfmpegBudgets(),
  ): Promise<string> {
    const { idleMs: idleTimeoutMs, hardMs: hardTimeoutMs } = budgets;
    return new Promise<string>((resolve, reject) => {
      const startedAt = Date.now();
      const proc = spawn(ffmpegPath, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      let settled = false;
      let idleTimer: NodeJS.Timeout | undefined;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        if (idleTimer) clearTimeout(idleTimer);
        fn();
      };
      // Every timeout message carries the stderr tail, whose last line is
      // ffmpeg's own progress counter. That one line answers the only question
      // worth asking about a timeout: `frame=    0` is a hang, a frame count
      // that climbed most of the way through is a box too slow for the budget.
      const killWith = (reason: string) => {
        proc.kill('SIGKILL');
        finish(() =>
          reject(
            new Error(
              `ffmpeg ${reason} after ${Math.round(
                (Date.now() - startedAt) / 1000,
              )}s: ${ffmpegStderrTail(stderr) || '(no output)'}`,
            ),
          ),
        );
      };
      const hardTimer = setTimeout(
        () => killWith(`exceeded the hard cap of ${hardTimeoutMs}ms`),
        hardTimeoutMs,
      );
      const bumpIdle = () => {
        if (settled) return;
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(
          () => killWith(`stalled — no output for ${idleTimeoutMs}ms`),
          idleTimeoutMs,
        );
      };
      bumpIdle();
      proc.stderr?.on('data', (d) => {
        // keep only the tail to avoid unbounded memory on long encodes
        stderr = (stderr + d.toString()).slice(-4000);
        bumpIdle();
      });
      proc.on('error', (err) => finish(() => reject(err)));
      proc.on('close', (code, signal) => {
        finish(() => {
          if (code === 0) {
            resolve(stderr);
            return;
          }
          // `code` is null when the process was terminated by a SIGNAL rather
          // than exiting, and the signal is the whole diagnosis: an external
          // SIGKILL here is the OOM killer, not a bad file. Logging only "code
          // null" sent us hunting through the creator's video for a fault that
          // was never in it. Name the signal.
          const how =
            signal !== null
              ? `was killed by ${signal} (no exit code — the OS terminated it; ` +
                'SIGKILL here is typically the OOM killer)'
              : `exited with code ${code}`;
          reject(new Error(`ffmpeg ${how}: ${ffmpegStderrTail(stderr)}`));
        });
      });
    });
  }
}
