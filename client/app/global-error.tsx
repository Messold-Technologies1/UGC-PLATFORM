'use client';

/**
 * Catches render errors that escape every other boundary, including ones
 * thrown by the root layout itself — which `app/error.tsx` cannot see, since
 * it renders inside that layout.
 */
import * as Sentry from '@sentry/nextjs';
import NextError from 'next/error';
import { useEffect } from 'react';

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html>
      <body>
        {/* `statusCode={0}` renders Next's generic client-side error page
            rather than claiming a particular HTTP status. */}
        <NextError statusCode={0} />
      </body>
    </html>
  );
}
