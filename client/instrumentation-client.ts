/**
 * Browser-side Sentry initialization.
 *
 * Next.js loads this before any application code on the client. Errors and
 * tracing only — no Session Replay and no User Feedback widget.
 */
import * as Sentry from '@sentry/nextjs';

Sentry.init({
  // A DSN is public by design: this one ships in the browser bundle.
  dsn: 'https://b289f9434cd1e99041ccb24f7a681467@o4512518795821056.ingest.de.sentry.io/4512518897729616',
  environment: process.env.NODE_ENV,

  // Everything in development, a tenth of real traffic. Raise it only with an
  // eye on the span quota.
  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,

  // Browser spans propagate the trace header to same-origin requests by
  // default. API calls go through the BFF rewrite at /api/*, so they are
  // same-origin and join the backend's trace without extra configuration.

  // v11 collects cookies and user info by default. This app holds creator and
  // brand personal data, so the pre-v11 baseline is pinned deliberately.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpBodies: [],
  },
});

// Lets Sentry time App Router navigations as part of the trace.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
