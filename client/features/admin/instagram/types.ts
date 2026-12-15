export type InstagramIssueCode =
  | "healthy"
  | "never_connected"
  | "password_changed"
  | "token_invalidated"
  | "permissions_removed"
  | "account_type_unsupported"
  | "revoked_by_creator"
  | "token_lapsed"
  | "rate_limited"
  | "network_unreachable"
  | "sync_failing"
  | "unknown";

export type InstagramConnectionStatus =
  | "ACTIVE"
  | "EXPIRED"
  | "REVOKED"
  | "ERROR";

export type InstagramConnectionReason = {
  code: InstagramIssueCode;
  title: string;
  detail: string;
  /** Only the creator re-running OAuth fixes these. */
  needsReconnect: boolean;
  severity: "ok" | "warning" | "critical";
};

export type InstagramTokenRefreshRun = {
  at: string;
  due: number;
  refreshed: number;
  failed: number;
  skippedReason?: string;
  trigger: "cron" | "manual";
};

export type InstagramTokenHealth = {
  refreshConfigured: boolean;
  cronEnabled: boolean;
  byStatus: { status: InstagramConnectionStatus; count: number }[];
  total: number;
  dueForRefresh: number;
  unknownExpiry: number;
  alreadyLapsed: number;
  soonestExpiry?: string;
  affectedListedOrComplete: number;
  lastRun?: InstagramTokenRefreshRun;
};

export type InstagramResyncRun = {
  at: string;
  queued: number;
};

export type AdminInstagramConnection = {
  creatorProfileId: string;
  displayName: string;
  email?: string;
  phone?: string;
  username?: string;
  status?: InstagramConnectionStatus;
  reason: InstagramConnectionReason;
  lastSyncError?: string;
  /** Meta's numeric error.code, when the failure came back from Graph. */
  lastSyncErrorCode?: number;
  lastSyncStatus?: string;
  connectedAt?: string;
  tokenExpiresAt?: string;
  daysUntilExpiry?: number;
  lastSyncedAt?: string;
  /**
   * When the row was last written, i.e. roughly when the connection was last
   * attempted. A failed sync leaves `lastSyncedAt` on the previous success, so
   * this is the only way to tell a fresh reason from a stale one.
   */
  lastAttemptedAt?: string;
  followersCount?: number;
  completeProfile: boolean;
  isListed: boolean;
  approvalStatus?: string;
};

export type AdminInstagramConnectionList = {
  connections: AdminInstagramConnection[];
  total: number;
};
