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
  /**
   * `SocialConnection.lastSyncErrorCode` — Meta's numeric `error.code`.
   * Preferred over the message patterns when present. Null on rows written
   * before the column existed, and on failures that never reached Graph.
   */
  lastSyncErrorCode?: number | null;
  /** `SocialConnection.lastSyncErrorSubcode` — Meta's `error_subcode`. */
  lastSyncErrorSubcode?: number | null;
  tokenExpiresAt?: Date | null;
  /** Defaults to now; injectable so the tests are not clock-dependent. */
  now?: Date;
}

const RECONNECT_HINT = 'Only the creator can reconnect.';

/**
 * Message patterns, used only when `lastSyncErrorCode` is absent: rows written
 * before that column existed, and failures that never reached Graph (a network
 * fault carries no Graph code). Matching Meta's English is fragile in a way
 * that fails silently — a reworded message stops matching and the connection
 * is quietly filed as a generic sync failure — so the code is preferred
 * wherever we have it.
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
/**
 * Meta's codes, as they map onto our reasons. Only the ones we can act on
 * differently are listed; anything else falls through to the patterns and
 * then to the generic reason, which is the correct outcome for a code we do
 * not recognise.
 *
 * 190 is deliberately absent: it covers every way a token can die, and the
 * subcode (460 = password change) or the message is what separates them.
 */
const CODE_RATE_LIMITED = new Set([4, 17, 32, 613]);
const CODE_PERMISSIONS = new Set([3, 10, 200, 272]);
/** 190/460 — Meta's own code for "the user changed their password". */
const SUBCODE_PASSWORD_CHANGED = 460;

export function describeInstagramConnection(
  facts: InstagramConnectionFacts,
): InstagramConnectionReason {
  const { status, lastSyncError, tokenExpiresAt } = facts;
  const now = facts.now ?? new Date();
  const error = lastSyncError?.trim() ?? '';
  const code = facts.lastSyncErrorCode ?? null;
  const subcode = facts.lastSyncErrorSubcode ?? null;
  // Prefer Meta's number over Meta's prose, but never let a code we do not
  // recognise suppress a pattern that would have matched: an unknown code
  // means "no opinion", not "not this".
  const isRateLimited =
    (code !== null && CODE_RATE_LIMITED.has(code)) || RATE_LIMITED.test(error);
  const isPermissions =
    (code !== null && CODE_PERMISSIONS.has(code)) || PERMISSIONS.test(error);
  const isPasswordChange =
    subcode === SUBCODE_PASSWORD_CHANGED || PASSWORD_CHANGED.test(error);
  const isTokenInvalid = code === 190 || TOKEN_INVALID.test(error);
  const lapsed =
    tokenExpiresAt != null && tokenExpiresAt.getTime() <= now.getTime();

  if (status === null) {
    return reason(
      'never_connected',
      'Never connected',
      'No Instagram account on file for this creator.',
      true,
      'critical',
    );
  }

  if (status === SocialConnectionStatus.REVOKED) {
    return reason(
      'revoked_by_creator',
      'Access revoked',
      `GoCollab was removed from this Instagram account. ${RECONNECT_HINT}`,
      true,
      'critical',
    );
  }

  if (status === SocialConnectionStatus.ACTIVE) {
    if (lapsed) {
      return reason(
        'token_lapsed',
        'Login expired',
        'The saved login passed its 60-day limit before our renewal ran.',
        true,
        'critical',
      );
    }
    return reason(
      'healthy',
      'Connected',
      'Connected and syncing normally.',
      false,
      'ok',
    );
  }

  if (status === SocialConnectionStatus.ERROR) {
    if (ACCOUNT_TYPE.test(error)) {
      return reason(
        'account_type_unsupported',
        'Switched to a personal account',
        'Now a personal account — only Business or Creator accounts give ' +
          'us insights.',
        false,
        'critical',
      );
    }
    if (NETWORK.test(error)) {
      return reason(
        'network_unreachable',
        'Cannot reach Instagram',
        "Could not reach Instagram — our side, not the creator's. " +
          'Usually clears on its own.',
        false,
        'warning',
      );
    }
    if (isRateLimited) {
      return reason(
        'rate_limited',
        'Rate limited',
        'Instagram is limiting how often we can ask. Retries on its own.',
        false,
        'warning',
      );
    }
    return reason(
      'sync_failing',
      'Sync failing',
      'The last few syncs did not go through. Still connected, will retry.',
      false,
      'warning',
    );
  }

  // EXPIRED. Always a reconnect — the question is only what killed it.
  if (isPasswordChange) {
    return reason(
      'password_changed',
      'Password changed',
      'An Instagram or Facebook password change signed us out. ' +
        RECONNECT_HINT,
      true,
      'critical',
    );
  }

  if (isPermissions) {
    return reason(
      'permissions_removed',
      'Permissions withdrawn',
      `A permission we need was turned off. ${RECONNECT_HINT}`,
      true,
      'critical',
    );
  }

  if (lapsed && !isTokenInvalid) {
    return reason(
      'token_lapsed',
      'Login expired',
      'The saved login hit its 60-day limit before our renewal ran. ' +
        RECONNECT_HINT,
      true,
      'critical',
    );
  }

  if (isTokenInvalid) {
    return reason(
      'token_invalidated',
      'Instagram signed us out',
      `Instagram no longer accepts our saved login. ${RECONNECT_HINT}`,
      true,
      'critical',
    );
  }

  return reason(
    'unknown',
    'Disconnected',
    `Instagram disconnected this account. ${RECONNECT_HINT}`,
    true,
    'critical',
  );
}
