import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ApprovalStatus, SocialConnectionStatus } from '@prisma/client';
import type { InstagramIssueCode } from '../instagram-connection-reason.util';

const ISSUE_CODES: InstagramIssueCode[] = [
  'healthy',
  'never_connected',
  'password_changed',
  'token_invalidated',
  'permissions_removed',
  'account_type_unsupported',
  'revoked_by_creator',
  'token_lapsed',
  'rate_limited',
  'network_unreachable',
  'sync_failing',
  'unknown',
];

export class InstagramConnectionReasonDto {
  @ApiProperty({
    enum: ISSUE_CODES,
    description: 'Stable machine code; the UI groups and styles by this.',
  })
  code!: InstagramIssueCode;

  @ApiProperty({ description: 'One line, suitable for a badge.' })
  title!: string;

  @ApiProperty({ description: 'What happened and what fixes it.' })
  detail!: string;

  @ApiProperty({
    description:
      'True when only the creator re-running OAuth can fix it. No ' +
      'server-side refresh revives an invalidated token.',
  })
  needsReconnect!: boolean;

  @ApiProperty({ enum: ['ok', 'warning', 'critical'] })
  severity!: 'ok' | 'warning' | 'critical';
}

/** Counts by connection status, for the health header. */
export class InstagramStatusCountDto {
  @ApiProperty({ enum: SocialConnectionStatus })
  status!: SocialConnectionStatus;

  @ApiProperty()
  count!: number;
}

export class InstagramTokenRefreshRunDto {
  @ApiProperty({ description: 'When this process last ran the sweep.' })
  at!: string;

  @ApiProperty({ description: 'Connections the sweep selected as due.' })
  due!: number;

  @ApiProperty()
  refreshed!: number;

  @ApiProperty()
  failed!: number;

  @ApiPropertyOptional({
    description: 'Set when the sweep declined to run (missing config).',
  })
  skippedReason?: string;

  @ApiProperty({
    description: 'Whether this run was a cron tick or an admin button press.',
    enum: ['cron', 'manual'],
  })
  trigger!: 'cron' | 'manual';
}

export class InstagramResyncRunDto {
  @ApiProperty({ description: 'When the re-sync was requested.' })
  at!: string;

  @ApiProperty({
    description:
      'How many failing connections were queued. They are drained by the ' +
      'same worker and rate limiter as the nightly cron, so results appear ' +
      'over the following minutes rather than immediately.',
  })
  queued!: number;
}

export class InstagramTokenHealthDto {
  @ApiProperty({
    description:
      'Whether Instagram app credentials AND the token encryption key are ' +
      'present. False means no token can be refreshed at all and every ' +
      'connection is on a 60-day fuse.',
  })
  refreshConfigured!: boolean;

  @ApiProperty({
    description:
      'False when SOCIAL_METRICS_SYNC_ENABLED=false, which disables the ' +
      'sync AND the token-refresh cron.',
  })
  cronEnabled!: boolean;

  @ApiProperty({ type: [InstagramStatusCountDto] })
  byStatus!: InstagramStatusCountDto[];

  @ApiProperty({ description: 'Total Instagram connections on file.' })
  total!: number;

  @ApiProperty({
    description: 'Active tokens expiring inside the 7-day refresh window.',
  })
  dueForRefresh!: number;

  @ApiProperty({
    description:
      'Rows whose expiry Instagram never reported. They still die 60 days ' +
      'after issue; the sweep refreshes them once they are old enough.',
  })
  unknownExpiry!: number;

  @ApiProperty({
    description: 'Live connections whose token is already past its expiry.',
  })
  alreadyLapsed!: number;

  @ApiPropertyOptional({
    description: 'Earliest expiry among live connections.',
  })
  soonestExpiry?: string;

  @ApiProperty({
    description:
      'Creators who are complete or listed but whose Instagram is not ' +
      'active — the ones a brand would see with no verified reach.',
  })
  affectedListedOrComplete!: number;

  @ApiPropertyOptional({
    description:
      'Last sweep THIS PROCESS ran. Absent after a restart even though the ' +
      'cron is healthy — read the logs for history.',
  })
  lastRun?: InstagramTokenRefreshRunDto;
}

export class AdminInstagramConnectionDto {
  @ApiProperty()
  creatorProfileId!: string;

  @ApiProperty()
  displayName!: string;

  @ApiPropertyOptional()
  email?: string;

  @ApiPropertyOptional()
  phone?: string;

  @ApiPropertyOptional({ description: 'Instagram handle, when known.' })
  username?: string;

  @ApiPropertyOptional({ enum: SocialConnectionStatus })
  status?: SocialConnectionStatus;

  @ApiProperty({ type: InstagramConnectionReasonDto })
  reason!: InstagramConnectionReasonDto;

  @ApiPropertyOptional({
    description: "Graph's own message, verbatim and untruncated by us.",
  })
  lastSyncError?: string;

  @ApiPropertyOptional()
  lastSyncStatus?: string;

  @ApiPropertyOptional()
  connectedAt?: string;

  @ApiPropertyOptional()
  tokenExpiresAt?: string;

  @ApiPropertyOptional({
    description: 'Negative once the token is past expiry.',
  })
  daysUntilExpiry?: number;

  @ApiPropertyOptional()
  lastSyncedAt?: string;
  @ApiPropertyOptional({
    description:
      "Meta's numeric error.code from the last failure (190 = token dead, " +
      '4/17 = rate limited). Absent on rows written before the column ' +
      'existed, and on failures that never reached Graph.',
  })
  lastSyncErrorCode?: number;

  /**
   * When the connection row was last written — the closest proxy for "last
   * checked". A failure leaves `lastSyncedAt` on the previous success, so
   * without this a two-day-old reason is indistinguishable from a fresh one.
   */
  lastAttemptedAt?: string;

  @ApiPropertyOptional()
  followersCount?: number;

  @ApiProperty({ description: 'The go-live latch.' })
  completeProfile!: boolean;

  @ApiProperty()
  isListed!: boolean;

  @ApiPropertyOptional({ enum: ApprovalStatus })
  approvalStatus?: ApprovalStatus;
}

export class AdminInstagramConnectionListDto {
  @ApiProperty({ type: [AdminInstagramConnectionDto] })
  connections!: AdminInstagramConnectionDto[];

  @ApiProperty({ description: 'Rows matching the filter, before paging.' })
  total!: number;
}
