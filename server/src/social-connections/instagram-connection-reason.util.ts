import { SocialConnectionStatus } from '@prisma/client';

/**
 * Why a creator's Instagram is not usable, in a form an admin can act on.
 *
 * The codes are stable (the UI styles and groups by them); the prose is not.
 */
export type InstagramIssueCode =
  | 'healthy'
  | 'never_connected'
  | 'password_changed'
  | 'token_invalidated'
  | 'permissions_removed'
  | 'account_type_unsupported'
  | 'revoked_by_creator'
  | 'token_lapsed'
  | 'rate_limited'
  | 'network_unreachable'
  | 'sync_failing'
  | 'unknown';

export interface InstagramConnectionReason {
  code: InstagramIssueCode;
  /** One line, safe to show as a badge or row heading. */
  title: string;
  /** A sentence of explanation, including what fixes it. */
  detail: string;
  /**
   * Whether the ONLY fix is the creator re-running OAuth. Nothing on the
   * server can revive these — see `ig_refresh_token`, which needs a token
   * that is still valid.
   */
  needsReconnect: boolean;
  severity: 'ok' | 'warning' | 'critical';
}

export interface InstagramConnectionFacts {
  /** Null when the creator has no SocialConnection row at all. */
  status: SocialConnectionStatus | null;
  /** `SocialConnection.lastSyncError` — Graph's own message, verbatim. */
  lastSyncError?: string | null;
  tokenExpiresAt?: Date | null;
  /** Defaults to now; injectable so the tests are not clock-dependent. */
  now?: Date;
}

const RECONNECT_HINT =
  'Only the creator can fix this, by reconnecting Instagram from ' +
  'their profile settings — no server-side refresh can revive an ' +
  'invalidated token.';

/**
 * Meta does not give us the numeric error code on the stored row: the client
 * keeps `error.message` only (see `InstagramClient.toError`), so classification
 * works off the message text. If `lastSyncErrorCode` is ever added to the
 * schema, prefer it over these patterns and keep them as the fallback for the
 * rows written before the column existed.
 */
const PASSWORD_CHANGED =
  /session has been invalidated|changed (?:their|the|your) password|changed the session for security/i;
const TOKEN_INVALID =
  /validating access token|access token.*(?:expired|invalid)|session (?:has )?expired|OAuthException|\(#190\)/i;
const PERMISSIONS =
  /\(#(?:10|200|272|3)\)|permission|not authoriz|insufficient scope|missing scope/i;
const RATE_LIMITED =
  /\(#(?:4|17|32|613)\)|rate limit|request limit|too many (?:calls|requests)|throttl/i;
/**
 * The creator switched their Instagram back to a personal account. Graph
 * answers, so this is not a network fault, and the token is still valid, so
 * it is not a reconnect either — but no amount of retrying will fix it.
 */
const ACCOUNT_TYPE =
  /account type is not business or creator|switched to a personal account|not a (?:business|creator) account/i;
/**
 * The request never reached Graph: DNS, egress, TLS or a connect timeout.
 * That is our server's network, not Instagram's answer and not the
 * creator's account, so it must never be reported as the creator's problem.
 */
const NETWORK =
  /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPROTO|UND_ERR|socket hang up|timed out after|certificate|self[- ]signed/i;

function reason(
  code: InstagramIssueCode,
  title: string,
  detail: string,
  needsReconnect: boolean,
  severity: InstagramConnectionReason['severity'],
): InstagramConnectionReason {
  return { code, title, detail, needsReconnect, severity };
}

/**
 * Turn a connection's stored state into a reason an admin can read.
 *
 * The admin creator drawer used to render "not connected" for every
 * non-ACTIVE status, which made "she never connected" and "her token died
 * three days after she went live" look identical — and the second one is not
 * the creator's fault, so rejecting her for it would be wrong.
 */
export function describeInstagramConnection(
  facts: InstagramConnectionFacts,
): InstagramConnectionReason {
  const { status, lastSyncError, tokenExpiresAt } = facts;
  const now = facts.now ?? new Date();
  const error = lastSyncError?.trim() ?? '';
  const lapsed =
    tokenExpiresAt != null && tokenExpiresAt.getTime() <= now.getTime();

  if (status === null) {
    return reason(
      'never_connected',
      'Never connected',
      'This creator has no Instagram connection on file. If they had one ' +
        'before, disconnecting deletes the row outright, so a deleted ' +
        'connection is indistinguishable from one that never existed — ' +
        'portfolio videos with an Instagram source are the only trace left.',
      true,
      'critical',
    );
  }

  if (status === SocialConnectionStatus.REVOKED) {
    return reason(
      'revoked_by_creator',
      'Access revoked',
      'The creator removed this app from their Instagram or Facebook ' +
        `account. ${RECONNECT_HINT}`,
      true,
      'critical',
    );
  }

  if (status === SocialConnectionStatus.ACTIVE) {
    if (lapsed) {
      return reason(
        'token_lapsed',
        'Token past expiry',
        'The stored token is past its 60-day expiry but the connection is ' +
          'still marked active, which means no sync has run since it ' +
          'lapsed. Check that the daily token-refresh cron is running.',
        true,
        'critical',
      );
    }
    return reason(
      'healthy',
      'Connected',
      'Token is valid and syncing normally.',
      false,
      'ok',
    );
  }

  if (status === SocialConnectionStatus.ERROR) {
    if (ACCOUNT_TYPE.test(error)) {
      return reason(
        'account_type_unsupported',
        'Switched to a personal account',
        'Instagram only reports insights for Business and Creator accounts, ' +
          'and this one is now personal. The connection is live and the ' +
          'token is valid, but every sync will keep failing until the ' +
          'creator switches the account back to Business or Creator in the ' +
          'Instagram app. Retrying cannot fix it, and reconnecting will not ' +
          'either while the account type is personal.',
        false,
        'critical',
      );
    }
    if (NETWORK.test(error)) {
      return reason(
        'network_unreachable',
        'Cannot reach Instagram',
        'The sync could not open a connection to Instagram, so no answer ' +
          'came back. This is on our side, not the creator or their token — ' +
          'most often our own nightly batch running more requests at once ' +
          'than the connection pool can carry, which clears on the next ' +
          'attempt. Treat it as a server fault only if it keeps happening ' +
          'once the connection has actually been retried (check when it was ' +
          'last attempted, not when it last succeeded). The token is still ' +
          `refreshed meanwhile, so nothing is lost. Reported: ${error}`,
        false,
        'warning',
      );
    }
    if (RATE_LIMITED.test(error)) {
      return reason(
        'rate_limited',
        'Rate limited',
        'Instagram throttled our requests. The token is fine and the sync ' +
          'retries automatically — no action needed unless it persists for ' +
          'more than a day.',
        false,
        'warning',
      );
    }
    return reason(
      'sync_failing',
      'Sync failing',
      'Repeated sync failures that are not token problems. The connection ' +
        'is still live and is retried on every sync pass; the token is also ' +
        'still refreshed, so this does not become a dead connection. ' +
        `Graph said: ${error || 'no error recorded'}`,
      false,
      'warning',
    );
  }

  // EXPIRED. Always a reconnect — the question is only what killed it.
  if (PASSWORD_CHANGED.test(error)) {
    return reason(
      'password_changed',
      'Password changed',
      'Instagram invalidated the token because the creator changed their ' +
        'Instagram or Facebook password, or Meta reset the session for ' +
        `security. This can happen days after connecting. ${RECONNECT_HINT}`,
      true,
      'critical',
    );
  }

  if (PERMISSIONS.test(error)) {
    return reason(
      'permissions_removed',
      'Permissions withdrawn',
      'The creator removed a permission this app needs, so Instagram will ' +
        `no longer answer for their account. ${RECONNECT_HINT}`,
      true,
      'critical',
    );
  }

  if (lapsed && !TOKEN_INVALID.test(error)) {
    return reason(
      'token_lapsed',
      'Token expired at 60 days',
      'The long-lived token reached its 60-day expiry without being ' +
        'refreshed. This one IS preventable: the daily refresh cron rotates ' +
        'tokens 7 days before expiry, so a token reaching this state means ' +
        `the cron did not run or could not reach Instagram. ${RECONNECT_HINT}`,
      true,
      'critical',
    );
  }

  if (TOKEN_INVALID.test(error)) {
    return reason(
      'token_invalidated',
      'Token invalidated',
      `Instagram rejected the stored token. ${RECONNECT_HINT} ` +
        `Graph said: ${error}`,
      true,
      'critical',
    );
  }

  return reason(
    'unknown',
    'Disconnected',
    'The connection is marked expired but the stored error does not match ' +
      `a known cause. ${RECONNECT_HINT} ` +
      `Graph said: ${error || 'no error recorded'}`,
    true,
    'critical',
  );
}
