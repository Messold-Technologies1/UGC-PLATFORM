import { Body, Controller, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { NotificationLogService } from '../log/notification-log.service';
import { verifyClickToken } from '../dispatch/click-token';

class ResolveClickDto {
  @IsString()
  @MaxLength(4096)
  token!: string;
}

class ResolveClickResponseDto {
  /** Same-origin path to forward to (no leading slash), or null if the token was invalid. */
  path!: string | null;
}

/**
 * Public endpoint behind the notification click-redirect. The frontend
 * `/r/<token>` route calls this to record the click, then forwards the user to
 * the returned path. No auth guard: the click arrives from an email or WhatsApp
 * with no session — the token's signature is what authorizes the write, and it
 * can only ever stamp the one log row it names.
 */
@ApiTags('Notifications')
@Controller('notifications/clicks')
export class NotificationClicksController {
  constructor(
    private readonly config: ConfigService,
    private readonly log: NotificationLogService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Record a notification button click (public, signed token)' })
  @ApiOkResponse({ type: ResolveClickResponseDto })
  async resolve(@Body() dto: ResolveClickDto): Promise<ResolveClickResponseDto> {
    const secret = this.config.get<string>('JWT_ACCESS_SECRET') ?? '';
    const payload = verifyClickToken(dto.token, secret);
    if (!payload) return { path: null };
    // Best-effort: a stale/removed log row just means no row to stamp; the
    // forward still happens off the verified path.
    await this.log.recordClick(payload.l).catch(() => undefined);
    return { path: payload.p };
  }
}
