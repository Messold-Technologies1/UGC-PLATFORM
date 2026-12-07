/**
 * Sentry initialization.
 *
 * This must run before anything else is imported. The SDK instruments Nest,
 * Express, Prisma and the HTTP client by patching them as they load, so a
 * module that is already in memory when `Sentry.init` runs is never traced.
 * Both entry points import this file on their first line, ahead of every
 * other import — see `main.ts` and `main.worker.ts`.
 */
import * as Sentry from '@sentry/nestjs';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

/**
 * A DSN identifies the project events are sent to. It is not a secret — it
 * ships in the browser bundle on the frontend — so it is checked in rather
 * than required from the environment, and the server still reports when
 * nobody has set a `SENTRY_*` variable. Override it to point a deployment at
 * a different project.
 */
const DEFAULT_DSN =
  'https://7858952567983925d06e4aaeb8aec8c7@o4512518795821056.ingest.de.sentry.io/4512518904217680';

/**
 * Reads a 0..1 sample rate from the environment.
 *
 * Anything unparseable or out of range falls back rather than throwing: a
 * typo in a deploy variable should cost sampling accuracy, not boot the
 * process into a crash loop.
 */
function sampleRate(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
}

/**
 * Opt-in capture of LLM prompt and completion text. Off by default: the
 * prompts carry creator bios and brand briefs. See `openrouter.client.ts`,
 * which reads the same flag.
 */
const recordAiContent = process.env.SENTRY_AI_RECORD_CONTENT === 'true';

Sentry.init({
  dsn: process.env.SENTRY_DSN?.trim() || DEFAULT_DSN,
  environment: process.env.NODE_ENV ?? 'development',

  integrations: [
    // Profiling needs its own integration; tracing and error capture are
    // built in.
    nodeProfilingIntegration(),

    // Forwards the pino logs this server already writes into Sentry Logs,
    // where they sit alongside the trace and the error they belong to.
    // It patches pino itself, so every existing `new Logger(...)` call site
    // is covered through nestjs-pino without touching a single module.
    Sentry.pinoIntegration({
      // The default is every level, but LOG_LEVEL is `debug` outside
      // production and shipping that volume would burn the quota for lines
      // nobody reads after the fact.
      log: { levels: ['info', 'warn', 'error', 'fatal'] },
      // `error.levels` is left at its default of none on purpose: unhandled
      // exceptions already become issues through SentryGlobalFilter, and
      // promoting every logged error on top of that would double-report the
      // ones that are logged and rethrown. Add ['error', 'fatal'] here if you
      // want handled-but-logged failures raised as issues too.
    }),
  ],

  // A tenth of traffic, matching the frontend. Spans are billed and carry a
  // little per-request overhead, so this is the number to keep an eye on.
  // Development keeps everything, because sampling out nine of every ten of
  // your own requests makes a trace useless to debug against.
  //
  // Sampling is head-based: the decision is taken once when a trace starts and
  // then propagates downstream, so a browser-initiated call is governed by the
  // frontend's rate, not this one. This rate applies in full to the traces
  // this process starts itself — cron jobs, queue workers, and direct API
  // callers. Raise it temporarily with SENTRY_TRACES_SAMPLE_RATE while
  // investigating; it needs no redeploy.
  tracesSampleRate: sampleRate(
    'SENTRY_TRACES_SAMPLE_RATE',
    process.env.NODE_ENV === 'development' ? 1.0 : 0.1,
  ),

  // `trace` ties profiling to the sampled traces above, so profile volume
  // follows trace volume instead of running continuously. Left at 1.0: it is
  // a share of the traces already sampled, not of all requests, so this
  // profiles the tenth that tracing kept rather than everything.
  profileSessionSampleRate: sampleRate('SENTRY_PROFILE_SAMPLE_RATE', 1.0),
  profileLifecycle: 'trace',

  // v11 replaced `sendDefaultPii` with per-category `dataCollection`, and an
  // unset `dataCollection` now collects EVERYTHING: cookies, user info and IP,
  // request and response bodies, Prisma query parameters and LLM prompt text.
  // This server handles creator and brand personal data, so the restrictive
  // pre-v11 baseline is pinned here rather than inherited. Loosen a single
  // category deliberately if an investigation needs it.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: {
      request: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
      response: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
    },
    // Request and response bodies would carry briefs, chat messages and
    // profile edits in full.
    httpBodies: [],
    urlQueryParams: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
    // Gated by the same flag the OpenRouter client reads, so prompt text is
    // either captured in both places or in neither.
    genAI: { inputs: recordAiContent, outputs: recordAiContent },
    // Prisma bind values — email addresses, phone numbers, names.
    databaseQueryData: false,
  },
});
