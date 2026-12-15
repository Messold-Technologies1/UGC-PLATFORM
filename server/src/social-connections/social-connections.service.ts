import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  SocialConnection,
  SocialConnectionStatus,
  SocialPlatform,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InstagramApiError, InstagramClient } from './instagram.client';
import {
  decryptSecret,
  encryptSecret,
  signState,
  verifyState,
} from './social-crypto.util';
import {
  DemographicBucketDto,
  PublicInstagramInsightsDto,
  SocialAudienceDto,
  SocialConnectionDto,
} from './dto/social-connection-response.dto';
import {
  AdminInstagramConnectionDto,
  AdminInstagramConnectionListDto,
  InstagramTokenHealthDto,
} from './dto/admin-social-health.dto';
import { describeInstagramConnection } from './instagram-connection-reason.util';
import { NotificationEventsService } from '../notifications/dispatch/notification-events.service';

/** Meta's numeric error code, when the failure actually came back from Graph. */
function graphCode(err: unknown): number | null {
  return err instanceof InstagramApiError ? (err.code ?? null) : null;
}

/** Meta's error_subcode — 190/460 is a password change, 190/463 a plain expiry. */
function graphSubcode(err: unknown): number | null {
  return err instanceof InstagramApiError ? (err.subcode ?? null) : null;
}

/** Rolling window (days) each sync summarises for reach/views/profile-views. */
const METRICS_WINDOW_DAYS = 30;
/** A connection is re-synced only if its last sync is older than this. */
const SYNC_INTERVAL_DAYS = 3;
/**
 * Most connections one nightly pass will enqueue. Override with
 * SOCIAL_METRICS_MAX_BATCH.
 *
 * The due set is unbounded by nature: every ERROR row qualifies with no
 * staleness check, so a night that fails en masse makes the next night's
 * batch larger. The cap stops that compounding — but it has to clear the
 * steady state first, or it quietly becomes the thing starving the sync.
 *
 * Size it from the estate, not from caution. Sustaining N connections on a
 * SYNC_INTERVAL_DAYS cadence needs N / SYNC_INTERVAL_DAYS every night, and
 * the retry lane takes its share before healthy connections get theirs. At
 * ~1400 live connections on a 3-day cadence that is ~470 a night just to
 * break even, which the previous 500 did not clear once the retry lane was
 * served — followers and reach fell further behind every night.
 *
 * 1500 covers the whole estate becoming due at once (a backlog after an
 * outage) in a single pass, and still bounds a runaway. The ceiling is time,
 * and there is plenty: the limiter starts SOCIAL_METRICS_RATE_MAX syncs a
 * second, so 1500 is ~12 minutes of a job that has all night.
 */
const MAX_SYNC_BATCH = 1500;
/**
 * Share of each batch reserved for connections in ERROR. Override with
 * SOCIAL_METRICS_RETRY_SHARE (0-1).
 *
 * Without a reserved lane the cap starves exactly the rows we most need to
 * retest. Ordering by `updatedAt` sends a connection to the back of the queue
 * the moment it is touched — and a *failure* touches it — so a row that failed
 * last night sorts behind every row that has lain dormant for weeks. On
 * 14 Dec the batch filled with 500 long-untouched ACTIVE connections and 103
 * failing ones were never attempted at all; their stored reason was still the
 * one written two days earlier, which reads on the admin page exactly like a
 * fresh diagnosis.
 */
const RETRY_LANE_SHARE = 0.3;
/**
 * Ceiling on one admin-triggered re-sync of failing connections. These go
 * through the same queue and rate limiter as the cron, so this only bounds how
 * much work a single click can create.
 */
const MAX_RESYNC_BATCH = 1000;
/** Refresh a long-lived token when it is within this window of expiring. */
const TOKEN_REFRESH_THRESHOLD_MS = 7 * 24 * 60 * 60_000;
/**
 * Meta refuses to refresh a long-lived token until it is 24h old, so a
 * connection younger than this is left alone rather than burning a call that
 * cannot succeed.
 */
const MIN_TOKEN_AGE_MS = 24 * 60 * 60_000;

/**
 * The creator fields the admin connection row is built from. Shared by the
 * list and the single-creator lookup so the two can never diverge in what
 * they report.
 */
const ADMIN_CONNECTION_SELECT = {
  id: true,
  displayName: true,
  contactEmail: true,
  completeProfile: true,
  isListed: true,
  user: { select: { email: true, phone: true } },
  creatorApproval: { select: { status: true } },
  socialConnections: {
    where: { platform: SocialPlatform.INSTAGRAM },
    select: {
      status: true,
      username: true,
      followersCount: true,
      connectedAt: true,
      tokenExpiresAt: true,
      lastSyncedAt: true,
      lastSyncStatus: true,
      lastSyncError: true,
      lastSyncErrorCode: true,
      lastSyncErrorSubcode: true,
      // Last time anything was WRITTEN to this row, which is the closest
      // thing we have to "last attempted": a failed sync updates the row but
      // deliberately leaves lastSyncedAt pointing at the last success. Without
      // it the admin page cannot tell a reason written minutes ago from one
      // written days ago, and both read as current.
      updatedAt: true,
    },
    take: 1,
  },
} satisfies Prisma.CreatorProfileSelect;

type AdminConnectionRow = Prisma.CreatorProfileGetPayload<{
  select: typeof ADMIN_CONNECTION_SELECT;
}>;

function toAdminConnectionRow(
  row: AdminConnectionRow,
  now: Date,
): AdminInstagramConnectionDto {
  const conn = row.socialConnections[0];
  return {
    creatorProfileId: row.id,
    displayName: row.displayName,
    email: row.user?.email ?? row.contactEmail ?? undefined,
    phone: row.user?.phone ?? undefined,
    username: conn?.username ?? undefined,
    status: conn?.status,
    reason: describeInstagramConnection({
      status: conn?.status ?? null,
      lastSyncError: conn?.lastSyncError,
      lastSyncErrorCode: conn?.lastSyncErrorCode,
      lastSyncErrorSubcode: conn?.lastSyncErrorSubcode,
      tokenExpiresAt: conn?.tokenExpiresAt,
      now,
    }),
    lastSyncError: conn?.lastSyncError ?? undefined,
    lastSyncErrorCode: conn?.lastSyncErrorCode ?? undefined,
    lastSyncStatus: conn?.lastSyncStatus ?? undefined,
    connectedAt: conn?.connectedAt?.toISOString(),
    tokenExpiresAt: conn?.tokenExpiresAt?.toISOString(),
    daysUntilExpiry: conn?.tokenExpiresAt
      ? Math.round((conn.tokenExpiresAt.getTime() - now.getTime()) / 86_400_000)
      : undefined,
    lastSyncedAt: conn?.lastSyncedAt?.toISOString(),
    lastAttemptedAt: conn?.updatedAt?.toISOString(),
    followersCount: conn?.followersCount ?? undefined,
    completeProfile: row.completeProfile,
    isListed: row.isListed,
    approvalStatus: row.creatorApproval?.status,
  };
}

interface DemographicRecord {
  [key: string]: number;
}

/** What one token-refresh sweep did, for the cron log and the admin page. */
export interface TokenRefreshRunResult {
  at: Date;
  /** Connections the sweep selected as due. */
  due: number;
  refreshed: number;
  failed: number;
  /** Set when the sweep declined to run at all (missing configuration). */
  skippedReason?: string;
  trigger: 'cron' | 'manual';
}

@Injectable()
export class SocialConnectionsService {
  private readonly logger = new Logger(SocialConnectionsService.name);

  /**
   * The last sweep THIS PROCESS ran. In memory on purpose: it exists so an
   * admin can see the cron is alive without reading container logs, and a
   * restart clearing it is honest — this process has not run one yet. The
   * durable record is the log line each run writes.
   */
  private lastTokenRefreshRun?: TokenRefreshRunResult;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly instagram: InstagramClient,
    private readonly events: NotificationEventsService,
  ) {}

  /** The last token-refresh sweep this process ran, if any. */
  getLastTokenRefreshRun(): TokenRefreshRunResult | undefined {
    return this.lastTokenRefreshRun;
  }

  // ---------------------------------------------------------------------------
  // Config
  // ---------------------------------------------------------------------------

  private encKey(): string {
    const key = this.config.get<string>('SOCIAL_TOKEN_ENC_KEY');
    if (!key) {
      throw new ServiceUnavailableException(
        'Social connections are not configured (missing SOCIAL_TOKEN_ENC_KEY).',
      );
    }
    return key;
  }

  private assertInstagramConfigured(): void {
    if (!this.instagram.isConfigured()) {
      throw new ServiceUnavailableException(
        'Instagram connection is not configured on the server.',
      );
    }
    this.encKey();
  }

  // ---------------------------------------------------------------------------
  // OAuth connect / callback
  // ---------------------------------------------------------------------------

  /** Build the Instagram authorize URL + the state nonce to store in a cookie. */
  async buildInstagramConnectUrl(
    userId: string,
  ): Promise<{ url: string; nonce: string }> {
    this.assertInstagramConfigured();
    const creator = await this.resolveCreatorProfileId(userId);
    const { state, nonce } = signState(
      { cpid: creator, uid: userId },
      this.encKey(),
    );
    return { url: this.instagram.getAuthUrl(state), nonce };
  }

  /**
   * Handle the OAuth callback: verify the signed state, exchange the code, and
   * upsert the connection. Returns the connection id so the caller can enqueue
   * an initial sync.
   *
   * CSRF protection is the HMAC-signed, time-bound `state` itself: it is
   * unforgeable and carries the initiating user/profile + a nonce with a 10-min
   * freshness window (see `verifyState`). The `ig_oauth_state` cookie is only a
   * best-effort second factor — it cannot survive the app→api subdomain hop
   * (the cookie is set on the app origin, the callback lands on the api origin)
   * nor the Instagram in-app browser (webviews routinely drop/partition
   * cookies across the redirect). So we require it to MATCH only when it is
   * actually present, and otherwise trust the verified state.
   */
  async handleInstagramCallback(
    code: string,
    state: string,
    cookieNonce: string | undefined,
  ): Promise<{ connectionId: string }> {
    this.assertInstagramConfigured();

    const payload = verifyState(state, this.encKey());
    if (cookieNonce && cookieNonce !== payload.nonce) {
      throw new BadRequestException('Invalid OAuth state');
    }

    // Confirm the creator still exists / belongs to the user.
    const creator = await this.prisma.creatorProfile.findFirst({
      where: { id: payload.cpid, userId: payload.uid },
      select: { id: true },
    });
    if (!creator) {
      throw new NotFoundException('Creator profile not found');
    }

    const token = await this.instagram.exchangeCode(code);
    const account = await this.instagram.fetchAccount(token.accessToken);
    const encrypted = encryptSecret(token.accessToken, this.encKey());

    const alreadyLinked = await this.prisma.socialConnection.findUnique({
      where: {
        platform_providerAccountId: {
          platform: SocialPlatform.INSTAGRAM,
          providerAccountId: account.userId,
        },
      },
      select: { creatorProfileId: true },
    });
    if (alreadyLinked && alreadyLinked.creatorProfileId !== creator.id) {
      throw new InstagramAccountAlreadyLinkedError();
    }

    // The Instagram connection is the source of truth for the creator's public
    // Instagram handle: upsert the connection and mirror the URL onto the
    // CreatorProfile in one transaction so they never drift.
    try {
      const connectionId = await this.prisma.$transaction(async (tx) => {
        const connection = await tx.socialConnection.upsert({
          where: {
            creatorProfileId_platform: {
              creatorProfileId: creator.id,
              platform: SocialPlatform.INSTAGRAM,
            },
          },
          create: {
            creatorProfileId: creator.id,
            platform: SocialPlatform.INSTAGRAM,
            providerAccountId: account.userId,
            username: account.username,
            accountType: account.accountType,
            accessToken: encrypted,
            tokenExpiresAt: token.expiresAt,
            scopes: token.scopes,
            status: SocialConnectionStatus.ACTIVE,
            followersCount: account.followersCount,
            mediaCount: account.mediaCount,
            connectedAt: new Date(),
          },
          update: {
            providerAccountId: account.userId,
            username: account.username,
            accountType: account.accountType,
            accessToken: encrypted,
            tokenExpiresAt: token.expiresAt,
            scopes: token.scopes,
            status: SocialConnectionStatus.ACTIVE,
            followersCount: account.followersCount,
            mediaCount: account.mediaCount,
            lastSyncError: null,
            lastSyncErrorCode: null,
            lastSyncErrorSubcode: null,
            connectedAt: new Date(),
          },
          select: { id: true },
        });

        const igUrl = instagramUrlFromUsername(account.username);
        if (igUrl) {
          await tx.creatorProfile.update({
            where: { id: creator.id },
            data: { instagramUrl: igUrl },
          });
        }

        return connection.id;
      });

      return { connectionId };
    } catch (err) {
      if (isProviderAccountTakenError(err)) {
        throw new InstagramAccountAlreadyLinkedError();
      }
      throw err;
    }
  }

  async disconnect(userId: string, platform: SocialPlatform): Promise<void> {
    const creatorId = await this.resolveCreatorProfileId(userId);
    // Cascade removes snapshots. Tokens are destroyed with the row. The IG link
    // is owned by the connection, so clear the mirrored URL when it goes away.
    await this.prisma.$transaction(async (tx) => {
      await tx.socialConnection.deleteMany({
        where: { creatorProfileId: creatorId, platform },
      });
      if (platform === SocialPlatform.INSTAGRAM) {
        await tx.creatorProfile.update({
          where: { id: creatorId },
          data: { instagramUrl: null },
        });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Read: connections + derived audience
  // ---------------------------------------------------------------------------

  async getConnectionsForUser(userId: string): Promise<SocialConnectionDto[]> {
    const creatorId = await this.resolveCreatorProfileId(userId);
    const connections = await this.prisma.socialConnection.findMany({
      where: { creatorProfileId: creatorId },
      orderBy: { platform: 'asc' },
      include: { audience: true },
    });

    return connections.map((conn) => ({
      platform: conn.platform,
      status: conn.status,
      username: conn.username ?? undefined,
      accountType: conn.accountType ?? undefined,
      followersCount: conn.followersCount ?? undefined,
      mediaCount: conn.mediaCount ?? undefined,
      reach30d: conn.reach30d ?? undefined,
      views30d: conn.views30d ?? undefined,
      profileViews30d: conn.profileViews30d ?? undefined,
      connectedAt: conn.connectedAt.toISOString(),
      lastSyncedAt: conn.lastSyncedAt?.toISOString(),
      lastSyncStatus: conn.lastSyncStatus ?? undefined,
      audience: conn.audience
        ? this.buildAudienceDto(conn.audience)
        : undefined,
    }));
  }

  private buildAudienceDto(audience: {
    snapshotDate: Date;
    followerCount: number | null;
    ageBreakdown: Prisma.JsonValue;
    genderBreakdown: Prisma.JsonValue;
    cityBreakdown: Prisma.JsonValue;
    countryBreakdown: Prisma.JsonValue;
  }): SocialAudienceDto {
    return {
      snapshotDate: audience.snapshotDate.toISOString().slice(0, 10),
      followerCount: audience.followerCount ?? undefined,
      ageRanges: topBuckets(audience.ageBreakdown, 10),
      gender: topBuckets(audience.genderBreakdown, 5),
      topCities: topBuckets(audience.cityBreakdown, 5),
      topCountries: topBuckets(audience.countryBreakdown, 5),
    };
  }

  // ---------------------------------------------------------------------------
  // Public read: Instagram insights for a creator's public profile / drawer
  // ---------------------------------------------------------------------------

  /**
   * Aggregate, read-only Instagram insights for any creator by id — powers the
   * public profile "Audience" section and the browse drawer. Exposes follower/
   * reach/profile-view totals and demographic breakdowns only; never tokens or
   * per-day rows. Returns `{ connected: false }` when there is no active link.
   */
  async getPublicInstagramInsights(
    creatorProfileId: string,
  ): Promise<PublicInstagramInsightsDto> {
    const empty: PublicInstagramInsightsDto = {
      connected: false,
      ageRanges: [],
      gender: [],
      topCities: [],
      topCountries: [],
    };

    const conn = await this.prisma.socialConnection.findUnique({
      where: {
        creatorProfileId_platform: {
          creatorProfileId,
          platform: SocialPlatform.INSTAGRAM,
        },
      },
      include: { audience: true },
    });
    if (!conn || conn.status !== SocialConnectionStatus.ACTIVE) return empty;

    const derived = conn.audience ? this.buildAudienceDto(conn.audience) : null;

    return {
      connected: true,
      username: conn.username ?? undefined,
      followers: conn.followersCount ?? undefined,
      reach: conn.reach30d ?? undefined,
      profileViews: conn.profileViews30d ?? undefined,
      snapshotDate: derived?.snapshotDate,
      ageRanges: derived?.ageRanges ?? [],
      gender: derived?.gender ?? [],
      topCities: derived?.topCities ?? [],
      topCountries: derived?.topCountries ?? [],
    };
  }

  /**
   * On-demand refresh: run the sync inline (bypassing the queue) and return the
   * freshly-aggregated public insights. Used by the "Refresh insights" actions
   * in the creator profile and the admin review drawer, so the caller gets an
   * immediate result instead of waiting for the daily cron.
   */
  async refreshInstagramForCreator(
    creatorProfileId: string,
  ): Promise<PublicInstagramInsightsDto> {
    const conn = await this.prisma.socialConnection.findUnique({
      where: {
        creatorProfileId_platform: {
          creatorProfileId,
          platform: SocialPlatform.INSTAGRAM,
        },
      },
      select: { id: true, status: true },
    });
    if (conn && conn.status !== SocialConnectionStatus.REVOKED) {
      // syncConnection records its own failures and normally never throws —
      // except when Graph rate-limited the request, which it rethrows so a
      // BullMQ worker can retry with backoff. This caller is outside the
      // queue (an on-demand "Refresh insights" click), so there is no
      // worker to retry it: just fall through and return whatever insights
      // are already on file instead of failing the request.
      await this.syncConnection(conn.id).catch((err) => {
        this.logger.warn(
          `social sync: on-demand refresh for ${conn.id} did not complete: ${(err as Error)?.message}`,
        );
      });
    }
    return this.getPublicInstagramInsights(creatorProfileId);
  }

  /** On-demand refresh for the authenticated creator's own Instagram. */
  async refreshInstagramForUser(
    userId: string,
  ): Promise<PublicInstagramInsightsDto> {
    const creatorId = await this.resolveCreatorProfileId(userId);
    return this.refreshInstagramForCreator(creatorId);
  }

  // ---------------------------------------------------------------------------
  // Sync (called by the BullMQ worker / inline fallback / poller)
  // ---------------------------------------------------------------------------

  /** Fetch + upsert metrics and demographics for one connection. */
  async syncConnection(connectionId: string): Promise<void> {
    const conn = await this.prisma.socialConnection.findUnique({
      where: { id: connectionId },
    });
    // These early returns previously exited silently — so a job could run to
    // completion making zero Instagram calls with nothing in the logs. Log them.
    if (!conn) {
      this.logger.warn(
        `social sync: connection ${connectionId} not found — nothing to sync (deleted/disconnected since the job was queued?)`,
      );
      return;
    }
    if (conn.platform !== SocialPlatform.INSTAGRAM) {
      this.logger.debug(
        `social sync: ${conn.platform} not implemented yet (connection ${connectionId})`,
      );
      return;
    }
    if (conn.status === SocialConnectionStatus.REVOKED) {
      this.logger.log(
        `social sync: connection ${connectionId} is REVOKED — skipping (reconnect required)`,
      );
      return;
    }

    try {
      this.logger.log(`social sync ${connectionId}: ensuring token`);
      const token = await this.ensureFreshInstagramToken(conn);
      this.logger.log(`social sync ${connectionId}: fetching account`);
      const account = await this.instagram.fetchAccount(token);
      this.logger.log(`social sync ${connectionId}: fetching totals`);
      const totals = await this.instagram.fetch30DayTotals(
        token,
        METRICS_WINDOW_DAYS,
      );
      this.logger.log(`social sync ${connectionId}: fetching demographics`);
      const demographics = await this.instagram.fetchDemographics(token);
      this.logger.log(`social sync ${connectionId}: persisting`);

      await this.prisma.socialConnection.update({
        where: { id: conn.id },
        data: {
          username: account.username,
          accountType: account.accountType,
          followersCount: account.followersCount,
          mediaCount: account.mediaCount,
          reach30d: totals.reach,
          views30d: totals.views,
          profileViews30d: totals.profileViews,
          metricsUpdatedAt: new Date(),
          status: SocialConnectionStatus.ACTIVE,
          lastSyncedAt: new Date(),
          lastSyncStatus: 'ok',
          lastSyncError: null,
          lastSyncErrorCode: null,
          lastSyncErrorSubcode: null,
        },
      });

      // Demographics: one row per connection, overwritten each sync.
      await this.prisma.socialAudienceSnapshot.upsert({
        where: { connectionId: conn.id },
        create: {
          connectionId: conn.id,
          creatorProfileId: conn.creatorProfileId,
          platform: SocialPlatform.INSTAGRAM,
          snapshotDate: dateOnly(new Date().toISOString().slice(0, 10)),
          followerCount: account.followersCount,
          ageBreakdown: toJson(demographics.age),
          genderBreakdown: toJson(demographics.gender),
          cityBreakdown: toJson(demographics.city),
          countryBreakdown: toJson(demographics.country),
          raw: toJson(demographics.raw),
          collectedAt: new Date(),
        },
        update: {
          snapshotDate: dateOnly(new Date().toISOString().slice(0, 10)),
          followerCount: account.followersCount,
          ageBreakdown: toJson(demographics.age),
          genderBreakdown: toJson(demographics.gender),
          cityBreakdown: toJson(demographics.city),
          countryBreakdown: toJson(demographics.country),
          raw: toJson(demographics.raw),
          collectedAt: new Date(),
        },
      });

      // Keep the creator's public Instagram URL in sync if the handle changed.
      const igUrl = instagramUrlFromUsername(account.username);
      if (igUrl) {
        await this.prisma.creatorProfile.update({
          where: { id: conn.creatorProfileId },
          data: { instagramUrl: igUrl },
        });
      }
      const bucketCount = (m: Record<string, number> | null): number =>
        m && typeof m === 'object' ? Object.keys(m).length : 0;
      const ageN = bucketCount(demographics.age);
      const genderN = bucketCount(demographics.gender);
      const cityN = bucketCount(demographics.city);
      const countryN = bucketCount(demographics.country);

      this.logger.log(
        `social sync ok: instagram connection ${conn.id} (@${account.username ?? '?'}) ` +
          `followers=${account.followersCount ?? 'n/a'} reach30d=${totals.reach ?? 'n/a'} ` +
          `views30d=${totals.views ?? 'n/a'} profileViews30d=${totals.profileViews ?? 'n/a'} ` +
          `demographics(age=${ageN},gender=${genderN},city=${cityN},country=${countryN})`,
      );

      // Basic profile fields (followers/username) come from the un-gated Graph
      // fields; reach + audience demographics need the insights permission and
      // an eligible account. When everything but followers is empty, say why so
      // it isn't mistaken for a broken sync.
      if (
        totals.reach == null &&
        ageN === 0 &&
        genderN === 0 &&
        cityN === 0 &&
        countryN === 0
      ) {
        this.logger.warn(
          `social sync ${conn.id}: only basic profile fields returned — reach & audience ` +
            `demographics are empty. Check that the Meta app has ` +
            `instagram_business_manage_insights granted (App Review / Live mode) and that ` +
            `@${account.username ?? '?'} is a Business/Creator account with enough audience data.`,
        );
      }
    } catch (err) {
      // A rate limit is Meta saying "not now", not "this connection is
      // broken" — mark it as such (leaving `status` alone so the 3-day
      // schedule isn't disturbed) and rethrow so the caller can retry with
      // backoff instead of waiting for tomorrow's cron sweep. The queue
      // worker (processConnectionDirect) propagates this into a BullMQ
      // `failed` job, which is what actually triggers the retry; the
      // manual/inline caller (refreshInstagramForCreator) catches it itself.
      if (err instanceof InstagramApiError && err.rateLimited) {
        await this.recordSyncRateLimited(conn, err);
        throw err;
      }
      await this.recordSyncFailure(conn, err);
    }
  }

  private async recordSyncRateLimited(
    conn: SocialConnection,
    err: InstagramApiError,
  ): Promise<void> {
    this.logger.warn(
      `social sync rate-limited: connection ${conn.id}: ${err.message} — will retry with backoff`,
    );
    await this.prisma.socialConnection
      .update({
        where: { id: conn.id },
        data: {
          lastSyncStatus: 'rate_limited',
          lastSyncError: err.message.slice(0, 500),
          lastSyncErrorCode: err.code ?? null,
          lastSyncErrorSubcode: err.subcode ?? null,
        },
      })
      .catch((e) =>
        this.logger.warn(
          `social sync: could not record rate-limit for ${conn.id}: ${(e as Error)?.message}`,
        ),
      );
  }

  private async recordSyncFailure(
    conn: SocialConnection,
    err: unknown,
  ): Promise<void> {
    const message = err instanceof Error ? err.message : String(err);
    const authError = err instanceof InstagramApiError && err.isAuthError;
    this.logger.warn(
      `social sync failed: connection ${conn.id}: ${message}${authError ? ' (auth)' : ''}`,
    );
    await this.prisma.socialConnection.update({
      where: { id: conn.id },
      data: {
        status: authError
          ? SocialConnectionStatus.EXPIRED
          : SocialConnectionStatus.ERROR,
        lastSyncStatus: 'error',
        lastSyncError: message.slice(0, 500),
        // Meta's own numbers, so classifying this later does not depend on
        // the wording of `message`. Null when the failure never reached
        // Graph — a network fault has no Graph code.
        lastSyncErrorCode: graphCode(err),
        lastSyncErrorSubcode: graphSubcode(err),
      },
    });
    if (authError) {
      // Only on the edge INTO expired, so the creator isn't re-emailed on every
      // subsequent failed sync of an already-dead connection.
      this.notifyReconnectIfNewlyExpired(
        conn.status,
        conn.creatorProfileId,
        conn.platform,
      );
    }
  }

  /**
   * Email the creator to reconnect, but only when the connection is crossing
   * into EXPIRED for the first time (previous status was not already EXPIRED).
   * Fire-and-forget — a mail failure must never break the sync path.
   */
  private notifyReconnectIfNewlyExpired(
    previousStatus: SocialConnectionStatus,
    creatorProfileId: string,
    platform: SocialPlatform,
  ): void {
    if (previousStatus === SocialConnectionStatus.EXPIRED) return;
    void this.events.emit('social-connection-expired', {
      entityId: creatorProfileId,
    });
  }

  /** Human-facing name for a platform, e.g. `INSTAGRAM` -> `Instagram`. */
  private providerDisplayName(platform: SocialPlatform): string {
    switch (platform) {
      case SocialPlatform.INSTAGRAM:
        return 'Instagram';
      case SocialPlatform.YOUTUBE:
        return 'YouTube';
      case SocialPlatform.REDDIT:
        return 'Reddit';
      default:
        return 'social account';
    }
  }

  // ---------------------------------------------------------------------------
  // Token maintenance (called by refresh cron + opportunistically on sync)
  // ---------------------------------------------------------------------------

  /**
   * Decrypted, refreshed-if-needed access token for a connection.
   *
   * Public wrapper so the media sync can reuse the same token maintenance as
   * the metrics sync instead of duplicating the refresh/persist dance.
   */
  async getFreshAccessToken(conn: SocialConnection): Promise<string> {
    return this.ensureFreshInstagramToken(conn);
  }

  /**
   * Park a connection in EXPIRED with a reason. Called when Graph reports code
   * 190 (token expired, invalid or revoked — e.g. the creator changed their
   * Instagram/Facebook password), which no retry or in-place refresh can fix:
   * the creator has to reconnect.
   *
   * EXPIRED (not ERROR) is deliberate — ERROR is the retry state, re-enqueued by
   * `listConnectionIdsDueForSync`, so parking a dead token there loops forever.
   * EXPIRED is excluded from that set, so the connection goes quiet until the
   * creator reconnects. Mirrors the metrics-sync path (`recordSyncFailure`),
   * which already maps auth errors to EXPIRED.
   */
  async markConnectionExpired(
    connectionId: string,
    message: string,
  ): Promise<void> {
    // Read the current status/owner first so we can (a) fire the reconnect
    // email only on the edge into EXPIRED, and (b) know which creator to notify.
    const before = await this.prisma.socialConnection
      .findUnique({
        where: { id: connectionId },
        select: { status: true, creatorProfileId: true, platform: true },
      })
      .catch(() => null);

    await this.prisma.socialConnection
      .update({
        where: { id: connectionId },
        data: {
          status: SocialConnectionStatus.EXPIRED,
          lastSyncStatus: 'error',
          lastSyncError: message.slice(0, 500),
          // Handed a message, not the error object, so there is no code to
          // store. Cleared rather than left stale from an earlier failure,
          // which would describe a different cause.
          lastSyncErrorCode: null,
          lastSyncErrorSubcode: null,
        },
      })
      .catch((err) =>
        this.logger.warn(
          `social: could not mark connection ${connectionId} as EXPIRED: ${(err as Error)?.message}`,
        ),
      );

    if (before) {
      this.notifyReconnectIfNewlyExpired(
        before.status,
        before.creatorProfileId,
        before.platform,
      );
    }
  }

  /**
   * Is this connection's token due for a refresh?
   *
   * A null `tokenExpiresAt` means the exchange never reported `expires_in`,
   * NOT that the token lasts forever — it still dies 60 days after it was
   * issued. Treating null as "not due" left those connections untouched until
   * they expired for good, so they are refreshed once they are old enough to
   * be eligible, which also populates the real expiry and self-heals the row.
   */
  private isTokenDueForRefresh(conn: SocialConnection): boolean {
    if (conn.tokenExpiresAt === null) {
      return Date.now() - conn.connectedAt.getTime() >= MIN_TOKEN_AGE_MS;
    }
    return (
      conn.tokenExpiresAt.getTime() - Date.now() < TOKEN_REFRESH_THRESHOLD_MS
    );
  }

  /**
   * Decrypt the token, refreshing + persisting it if it is due.
   *
   * Returns whether a refresh actually happened, so a caller counting them
   * does not report a failure as a success.
   */
  private async refreshInstagramTokenIfDue(
    conn: SocialConnection,
  ): Promise<{ token: string; refreshed: boolean; error?: string }> {
    const current = decryptSecret(conn.accessToken, this.encKey());
    if (!this.isTokenDueForRefresh(conn)) {
      return { token: current, refreshed: false };
    }

    const daysLeft = conn.tokenExpiresAt
      ? Math.round((conn.tokenExpiresAt.getTime() - Date.now()) / 86_400_000)
      : null;

    try {
      const refreshed = await this.instagram.refreshToken(current);
      await this.prisma.socialConnection.update({
        where: { id: conn.id },
        data: {
          accessToken: encryptSecret(refreshed.accessToken, this.encKey()),
          tokenExpiresAt: refreshed.expiresAt,
        },
      });
      this.logger.log(
        `social token refresh: ${conn.id} rotated ` +
          `(was ${daysLeft === null ? 'unknown expiry' : `${daysLeft}d from expiry`}, ` +
          `now ${refreshed.expiresAt?.toISOString() ?? 'unknown'})`,
      );
      return { token: refreshed.accessToken, refreshed: true };
    } catch (err) {
      const message = (err as Error)?.message ?? 'unknown error';
      // Name the deadline, not just the failure. "Refresh failed" reads as
      // transient; "failed and dies in 3 days" is the thing worth acting on.
      this.logger.warn(
        `social token refresh FAILED for ${conn.id} ` +
          `(creator ${conn.creatorProfileId}, ` +
          `${daysLeft === null ? 'expiry unknown' : `${daysLeft}d until it is unrecoverable`}): ` +
          message,
      );
      // Fall back to the existing token for this run. It may still work: a
      // refresh can fail for reasons that do not invalidate the token.
      return { token: current, refreshed: false, error: message };
    }
  }

  /** Decrypt the token, refreshing + persisting it if it is near expiry. */
  private async ensureFreshInstagramToken(
    conn: SocialConnection,
  ): Promise<string> {
    const { token } = await this.refreshInstagramTokenIfDue(conn);
    return token;
  }

  /**
   * Connection ids due for a sync: never synced, last synced more than
   * SYNC_INTERVAL_DAYS ago, or currently in ERROR (retry). Used by the cron so
   * each connection refreshes roughly every 3 days rather than daily.
   *
   * Capped at MAX_SYNC_BATCH and ordered oldest-touched first. The ordering is
   * what stops failures monopolising the batch: `updatedAt` moves on every
   * attempt — recordSyncFailure writes to the row, and @updatedAt bumps it —
   * so a connection that was just tried sorts to the back of the queue and the
   * ones waiting longest come first. A persistently broken connection is still
   * retried, just on a rotation instead of every single night ahead of healthy
   * ones. (Note this is why `lastSyncedAt` cannot be used here: a failure
   * leaves it untouched, pointing at the last *success*, so a row that has
   * failed nightly for a week still looks like it is owed a sync from then.)
   */
  async listConnectionIdsDueForSync(): Promise<string[]> {
    const staleBefore = new Date(
      Date.now() - SYNC_INTERVAL_DAYS * 24 * 60 * 60_000,
    );
    const take = Math.max(
      1,
      Number(this.config.get('SOCIAL_METRICS_MAX_BATCH', MAX_SYNC_BATCH)) ||
        MAX_SYNC_BATCH,
    );
    const share = this.retryLaneShare();
    const retryLane = Math.min(take, Math.floor(take * share));

    // Lane 1 — connections in ERROR, longest since their last attempt first.
    // Bounded, so a large stuck population still cannot take over the batch
    // (the reason the cap exists), but never zero, so one always drains.
    const retrying = retryLane
      ? await this.prisma.socialConnection.findMany({
          where: { status: SocialConnectionStatus.ERROR },
          select: { id: true },
          orderBy: { updatedAt: 'asc' },
          take: retryLane,
        })
      : [];

    // Lane 2 — healthy connections whose metrics have gone stale, filling
    // whatever the retry lane did not use. The two lanes select on mutually
    // exclusive statuses, so they cannot return the same connection twice.
    const refreshing = await this.prisma.socialConnection.findMany({
      where: {
        status: SocialConnectionStatus.ACTIVE,
        OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lte: staleBefore } }],
      },
      select: { id: true },
      orderBy: { updatedAt: 'asc' },
      take: take - retrying.length,
    });

    return [...retrying, ...refreshing].map((r) => r.id);
  }

  /**
   * Ids of every Instagram connection currently in ERROR, longest since its
   * last attempt first — the admin "re-sync failing connections" action.
   *
   * Separate from listConnectionIdsDueForSync's retry lane on purpose: that
   * lane is deliberately a minority of a nightly batch so stuck connections
   * cannot crowd out healthy ones. This is someone asking for all of them, now,
   * so it takes the whole set (bounded) rather than a share of it.
   */
  async listFailingConnectionIds(limit = MAX_RESYNC_BATCH): Promise<string[]> {
    const take = Math.max(1, Math.min(limit, MAX_RESYNC_BATCH));
    const rows = await this.prisma.socialConnection.findMany({
      where: {
        platform: SocialPlatform.INSTAGRAM,
        status: SocialConnectionStatus.ERROR,
      },
      select: { id: true },
      orderBy: { updatedAt: 'asc' },
      take,
    });
    return rows.map((r) => r.id);
  }

  /** Fraction of a sync batch reserved for ERROR rows, clamped to 0-1. */
  private retryLaneShare(): number {
    const raw = Number(
      this.config.get('SOCIAL_METRICS_RETRY_SHARE', RETRY_LANE_SHARE),
    );
    if (!Number.isFinite(raw) || raw < 0) return RETRY_LANE_SHARE;
    return Math.min(1, raw);
  }

  /**
   * Refresh tokens nearing expiry. Called by the nightly cron and by the
   * admin "Run refresh now" button, which is the only way to prove the sweep
   * works without waiting for 03:00 UTC.
   */
  async refreshExpiringTokens(
    trigger: 'cron' | 'manual' = 'cron',
  ): Promise<TokenRefreshRunResult> {
    const started = Date.now();
    const record = (result: Omit<TokenRefreshRunResult, 'at' | 'trigger'>) => {
      const run: TokenRefreshRunResult = { ...result, at: new Date(), trigger };
      this.lastTokenRefreshRun = run;
      return run;
    };
    // Loud, not silent. This used to return 0 with no log, which is
    // indistinguishable from "nothing was due" — so a deployment missing
    // either of these would quietly never refresh a token until every
    // connection had expired past recovery.
    if (!this.instagram.isConfigured()) {
      this.logger.warn(
        'social token refresh skipped: Instagram app credentials are not ' +
          'configured (INSTAGRAM_CLIENT_ID / _SECRET / _CALLBACK_URL). ' +
          'Long-lived tokens expire 60 days after issue and cannot be ' +
          'recovered afterwards.',
      );
      return record({
        due: 0,
        refreshed: 0,
        failed: 0,
        skippedReason:
          'Instagram app credentials are not configured ' +
          '(INSTAGRAM_CLIENT_ID / _SECRET / _CALLBACK_URL).',
      });
    }
    if (!this.config.get('SOCIAL_TOKEN_ENC_KEY')) {
      this.logger.warn(
        'social token refresh skipped: SOCIAL_TOKEN_ENC_KEY is not set, so ' +
          'stored tokens cannot be decrypted. Long-lived tokens expire 60 ' +
          'days after issue and cannot be recovered afterwards.',
      );
      return record({
        due: 0,
        refreshed: 0,
        failed: 0,
        skippedReason:
          'SOCIAL_TOKEN_ENC_KEY is not set, so stored tokens cannot be ' +
          'decrypted.',
      });
    }

    const threshold = new Date(Date.now() + TOKEN_REFRESH_THRESHOLD_MS);
    const oldEnough = new Date(Date.now() - MIN_TOKEN_AGE_MS);
    const due = await this.prisma.socialConnection.findMany({
      where: {
        platform: SocialPlatform.INSTAGRAM,
        // ERROR as well as ACTIVE. ERROR means repeated SYNC failures — a
        // rate limit, a 5xx, a bad media payload — none of which invalidate
        // the token. Excluding it turned a transient sync fault into a dead
        // connection 60 days later. EXPIRED and REVOKED stay out: those are
        // genuinely finished and only a reconnect fixes them.
        status: {
          in: [SocialConnectionStatus.ACTIVE, SocialConnectionStatus.ERROR],
        },
        OR: [
          { tokenExpiresAt: { lte: threshold } },
          // Unknown expiry. Never swept before, so these died at 60 days.
          { tokenExpiresAt: null, connectedAt: { lte: oldEnough } },
        ],
      },
    });

    // Say what the sweep found before it starts working, so "ran and found
    // nothing" is distinguishable in the logs from "never ran".
    this.logger.log(
      `social token refresh (${trigger}): ${due.length} connection(s) due ` +
        `within ${TOKEN_REFRESH_THRESHOLD_MS / 86_400_000}d of expiry`,
    );
    if (due.length === 0) {
      return record({ due: 0, refreshed: 0, failed: 0 });
    }

    let refreshed = 0;
    let failed = 0;
    for (const conn of due) {
      const result = await this.refreshInstagramTokenIfDue(conn);
      if (result.refreshed) refreshed++;
      else failed++;
    }
    if (failed > 0) {
      this.logger.warn(
        `social token refresh: ${failed} of ${due.length} due connection(s) ` +
          'could not be refreshed. Each one is 60 days from issue before it ' +
          'is unrecoverable.',
      );
    }
    this.logger.log(
      `social token refresh (${trigger}) finished in ${Date.now() - started}ms: ` +
        `${refreshed} refreshed, ${failed} failed, ${due.length} due`,
    );
    return record({ due: due.length, refreshed, failed });
  }

  // ---------------------------------------------------------------------------
  // Admin: connection health
  // ---------------------------------------------------------------------------

  /**
   * Fleet-wide Instagram token health.
   *
   * Exists because the refresh machinery is invisible in production: the cron
   * returns early and silently when SOCIAL_METRICS_SYNC_ENABLED is false, and
   * a deployment missing INSTAGRAM_CLIENT_ID looks exactly like one with
   * nothing due. Both put every connection on a 60-day fuse, so this reports
   * configuration alongside the counts rather than making an admin infer it.
   */
  async getInstagramTokenHealth(): Promise<InstagramTokenHealthDto> {
    const now = new Date();
    const threshold = new Date(now.getTime() + TOKEN_REFRESH_THRESHOLD_MS);
    const live = {
      in: [SocialConnectionStatus.ACTIVE, SocialConnectionStatus.ERROR],
    };

    const [
      grouped,
      dueForRefresh,
      unknownExpiry,
      alreadyLapsed,
      soonest,
      affected,
    ] = await Promise.all([
      this.prisma.socialConnection.groupBy({
        by: ['status'],
        where: { platform: SocialPlatform.INSTAGRAM },
        _count: { _all: true },
      }),
      this.prisma.socialConnection.count({
        where: {
          platform: SocialPlatform.INSTAGRAM,
          status: live,
          tokenExpiresAt: { gt: now, lte: threshold },
        },
      }),
      this.prisma.socialConnection.count({
        where: {
          platform: SocialPlatform.INSTAGRAM,
          status: live,
          tokenExpiresAt: null,
        },
      }),
      this.prisma.socialConnection.count({
        where: {
          platform: SocialPlatform.INSTAGRAM,
          status: live,
          tokenExpiresAt: { lte: now },
        },
      }),
      this.prisma.socialConnection.findFirst({
        where: {
          platform: SocialPlatform.INSTAGRAM,
          status: live,
          tokenExpiresAt: { not: null },
        },
        orderBy: { tokenExpiresAt: 'asc' },
        select: { tokenExpiresAt: true },
      }),
      // The ones that actually cost something: a creator brands can see, or
      // one queued for review, whose Instagram is not answering.
      this.prisma.creatorProfile.count({
        where: {
          AND: [
            { OR: [{ isListed: true }, { completeProfile: true }] },
            {
              OR: [
                {
                  socialConnections: {
                    some: {
                      platform: SocialPlatform.INSTAGRAM,
                      status: { not: SocialConnectionStatus.ACTIVE },
                    },
                  },
                },
                // A disconnect deletes the row outright, so "no Instagram at
                // all" is the same failure seen one step later.
                {
                  socialConnections: {
                    none: { platform: SocialPlatform.INSTAGRAM },
                  },
                },
              ],
            },
          ],
        },
      }),
    ]);

    const byStatus = grouped.map((row) => ({
      status: row.status,
      count: row._count._all,
    }));
    const lastRun = this.lastTokenRefreshRun;

    return {
      refreshConfigured:
        this.instagram.isConfigured() &&
        Boolean(this.config.get('SOCIAL_TOKEN_ENC_KEY')),
      cronEnabled:
        this.config.get<string>('SOCIAL_METRICS_SYNC_ENABLED') !== 'false',
      byStatus,
      total: byStatus.reduce((sum, row) => sum + row.count, 0),
      dueForRefresh,
      unknownExpiry,
      alreadyLapsed,
      soonestExpiry: soonest?.tokenExpiresAt?.toISOString(),
      affectedListedOrComplete: affected,
      lastRun: lastRun
        ? {
            at: lastRun.at.toISOString(),
            due: lastRun.due,
            refreshed: lastRun.refreshed,
            failed: lastRun.failed,
            skippedReason: lastRun.skippedReason,
            trigger: lastRun.trigger,
          }
        : undefined,
    };
  }

  /**
   * Per-creator Instagram connection rows for the admin page.
   *
   * `problemsOnly` is the default view: a healthy connection needs no admin
   * attention, and listing every creator buries the handful that do. Creators
   * with no connection row at all are included only when asked for, because
   * on a profile-first signup most of them are simply mid-onboarding.
   */
  async listInstagramConnectionsForAdmin(options: {
    problemsOnly?: boolean;
    includeNeverConnected?: boolean;
    search?: string;
    limit?: number;
  }): Promise<AdminInstagramConnectionListDto> {
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    const search = options.search?.trim();
    const problemsOnly = options.problemsOnly !== false;

    const connectionFilter = problemsOnly
      ? { status: { not: SocialConnectionStatus.ACTIVE } }
      : {};

    const hasMatchingConnection: Prisma.CreatorProfileWhereInput = {
      socialConnections: {
        some: { platform: SocialPlatform.INSTAGRAM, ...connectionFilter },
      },
    };

    // Two independent conditions, each of which is itself an OR, composed
    // through AND rather than spread into one object literal: two `OR` keys
    // in one literal leave only the last, which silently dropped the search
    // whenever `includeNeverConnected` was on.
    const clauses: Prisma.CreatorProfileWhereInput[] = [];

    if (search) {
      clauses.push({
        OR: [
          { displayName: { contains: search, mode: 'insensitive' } },
          { contactEmail: { contains: search, mode: 'insensitive' } },
          {
            socialConnections: {
              some: {
                platform: SocialPlatform.INSTAGRAM,
                username: { contains: search, mode: 'insensitive' },
              },
            },
          },
        ],
      });
    }

    clauses.push(
      options.includeNeverConnected
        ? {
            OR: [
              hasMatchingConnection,
              // Only creators who got far enough that a missing Instagram is
              // a problem rather than an unfinished onboarding step.
              {
                socialConnections: {
                  none: { platform: SocialPlatform.INSTAGRAM },
                },
                OR: [{ completeProfile: true }, { isListed: true }],
              },
            ],
          }
        : hasMatchingConnection,
    );

    const where: Prisma.CreatorProfileWhereInput = { AND: clauses };

    const [rows, total] = await Promise.all([
      this.prisma.creatorProfile.findMany({
        where,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        select: ADMIN_CONNECTION_SELECT,
      }),
      this.prisma.creatorProfile.count({ where }),
    ]);

    const now = new Date();
    const connections = rows.map((row) => toAdminConnectionRow(row, now));

    return { connections, total };
  }

  /**
   * One creator's Instagram connection, for the admin review drawer.
   *
   * Deliberately NOT folded into `getPublicInstagramInsights`: that endpoint
   * is unauthenticated and feeds public creator pages, so the reason and
   * Instagram's raw error — which say something about the creator's own
   * account — must not travel on it.
   */
  async getInstagramConnectionForAdmin(
    creatorProfileId: string,
  ): Promise<AdminInstagramConnectionDto | null> {
    const row = await this.prisma.creatorProfile.findUnique({
      where: { id: creatorProfileId },
      select: ADMIN_CONNECTION_SELECT,
    });
    if (!row) return null;
    return toAdminConnectionRow(row, new Date());
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async resolveCreatorProfileId(userId: string): Promise<string> {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile?.id) {
      throw new BadRequestException(
        'Creator profile not found. Finish creator profile setup first.',
      );
    }
    return profile.id;
  }
}

/** Thrown when this IG account is already linked to a different creator. */
export class InstagramAccountAlreadyLinkedError extends ConflictException {
  constructor() {
    super(
      'This Instagram account is already connected to another creator on GoCollab.',
    );
  }
}

function isProviderAccountTakenError(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (err.code !== 'P2002') return false;
  const target = err.meta?.target;
  if (Array.isArray(target)) {
    return target.includes('platform') && target.includes('providerAccountId');
  }
  return String(target ?? '').includes('providerAccountId');
}

function dateOnly(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

/** Canonical public Instagram profile URL from a handle. Null when unknown. */
function instagramUrlFromUsername(username: string | null): string | null {
  const handle = username?.trim().replace(/^@/, '');
  return handle ? `https://instagram.com/${handle}` : null;
}

function toJson(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (value == null) return Prisma.JsonNull;
  return value as Prisma.InputJsonValue;
}

/** Rank a stored breakdown map into the top-N buckets with population share. */
function topBuckets(
  raw: Prisma.JsonValue,
  limit: number,
): DemographicBucketDto[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const map = raw as DemographicRecord;
  const entries = Object.entries(map).filter(
    ([, v]) => typeof v === 'number' && Number.isFinite(v),
  );
  if (!entries.length) return [];
  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  return entries
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, value]) => ({
      key,
      value,
      share: total > 0 ? Number((value / total).toFixed(4)) : undefined,
    }));
}
