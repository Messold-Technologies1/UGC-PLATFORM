/**
 * Sentry initialization for the Next.js server runtime.
 *
 * This is the frontend's own server-side code (Server Components, route
 * handlers, middleware) — the NestJS API reports separately from
 * `server/src/instrument.ts` into its own project.
 */
import * as Sentry from '@sentry/nextjs';

Sentry.init({
  dsn: 'https://b289f9434cd1e99041ccb24f7a681467@o4512518795821056.ingest.de.sentry.io/4512518897729616',
  environment: process.env.NODE_ENV,

  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,

  // See instrumentation-client.ts: v11 defaults collect more than this app
  // should send.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpBodies: [],
  },
});
