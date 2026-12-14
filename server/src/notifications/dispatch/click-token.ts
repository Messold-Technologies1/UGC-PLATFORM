import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Signed, tamper-proof token for a notification click-redirect link.
 *
 * The notification button points at `${FRONTEND_URL}/r/<token>` instead of the
 * destination directly. The token carries which log row to mark (`l`) and the
 * same-origin path to forward to (`p`). It is HMAC-signed so a click can't be
 * forged against an arbitrary log row, and because `p` is always a relative
 * path resolved against our own origin, the redirect can't be pointed off-site.
 *
 * Signed with the app's JWT secret — no new required env, and the token is
 * short-lived in spirit (a notification link) even though it carries no expiry.
 */
export type ClickTokenPayload = {
  /** NotificationLog id to stamp as clicked. */
  l: string;
  /** Same-origin destination path (no leading slash), including any query. */
  p: string;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function b64urlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  return Buffer.from(
    input.replace(/-/g, '+').replace(/_/g, '/') + pad,
    'base64',
  );
}

function sign(body: string, secret: string): string {
  return b64url(createHmac('sha256', secret).update(body).digest());
}

/** Build a token. Returns the `<token>` to put after `/r/`. */
export function signClickToken(
  payload: ClickTokenPayload,
  secret: string,
): string {
  const body = b64url(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

/**
 * Verify and decode a token. Returns the payload, or null if the token is
 * malformed or its signature does not match (tampered / wrong secret).
 */
export function verifyClickToken(
  token: string,
  secret: string,
): ClickTokenPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(body, secret);
  // Constant-time compare; lengths must match first or timingSafeEqual throws.
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(b64urlDecode(body).toString('utf8')) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as ClickTokenPayload).l === 'string' &&
      typeof (parsed as ClickTokenPayload).p === 'string'
    ) {
      return parsed as ClickTokenPayload;
    }
    return null;
  } catch {
    return null;
  }
}
