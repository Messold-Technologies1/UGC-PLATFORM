/**
 * Next.js instrumentation hook: loads the Sentry SDK for whichever runtime
 * the process is running. Next only picks this file up from the project root
 * (next to `app/`), not from a subfolder.
 */
import * as Sentry from '@sentry/nextjs';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config');
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
  }
}

// Reports errors thrown by Server Components, route handlers and middleware.
export const onRequestError = Sentry.captureRequestError;
