import { SocialConnectionStatus } from '@prisma/client';
import {
  describeInstagramConnection,
  type InstagramConnectionFacts,
} from './instagram-connection-reason.util';

const DAY_MS = 24 * 60 * 60_000;

/**
 * Verbatim from production: the token that killed a creator's go-live three
 * days after she connected. Classification is driven by message text (the
 * numeric Graph code is not stored), so the real string is the test input.
 */
const PASSWORD_CHANGE_ERROR =
  'Error validating access token: The session has been invalidated because ' +
  'the user changed their password or Facebook has changed the session for ' +
  'security reasons.';

describe('describeInstagramConnection', () => {
  it('reads the real password-change error as a password change', () => {
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.EXPIRED,
      lastSyncError: PASSWORD_CHANGE_ERROR,
      // Nowhere near expiry — this token had 8 weeks left.
      tokenExpiresAt: new Date(Date.now() + 56 * DAY_MS),
    });

    expect(reason.code).toBe('password_changed');
    expect(reason.needsReconnect).toBe(true);
    expect(reason.severity).toBe('critical');
  });

  it('does not blame the cron for a token that died early', () => {
    // The distinction that matters operationally: a password change is
    // nobody's fault, a 60-day lapse means our refresh cron failed. Reporting
    // the first as the second would send someone chasing a healthy cron.
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.EXPIRED,
      lastSyncError: PASSWORD_CHANGE_ERROR,
      tokenExpiresAt: new Date(Date.now() + 56 * DAY_MS),
    });

    expect(reason.code).not.toBe('token_lapsed');
  });

  it('reports a token that ran out at 60 days as a lapse', () => {
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.EXPIRED,
      lastSyncError: 'Instagram token refresh failed',
      tokenExpiresAt: new Date(Date.now() - 2 * DAY_MS),
    });

    expect(reason.code).toBe('token_lapsed');
    // Still has to say the renewal is what failed — this one is our fault,
    // not the creator's, and the copy must not quietly blame them. It just
    // says so without the word "cron", which means nothing to a reader.
    expect(reason.detail).toMatch(/renew/i);
  });

  it('keeps every explanation short enough to read at a glance', () => {
    // These render under a badge in the admin table and have to fit on one
    // line. The originals ran to five or six lines of operational detail and
    // nobody read them; the raw Graph message and the last-attempted time are
    // shown separately, so the explanation carries neither.
    const cases: InstagramConnectionFacts[] = [
      { status: null },
      { status: SocialConnectionStatus.ACTIVE },
      { status: SocialConnectionStatus.REVOKED },
      { status: SocialConnectionStatus.ERROR, lastSyncError: 'fetch failed' },
      {
        status: SocialConnectionStatus.ERROR,
        lastSyncError: 'account type is not business or creator',
      },
      {
        status: SocialConnectionStatus.ERROR,
        lastSyncError: 'rate limit reached',
      },
      { status: SocialConnectionStatus.ERROR, lastSyncError: 'something odd' },
      {
        status: SocialConnectionStatus.EXPIRED,
        lastSyncError: 'the user changed their password',
      },
      {
        status: SocialConnectionStatus.EXPIRED,
        lastSyncError: 'OAuthException validating access token',
      },
      { status: SocialConnectionStatus.EXPIRED, lastSyncError: '' },
    ];

    for (const facts of cases) {
      const { detail } = describeInstagramConnection(facts);
      expect(detail.length).toBeLessThanOrEqual(100);
      // The raw message has its own disclosure in the UI; repeating it here
      // is what made these unreadable.
      expect(detail).not.toMatch(/Graph said:|Reported:/);
    }
  });

  it('separates a missing row from a dead token', () => {
    const missing = describeInstagramConnection({ status: null });
    const dead = describeInstagramConnection({
      status: SocialConnectionStatus.EXPIRED,
      lastSyncError: PASSWORD_CHANGE_ERROR,
    });

    expect(missing.code).toBe('never_connected');
    expect(dead.code).toBe('password_changed');
    expect(missing.title).not.toBe(dead.title);
  });

  it('treats a rate limit as transient, not as a broken connection', () => {
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.ERROR,
      lastSyncError: '(#4) Application request limit reached',
    });

    expect(reason.code).toBe('rate_limited');
    expect(reason.needsReconnect).toBe(false);
    expect(reason.severity).toBe('warning');
  });

  it('blames our own network, not the creator, for an unreachable Graph', () => {
    // Verbatim from the admin page: Node reports every network-level failure
    // as "fetch failed". Reading that as the creator's problem would have an
    // admin chasing someone whose account is perfectly fine.
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.ERROR,
      lastSyncError: 'Instagram account fetch request failed: fetch failed',
    });

    expect(reason.code).toBe('network_unreachable');
    expect(reason.needsReconnect).toBe(false);
    expect(reason.detail).toMatch(/our side|our server/i);
  });

  it('recognises the unwrapped causes behind a failed fetch', () => {
    for (const error of [
      'Instagram account fetch request failed: fetch failed: getaddrinfo ENOTFOUND graph.instagram.com',
      'Instagram account fetch request failed: fetch failed: connect ECONNREFUSED 157.240.1.1:443',
      'Instagram media page request failed: timed out after 15000ms',
      'Instagram account fetch request failed: fetch failed: Connect Timeout Error (UND_ERR_CONNECT_TIMEOUT)',
    ]) {
      expect(
        describeInstagramConnection({
          status: SocialConnectionStatus.ERROR,
          lastSyncError: error,
        }).code,
      ).toBe('network_unreachable');
    }
  });

  it('keeps a sync failure out of the reconnect queue', () => {
    // ERROR is the retry state: the token is fine, so asking the creator to
    // reconnect would be busywork for them and a lie from us.
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.ERROR,
      lastSyncError: 'Unexpected end of JSON input',
    });

    expect(reason.code).toBe('sync_failing');
    expect(reason.needsReconnect).toBe(false);
  });

  it('names a personal-account switch as the creator action it needs', () => {
    // Verbatim from production. It lands in ERROR, the retry state, but no
    // retry can fix it and neither can reconnecting: the creator has to
    // switch the account back to Business or Creator.
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.ERROR,
      lastSyncError:
        'Access is denied because the instagram account type is not ' +
        'business or creator. The instagram account was switched to a ' +
        'personal account. Please change back to business or creator to ' +
        'access.',
    });

    expect(reason.code).toBe('account_type_unsupported');
    expect(reason.severity).toBe('critical');
    expect(reason.needsReconnect).toBe(false);
    expect(reason.detail).toMatch(/business or creator/i);
  });

  it('calls a revoked connection revoked', () => {
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.REVOKED,
    });

    expect(reason.code).toBe('revoked_by_creator');
    expect(reason.needsReconnect).toBe(true);
  });

  it('passes a healthy connection as healthy', () => {
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.ACTIVE,
      tokenExpiresAt: new Date(Date.now() + 40 * DAY_MS),
    });

    expect(reason.code).toBe('healthy');
    expect(reason.severity).toBe('ok');
    expect(reason.needsReconnect).toBe(false);
  });

  it('flags an ACTIVE row whose token is already past expiry', () => {
    // ACTIVE + lapsed means no sync has run since it died: the row is lying.
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.ACTIVE,
      tokenExpiresAt: new Date(Date.now() - DAY_MS),
    });

    expect(reason.code).toBe('token_lapsed');
    expect(reason.severity).toBe('critical');
  });

  it('still explains an expired connection with no recorded error', () => {
    const reason = describeInstagramConnection({
      status: SocialConnectionStatus.EXPIRED,
      lastSyncError: null,
    });

    expect(reason.code).toBe('unknown');
    expect(reason.needsReconnect).toBe(true);
    expect(reason.detail).toMatch(/reconnect/i);
  });

  describe("Meta's numeric code is preferred over its prose", () => {
    it('classifies a rate limit from the code alone', () => {
      // No recognisable words in the message — only the number says what
      // this is. Before the column existed this was a generic failure.
      const reason = describeInstagramConnection({
        status: SocialConnectionStatus.ERROR,
        lastSyncError: 'Application request limit reached',
        lastSyncErrorCode: 4,
      });

      expect(reason.code).toBe('rate_limited');
    });

    it('names a password change from subcode 460', () => {
      const reason = describeInstagramConnection({
        status: SocialConnectionStatus.EXPIRED,
        lastSyncError: 'Error validating access token',
        lastSyncErrorCode: 190,
        lastSyncErrorSubcode: 460,
      });

      expect(reason.code).toBe('password_changed');
      expect(reason.needsReconnect).toBe(true);
    });

    it('treats 190 without a subcode as an invalidated token, not a lapse', () => {
      const reason = describeInstagramConnection({
        status: SocialConnectionStatus.EXPIRED,
        lastSyncError: 'some wording Meta has not used before',
        lastSyncErrorCode: 190,
        tokenExpiresAt: new Date(Date.now() - 2 * DAY_MS),
      });

      // The token is also past expiry, but 190 says Instagram rejected it —
      // blaming our renewal cron for that would be wrong.
      expect(reason.code).toBe('token_invalidated');
    });

    it('classifies withdrawn permissions from the code', () => {
      const reason = describeInstagramConnection({
        status: SocialConnectionStatus.EXPIRED,
        lastSyncError: 'unrecognised wording',
        lastSyncErrorCode: 10,
      });

      expect(reason.code).toBe('permissions_removed');
    });

    it('still reads the message when no code was stored', () => {
      // Every row written before the column existed looks like this, so the
      // patterns cannot simply be deleted.
      const reason = describeInstagramConnection({
        status: SocialConnectionStatus.EXPIRED,
        lastSyncError:
          'Error validating access token: The session has been invalidated ' +
          'because the user changed their password',
      });

      expect(reason.code).toBe('password_changed');
    });

    it('lets the message win when the code is one we do not know', () => {
      // An unrecognised code means "no opinion", not "not this" — otherwise
      // a new Meta code would silently un-classify a failure we understand.
      const reason = describeInstagramConnection({
        status: SocialConnectionStatus.ERROR,
        lastSyncError: 'Application request limit reached',
        lastSyncErrorCode: 99_999,
      });

      expect(reason.code).toBe('rate_limited');
    });

    it('does not invent a cause for a network failure, which has no code', () => {
      const reason = describeInstagramConnection({
        status: SocialConnectionStatus.ERROR,
        lastSyncError: 'Instagram account fetch request failed: fetch failed',
        lastSyncErrorCode: null,
      });

      expect(reason.code).toBe('network_unreachable');
      expect(reason.needsReconnect).toBe(false);
    });
  });
});
