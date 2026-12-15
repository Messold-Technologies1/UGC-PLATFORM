import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { SocialPlatform } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import {
  InstagramAccountAlreadyLinkedError,
  SocialConnectionsService,
} from './social-connections.service';
import { SocialMetricsQueueService } from './social-metrics-queue.service';
import {
  PublicInstagramInsightsDto,
  SocialConnectionsResponseDto,
  SocialConnectUrlResponseDto,
} from './dto/social-connection-response.dto';
import {
  InstagramMediaPageDto,
  InstagramMediaStatusDto,
  ListInstagramMediaQueryDto,
} from './dto/instagram-media-response.dto';
import {
  AdminInstagramConnectionDto,
  AdminInstagramConnectionListDto,
  InstagramResyncRunDto,
  InstagramTokenHealthDto,
  InstagramTokenRefreshRunDto,
} from './dto/admin-social-health.dto';
import { ListAdminInstagramConnectionsQueryDto } from './dto/list-admin-instagram-connections.dto';
import { InstagramMediaService } from './instagram-media.service';
import {
  IG_SYNC_PRIORITY,
  InstagramMediaQueueService,
} from './instagram-media-queue.service';
import { singleQueryString } from '../common/http/query-value.util';

const IG_STATE_COOKIE = 'ig_oauth_state';
/** Where to send the creator after the callback (see sanitizeReturnPath). */
const IG_RETURN_COOKIE = 'ig_oauth_return';

/**
 * Accept only a root-relative path on our own site.
 *
 * Anything with a scheme, a protocol-relative `//host` prefix, or a backslash
 * (which some browsers normalise to `/`) is discarded, so neither a caller nor
 * a tampered cookie can redirect the creator off-site after connecting.
 */
export function sanitizeReturnPath(raw: unknown): string | null {
  // `raw` comes straight off the query string, so under the extended parser
  // it can be an object or an array, not just the string it is typed as at
  // the call site.
  const value = singleQueryString(raw)?.trim();
  if (!value) return null;
  if (!value.startsWith('/')) return null;
  if (value.startsWith('//')) return null;
  if (value.includes('\\')) return null;
  if (/^\/+\s*[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  return value;
}
const isProduction = process.env.NODE_ENV === 'production';
// Optional shared parent domain (e.g. ".gocollab.io") so the CSRF cookie set on
// the app origin still rides along to the api origin when they are different
// subdomains. Leave unset for same-origin/local dev (host-only cookie). The
// callback trusts the signed state regardless, so this only restores the
// best-effort cookie check in normal (non-in-app) browsers.
const IG_STATE_COOKIE_DOMAIN =
  process.env.IG_OAUTH_STATE_COOKIE_DOMAIN?.trim() || undefined;

function stateCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/api/social',
    maxAge: 10 * 60 * 1000,
    ...(IG_STATE_COOKIE_DOMAIN ? { domain: IG_STATE_COOKIE_DOMAIN } : {}),
  };
}

function readCookie(req: Request, name: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' ? value : undefined;
}

@ApiTags('Social Connections')
@Controller('social')
export class SocialConnectionsController {
  private readonly logger = new Logger(SocialConnectionsController.name);

  constructor(
    private readonly service: SocialConnectionsService,
    private readonly queue: SocialMetricsQueueService,
    private readonly config: ConfigService,
    private readonly media: InstagramMediaService,
    private readonly mediaQueue: InstagramMediaQueueService,
  ) {}

  @Get('connections')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "List the current creator's connected social accounts + metrics",
  })
  @ApiOkResponse({ type: SocialConnectionsResponseDto })
  async list(
    @Req() req: Request & { user: { id: string } },
  ): Promise<SocialConnectionsResponseDto> {
    const connections = await this.service.getConnectionsForUser(req.user.id);
    return { connections };
  }

  @Get('instagram/media')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: "One page of the creator's cached reels",
    description:
      'Served entirely from our cache — this never calls the Graph API. A cold ' +
      'cache (or one aged past its TTL) responds with status=syncing, returns ' +
      'whatever is cached, and enqueues one batch in the background. A ' +
      'populated, fresh cache enqueues nothing: extending it past the first ' +
      'batch is an explicit act (`media/load-more`).',
  })
  @ApiOkResponse({ type: InstagramMediaPageDto })
  async listInstagramMedia(
    @Req() req: Request & { user: { id: string } },
    @Query() query: ListInstagramMediaQueryDto,
  ): Promise<InstagramMediaPageDto> {
    const page = await this.media.getGalleryPage(req.user.id, {
      cursor: query.cursor,
      limit: query.limit,
    });

    // Only the first page can trigger a sync, and only when the cache is cold
    // or has aged out — a populated, fresh cache reads 'ready' and enqueues
    // nothing, so opening the picker is free however many reels it holds.
    // `auto` establishes the paging frontier on a first sync and refreshes the
    // top of the account after that.
    if (page.status === 'syncing' && !query.cursor) {
      const connection = await this.media.findConnectionForUser(req.user.id);
      if (connection) {
        void this.mediaQueue.enqueue(connection.id, {
          priority: IG_SYNC_PRIORITY.interactive,
          mode: 'auto',
        });
      }
    }
    return page as InstagramMediaPageDto;
  }

  @Get('instagram/media/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Sync progress for the reel cache',
    description: 'Polling target while the gallery shows its loading state.',
  })
  @ApiOkResponse({ type: InstagramMediaStatusDto })
  async instagramMediaStatus(
    @Req() req: Request & { user: { id: string } },
  ): Promise<InstagramMediaStatusDto> {
    return this.media.getSyncStatus(req.user.id);
  }

  @Post('instagram/media/refresh')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 3, ttl: 60 * 60_000 } })
  @ApiOperation({
    summary: 'Force a reel-cache refresh from the first page',
    description:
      'Backs the Refresh button. Rate-limited to 3/hour by the HTTP throttle ' +
      'and again by a stored lastRefreshAt, so the guard survives a throttle ' +
      'bypass and can report how long is left.',
  })
  @ApiOkResponse({ type: InstagramMediaStatusDto })
  async refreshInstagramMedia(
    @Req() req: Request & { user: { id: string } },
  ): Promise<InstagramMediaStatusDto> {
    const connection = await this.media.findConnectionForUser(req.user.id);
    if (!connection) {
      throw new NotFoundException('No Instagram account connected');
    }
    await this.media.assertRefreshAllowed(connection.id);
    await this.media.markRefreshRequested(connection.id);
    void this.mediaQueue.enqueue(connection.id, {
      priority: IG_SYNC_PRIORITY.interactive,
      mode: 'refresh',
    });
    return this.media.getSyncStatus(req.user.id);
  }

  @Post('instagram/media/load-more')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  @ApiOperation({
    summary: 'Fetch the next batch of older reels from Instagram',
    description:
      'Backs "Load more" once the reader reaches the end of the cache. ' +
      'Resumes from the stored Graph cursor, so it continues past the last ' +
      'cached reel rather than re-reading the account from the top. A no-op ' +
      'when the whole account is already cached.',
  })
  @ApiOkResponse({ type: InstagramMediaStatusDto })
  async loadMoreInstagramMedia(
    @Req() req: Request & { user: { id: string } },
  ): Promise<InstagramMediaStatusDto> {
    const connection = await this.media.findConnectionForUser(req.user.id);
    if (!connection) {
      throw new NotFoundException('No Instagram account connected');
    }
    if (await this.media.hasMoreToFetch(connection.id)) {
      void this.mediaQueue.enqueue(connection.id, {
        priority: IG_SYNC_PRIORITY.interactive,
        mode: 'extend',
      });
    }
    return this.media.getSyncStatus(req.user.id);
  }

  @Get('creators/:creatorProfileId/instagram/media')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: "Admin: one page of a creator's cached reels",
    description:
      'Same cache-first read as the creator-facing route, scoped to a named ' +
      'creator so an admin can browse and import on their behalf. Uses the ' +
      "creator's own connection and token — the admin needs no Instagram account.",
  })
  @ApiOkResponse({ type: InstagramMediaPageDto })
  async listCreatorInstagramMedia(
    @Param('creatorProfileId', new ParseUUIDPipe()) creatorProfileId: string,
    @Query() query: ListInstagramMediaQueryDto,
  ): Promise<InstagramMediaPageDto> {
    const page = await this.media.getGalleryPageForCreator(creatorProfileId, {
      cursor: query.cursor,
      limit: query.limit,
    });

    // As on the creator route: only a cold or aged-out cache enqueues, and only
    // for the first page.
    if (page.status === 'syncing' && !query.cursor) {
      const connection =
        await this.media.findConnectionForCreatorProfile(creatorProfileId);
      if (connection) {
        void this.mediaQueue.enqueue(connection.id, {
          priority: IG_SYNC_PRIORITY.interactive,
          mode: 'auto',
        });
      }
    }
    return page as InstagramMediaPageDto;
  }

  @Get('creators/:creatorProfileId/instagram/media/status')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Admin: reel-cache sync progress for a creator' })
  @ApiOkResponse({ type: InstagramMediaStatusDto })
  async creatorInstagramMediaStatus(
    @Param('creatorProfileId', new ParseUUIDPipe()) creatorProfileId: string,
  ): Promise<InstagramMediaStatusDto> {
    return this.media.getSyncStatusForCreator(creatorProfileId);
  }

  @Post('creators/:creatorProfileId/instagram/media/refresh')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  @ApiOperation({
    summary: 'Admin: force a reel-cache refresh for a creator',
    description:
      "Spends the creator's own rate-limit budget, so the per-connection " +
      'interval guard still applies — an admin refresh is not a way around it.',
  })
  @ApiOkResponse({ type: InstagramMediaStatusDto })
  async refreshCreatorInstagramMedia(
    @Param('creatorProfileId', new ParseUUIDPipe()) creatorProfileId: string,
  ): Promise<InstagramMediaStatusDto> {
    const connection =
      await this.media.findConnectionForCreatorProfile(creatorProfileId);
    if (!connection) {
      throw new NotFoundException(
        'This creator has no Instagram account connected',
      );
    }
    await this.media.assertRefreshAllowed(connection.id);
    await this.media.markRefreshRequested(connection.id);
    void this.mediaQueue.enqueue(connection.id, {
      priority: IG_SYNC_PRIORITY.interactive,
      mode: 'refresh',
    });
    return this.media.getSyncStatusForCreator(creatorProfileId);
  }

  @Post('creators/:creatorProfileId/instagram/media/load-more')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 40, ttl: 60 * 60_000 } })
  @ApiOperation({
    summary: "Admin: fetch the next batch of a creator's older reels",
    description:
      "Spends the creator's own rate-limit budget, exactly as the " +
      'creator-facing route does.',
  })
  @ApiOkResponse({ type: InstagramMediaStatusDto })
  async loadMoreCreatorInstagramMedia(
    @Param('creatorProfileId', new ParseUUIDPipe()) creatorProfileId: string,
  ): Promise<InstagramMediaStatusDto> {
    const connection =
      await this.media.findConnectionForCreatorProfile(creatorProfileId);
    if (!connection) {
      throw new NotFoundException(
        'This creator has no Instagram account connected',
      );
    }
    if (await this.media.hasMoreToFetch(connection.id)) {
      void this.mediaQueue.enqueue(connection.id, {
        priority: IG_SYNC_PRIORITY.interactive,
        mode: 'extend',
      });
    }
    return this.media.getSyncStatusForCreator(creatorProfileId);
  }

  @Get('creators/:creatorProfileId/instagram/insights')
  @ApiOperation({
    summary: 'Public Instagram audience insights for a creator',
    description:
      'Aggregate followers/reach/profile-views + demographic breakdowns. No auth; returns { connected: false } when the creator has no active Instagram link.',
  })
  @ApiOkResponse({ type: PublicInstagramInsightsDto })
  async publicInstagramInsights(
    @Param('creatorProfileId', new ParseUUIDPipe()) creatorProfileId: string,
  ): Promise<PublicInstagramInsightsDto> {
    return this.service.getPublicInstagramInsights(creatorProfileId);
  }

  @Post('instagram/refresh')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Re-sync the authenticated creator's Instagram now and return fresh insights",
  })
  @ApiOkResponse({ type: PublicInstagramInsightsDto })
  async refreshMyInstagram(
    @Req() req: Request & { user: { id: string } },
  ): Promise<PublicInstagramInsightsDto> {
    return this.service.refreshInstagramForUser(req.user.id);
  }

  @Post('creators/:creatorProfileId/instagram/refresh')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Admin: re-sync a creator's Instagram now and return fresh insights",
  })
  @ApiOkResponse({ type: PublicInstagramInsightsDto })
  async refreshCreatorInstagram(
    @Param('creatorProfileId', new ParseUUIDPipe()) creatorProfileId: string,
  ): Promise<PublicInstagramInsightsDto> {
    return this.service.refreshInstagramForCreator(creatorProfileId);
  }

  @Get('instagram/connect-url')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get the Instagram authorize URL and set the OAuth state cookie',
    description:
      'Call authenticated (so tokens refresh), then navigate the browser to the returned URL.',
  })
  @ApiOkResponse({ type: SocialConnectUrlResponseDto })
  async instagramConnectUrl(
    @Req() req: Request & { user: { id: string } },
    @Res({ passthrough: true }) res: Response,
    @Query('returnTo') returnTo?: unknown,
  ): Promise<SocialConnectUrlResponseDto> {
    const { url, nonce } = await this.service.buildInstagramConnectUrl(
      req.user.id,
    );
    res.cookie(IG_STATE_COOKIE, nonce, stateCookieOptions());
    // Remembered in a cookie rather than round-tripped through Meta: `state`
    // already carries the signed nonce, and Meta echoes it verbatim, so
    // appending caller data there would put it on a third party's URL.
    if (returnTo) {
      res.cookie(IG_RETURN_COOKIE, sanitizeReturnPath(returnTo), {
        ...stateCookieOptions(),
        path: '/api/social',
      });
    }
    return { url };
  }

  @Get('instagram/callback')
  @ApiOperation({ summary: 'Instagram OAuth callback' })
  @ApiResponse({
    status: 302,
    description: 'Redirect back to the profile settings page',
  })
  async instagramCallback(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const frontendUrl = this.config.get<string>(
      'FRONTEND_URL',
      'http://localhost:3000',
    );
    // Where to land afterwards. Only a same-site path is honoured, so a
    // tampered cookie cannot turn the callback into an open redirect.
    const requestedPath = sanitizeReturnPath(readCookie(req, IG_RETURN_COOKIE));
    const returnTo = `${frontendUrl}${requestedPath ?? '/creator/settings/profile'}`;
    res.cookie(IG_RETURN_COOKIE, '', {
      ...stateCookieOptions(),
      path: '/api/social',
      maxAge: 0,
    });

    const code = singleQueryString(req.query.code);
    const state = singleQueryString(req.query.state);
    const nonce = readCookie(req, IG_STATE_COOKIE);
    res.cookie(IG_STATE_COOKIE, '', { ...stateCookieOptions(), maxAge: 0 });

    if (!code || !state) {
      res.redirect(`${returnTo}?instagram=error`);
      return;
    }

    try {
      const { connectionId } = await this.service.handleInstagramCallback(
        code,
        state,
        nonce,
      );
      // Kick off the first metrics sync in the background.
      void this.queue.enqueue(connectionId);
      // Warm the reel cache too, at a lower priority than anything
      // interactive, so the first batch is usually cached before they open the
      // picker. `auto` is an extend here (nothing synced yet), which is what
      // establishes the paging frontier for later "Load more" calls.
      void this.mediaQueue.enqueue(connectionId, {
        priority: IG_SYNC_PRIORITY.prewarm,
        mode: 'auto',
      });
      res.redirect(`${returnTo}?instagram=connected`);
    } catch (err) {
      this.logger.warn(
        `instagram callback failed: ${(err as Error)?.message}`,
        (err as Error)?.stack,
      );
      const code =
        err instanceof InstagramAccountAlreadyLinkedError
          ? 'already_linked'
          : 'error';
      res.redirect(`${returnTo}?instagram=${code}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Admin: Instagram connection health
  // ---------------------------------------------------------------------------

  @Get('admin/instagram/health')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Instagram token health across every connection',
    description:
      'Counts by status plus the refresh configuration, because a server ' +
      'missing INSTAGRAM_CLIENT_ID or with SOCIAL_METRICS_SYNC_ENABLED=false ' +
      'silently never refreshes a token, and every connection then dies at ' +
      '60 days. `lastRun` covers this process only — a restart clears it.',
  })
  @ApiOkResponse({ type: InstagramTokenHealthDto })
  async instagramHealth(): Promise<InstagramTokenHealthDto> {
    return this.service.getInstagramTokenHealth();
  }

  @Get('admin/instagram/connections')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Per-creator Instagram connection status, with a reason',
    description:
      'Defaults to connections that are not ACTIVE. Each row carries a ' +
      'classified reason (password change, revoked, lapsed token, rate ' +
      'limit, sync failure) so a dead token is never mistaken for a creator ' +
      'who simply never connected.',
  })
  @ApiOkResponse({ type: AdminInstagramConnectionListDto })
  async instagramConnections(
    @Query() query: ListAdminInstagramConnectionsQueryDto,
  ): Promise<AdminInstagramConnectionListDto> {
    return this.service.listInstagramConnectionsForAdmin({
      problemsOnly: query.problemsOnly !== false,
      includeNeverConnected: query.includeNeverConnected === true,
      search: query.search,
      limit: query.limit,
    });
  }

  @Get('admin/instagram/connections/:creatorProfileId')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "One creator's Instagram connection status, with a reason",
    description:
      'Feeds the admin review drawer. Separate from the public insights ' +
      'endpoint on purpose: that one is unauthenticated, so the reason and ' +
      "Instagram's raw error must not travel on it.",
  })
  @ApiOkResponse({ type: AdminInstagramConnectionDto })
  async instagramConnectionForCreator(
    @Param('creatorProfileId', new ParseUUIDPipe()) creatorProfileId: string,
  ): Promise<AdminInstagramConnectionDto> {
    const row =
      await this.service.getInstagramConnectionForAdmin(creatorProfileId);
    if (!row) throw new NotFoundException('Creator profile not found');
    return row;
  }

  @Post('admin/instagram/refresh-tokens')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Run the token-refresh sweep now',
    description:
      'The same sweep the 03:00 UTC cron runs, on demand — the only way to ' +
      'prove it works without waiting a day. It rotates tokens inside the ' +
      '7-day window before expiry; it cannot revive an already-invalidated ' +
      'token, because Instagram refreshes a token using that token.',
  })
  @ApiOkResponse({ type: InstagramTokenRefreshRunDto })
  @Throttle({ default: { limit: 4, ttl: 60_000 } })
  async refreshInstagramTokens(
    @Req() req: Request & { user: { id: string } },
  ): Promise<InstagramTokenRefreshRunDto> {
    this.logger.log(
      `social token refresh: manual run requested by admin ${req.user.id}`,
    );
    const result = await this.service.refreshExpiringTokens('manual');
    return {
      at: result.at.toISOString(),
      due: result.due,
      refreshed: result.refreshed,
      failed: result.failed,
      skippedReason: result.skippedReason,
      trigger: result.trigger,
    };
  }

  @Post('admin/instagram/resync-failing')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Re-sync every connection currently failing',
    description:
      'Queues every Instagram connection in ERROR for an immediate re-sync ' +
      'instead of waiting for the nightly pass to rotate round to it. Jobs ' +
      'go through the same worker and rate limiter as the cron, so this ' +
      'paces itself and cannot stampede Graph — results land over the ' +
      'following minutes. Use it after a fix to find out which connections ' +
      'were transient and which are genuinely broken: a connection that ' +
      "recovers was never the creator's fault.",
  })
  @ApiOkResponse({ type: InstagramResyncRunDto })
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  async resyncFailingInstagram(
    @Req() req: Request & { user: { id: string } },
  ): Promise<InstagramResyncRunDto> {
    const ids = await this.service.listFailingConnectionIds();
    this.logger.log(
      `social sync: manual re-sync of ${ids.length} failing connection(s) ` +
        `requested by admin ${req.user.id}`,
    );
    for (const id of ids) {
      // bulk: the per-job watchdog exists to rescue a single unconsumed job,
      // and arming hundreds at once is what caused the 13 Dec stampede.
      await this.queue.enqueue(id, { bulk: true });
    }
    return { at: new Date().toISOString(), queued: ids.length };
  }

  @Delete(':platform')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Disconnect a social account (removes its data)' })
  @ApiResponse({ status: 200, description: 'Disconnected' })
  async disconnect(
    @Req() req: Request & { user: { id: string } },
    @Param('platform') platform: string,
  ): Promise<{ disconnected: true }> {
    const normalized = platform.toUpperCase();
    if (!Object.values(SocialPlatform).includes(normalized as SocialPlatform)) {
      throw new BadRequestException('Unknown platform');
    }
    await this.service.disconnect(req.user.id, normalized as SocialPlatform);
    return { disconnected: true };
  }
}
