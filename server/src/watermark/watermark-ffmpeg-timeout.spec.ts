/* eslint-disable @typescript-eslint/no-require-imports --
 * A dynamic require is the point here: jest.isolateModules has to re-evaluate
 * watermark.service so the FFMPEG_PATH set just before it is the one the
 * module-level `ffmpegPath` resolves to. A static import is hoisted and would
 * bind the real binary once, for every test.
 */
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  describePreviewError,
  ffmpegStderrTail,
  resolveFfmpegBudgets,
} from './watermark.service';

/**
 * runFfmpeg's two watchdogs, and the budgets they run under.
 *
 * The bug these exist for: the cap used to be a flat 180s of wall clock for
 * any encode, so a healthy encode on a slow or busy box was SIGKILLed
 * mid-frame, six retries parked the delivery `dead`, and the order never left
 * BRIEF_ACCEPTED even though the creator had submitted on time. The timeout
 * was also the one error path that discarded ffmpeg's stderr, so the stored
 * reason was "ffmpeg timed out after 180000ms" — which cannot tell a machine
 * that was too slow from a process that was stuck.
 *
 * The contract under test: progress buys unlimited time, silence does not,
 * and either way the stderr tail comes back with the error.
 */
describe('WatermarkService ffmpeg watchdogs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wm-spec-'));

  /** A stand-in for the ffmpeg binary, driven by a tiny shell script. */
  function fakeFfmpeg(name: string, body: string): string {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  }

  function loadService(binary: string) {
    let service!: import('./watermark.service').WatermarkService;
    jest.isolateModules(() => {
      // ffmpegPath is resolved at module load, so the override has to be in
      // place before the require.
      process.env.FFMPEG_PATH = binary;
      const mod =
        require('./watermark.service') as typeof import('./watermark.service');
      service = new mod.WatermarkService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { get: (_k: string, d?: unknown) => d } as never,
      );
    });
    return service;
  }

  afterEach(() => {
    delete process.env.FFMPEG_PATH;
  });

  it('lets a slow but progressing encode run well past the idle window', async () => {
    // Emits a stats line every 100ms for ~1s — four times the idle window,
    // and exactly the shape of a real encode on an overloaded box.
    const service = loadService(
      fakeFfmpeg(
        'slow',
        'i=0; while [ $i -lt 10 ]; do echo "frame=  $i fps=1.0" >&2; ' +
          'sleep 0.1; i=$((i+1)); done; exit 0',
      ),
    );

    await expect(
      service.runFfmpeg(['-version'], { idleMs: 250, hardMs: 30_000 }),
    ).resolves.toContain('frame=');
  });

  it('kills a process that goes silent, and says so', async () => {
    const service = loadService(fakeFfmpeg('silent', 'exec sleep 30'));

    await expect(
      service.runFfmpeg(['-version'], { idleMs: 200, hardMs: 30_000 }),
    ).rejects.toThrow(/stalled/);
  });

  it('carries the stderr tail into the timeout error', async () => {
    // The diagnosis lives in that last line: `frame=    0` is a hang, a frame
    // count that climbed is a box too slow for the budget. Dropping it is what
    // made the production failure unreadable.
    const service = loadService(
      fakeFfmpeg(
        'stuck-at-zero',
        'echo "frame=    0 fps=0.0 q=0.0 size=    0kB" >&2; exec sleep 30',
      ),
    );

    await expect(
      service.runFfmpeg(['-version'], { idleMs: 200, hardMs: 30_000 }),
    ).rejects.toThrow(/frame=\s+0/);
  });

  it('still bounds a process that stays chatty forever', async () => {
    // The `-loop 1` endless-input class of bug: never idle, never finishes.
    // The idle watchdog can never fire, so the hard cap has to.
    const service = loadService(
      fakeFfmpeg(
        'chatty',
        'while true; do echo "frame= 99" >&2; sleep 0.05; done',
      ),
    );

    await expect(
      service.runFfmpeg(['-version'], { idleMs: 500, hardMs: 700 }),
    ).rejects.toThrow(/hard cap/);
  });
});

describe('resolveFfmpegBudgets', () => {
  it('defaults the idle window far above ffmpeg stats cadence', () => {
    // ffmpeg writes stats roughly twice a second (measured worst-case gap on a
    // 71s 4K source: 0.44s). The default must not sit anywhere near that, or
    // an ordinary pause — a slow S3 read, a scheduler hiccup — reads as a hang.
    const { idleMs } = resolveFfmpegBudgets({});
    expect(idleMs).toBe(120_000);
  });

  it('defaults the hard cap well above any legitimate encode', () => {
    // 10 min is ~17x the measured wall clock for a 71s 4K source on 4 cores.
    expect(resolveFfmpegBudgets({}).hardMs).toBe(600_000);
  });

  it('reads both limits from the environment', () => {
    expect(
      resolveFfmpegBudgets({
        WATERMARK_FFMPEG_IDLE_TIMEOUT_MS: '45000',
        WATERMARK_FFMPEG_TIMEOUT_MS: '900000',
      }),
    ).toEqual({ idleMs: 45_000, hardMs: 900_000 });
  });

  it('floors a dangerously small idle window', () => {
    // A typo here would kill every encode on its first slow second, and six
    // retries later every delivery on the platform is `dead`.
    expect(
      resolveFfmpegBudgets({ WATERMARK_FFMPEG_IDLE_TIMEOUT_MS: '5' }).idleMs,
    ).toBe(30_000);
  });

  it('never lets the hard cap undercut the idle window', () => {
    // Otherwise the backstop fires first and the idle watchdog — the one that
    // can actually tell slow from stuck — never gets to run.
    const { idleMs, hardMs } = resolveFfmpegBudgets({
      WATERMARK_FFMPEG_IDLE_TIMEOUT_MS: '300000',
      WATERMARK_FFMPEG_TIMEOUT_MS: '60000',
    });
    expect(hardMs).toBe(idleMs);
  });
});

describe('ffmpegStderrTail', () => {
  it('keeps the end of the output, where the progress line lives', () => {
    const noise = 'configuration: --enable-gpl --enable-libx264\n'.repeat(200);
    const full = `${noise}frame= 1830 fps= 24 q=28.0 size= 2944kB time=00:01:01.00`;
    const tail = ffmpegStderrTail(full);

    expect(tail).toContain('frame= 1830');
    expect(tail.length).toBeLessThanOrEqual(400);
    expect(full.length).toBeGreaterThan(5_000);
  });

  it('starts at a line boundary rather than mid-word', () => {
    const tail = ffmpegStderrTail(`${'x'.repeat(500)}\nframe= 7 fps=1`, 40);
    expect(tail).toBe('frame= 7 fps=1');
  });

  it('passes short output through untouched', () => {
    expect(ffmpegStderrTail('  frame= 0  ')).toBe('frame= 0');
  });

  it('survives the stored-reason cap with the diagnosis intact', () => {
    // The two truncators cut opposite ends, and this is the join between them:
    // describePreviewError keeps the first 1000 chars of the message, so the
    // tail attached by runFfmpeg has to be short enough to still be in there.
    // Get this wrong and previewError is 1000 characters of ffmpeg build flags
    // with the one useful line cut off — which is what it used to be.
    const noise = 'Stream mapping: video:0 -> #0:0 (h264 (native))\n'.repeat(
      200,
    );
    const stored = describePreviewError(
      new Error(
        `ffmpeg stalled — no output for 120000ms after 143s: ${ffmpegStderrTail(
          `${noise}frame=    0 fps=0.0 q=0.0 size=       0kB`,
        )}`,
      ),
    );
    expect(stored).toContain('stalled');
    expect(stored).toContain('frame=    0');
  });
});
