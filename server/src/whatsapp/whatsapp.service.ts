import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationLogStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationLogService } from '../notifications/log/notification-log.service';
import { WhatsAppCloudTransport } from './whatsapp-cloud.transport';
import type {
  SendWhatsAppParams,
  WhatsAppNotificationGate,
} from './whatsapp.types';
import { TimeoutError, withTimeout } from '../util/with-timeout';

/**
 * WhatsApp notification orchestrator — the WhatsApp twin of `MailService`.
 *
 * Same skeleton: `isEnabled()` gate, empty-recipient skip, opt-in gate
 * (`whatsappNotificationsEnabled`), timeout-wrapped transport call, and
 * skip/send logging. Disabled and safe by default: with the WHATSAPP_* env
 * unset it no-ops with a log, exactly like MailService without SES configured.
 */
@Injectable()
export class WhatsAppService implements OnModuleInit {
  private readonly logger = new Logger(WhatsAppService.name);
  private readonly sendTimeoutMs: number;
  private readonly defaultLanguage: string;

  /**
   * Best-effort in-memory map of `wamid` -> what we sent, so the status webhook
   * can name the template/recipient when Meta reports delivery. Bounded and
   * lossy by design (a restart or a second replica simply logs `template=?`);
   * the delivery status is still logged either way.
   */
  private readonly outbound = new Map<
    string,
    { template: string; to: string; at: number }
  >();
  private static readonly OUTBOUND_MAX = 5_000;

  constructor(
    private readonly config: ConfigService,
    private readonly transport: WhatsAppCloudTransport,
    private readonly prisma: PrismaService,
    private readonly notificationLog: NotificationLogService,
  ) {
    this.sendTimeoutMs = this.config.get<number>(
      'WHATSAPP_SEND_TIMEOUT_MS',
      10_000,
    );
    this.defaultLanguage =
      this.config.get<string>('WHATSAPP_DEFAULT_LANGUAGE')?.trim() || 'en';
  }

  onModuleInit(): void {
    const phoneId = this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID')?.trim();
    const token = this.config.get<string>('WHATSAPP_ACCESS_TOKEN')?.trim();
    const flag = this.config.get<string>('WHATSAPP_ENABLED');
    this.logger.log(
      `whatsapp outbound ${this.isEnabled() ? 'enabled' : 'disabled'} ` +
        `(WHATSAPP_ENABLED=${flag ?? '<unset>'}, ` +
        `WHATSAPP_PHONE_NUMBER_ID=${phoneId ? 'set' : 'missing'}, ` +
        `WHATSAPP_ACCESS_TOKEN=${token ? 'set' : 'missing'})`,
    );
  }

  /** True when outbound WhatsApp is configured and not explicitly disabled. */
  isEnabled(): boolean {
    if (this.config.get<string>('WHATSAPP_ENABLED') === 'false') return false;
    const phoneId = this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID')?.trim();
    const token = this.config.get<string>('WHATSAPP_ACCESS_TOKEN')?.trim();
    return Boolean(phoneId && token);
  }

  async send(params: SendWhatsAppParams): Promise<void> {
    const to = this.normalizePhone(params.to);
    if (!to) {
      this.logger.warn(
        `skip whatsapp template=${params.template}: empty/invalid recipient`,
      );
      return;
    }

    if (!this.isEnabled()) {
      this.logger.warn(
        `skip whatsapp template=${params.template} to=${to} (whatsapp disabled or env not configured)`,
      );
      return;
    }

    if (!(await this.canSendToProfile(params.notificationGate))) {
      this.logger.warn(
        `skip whatsapp template=${params.template} to=${to} (notifications disabled or missing gate)`,
      );
      return;
    }

    this.logger.log(`sending whatsapp template=${params.template} to=${to}`);
    try {
      const messageId = await withTimeout(
        this.transport.send({
          to,
          templateName: params.template,
          language: this.defaultLanguage,
          bodyVars: params.bodyVars ?? [],
          buttonUrlVar: params.buttonUrlVar,
          buttons: params.buttons,
        }),
        this.sendTimeoutMs,
        `WhatsApp send template=${params.template}`,
      );
      if (messageId && messageId !== 'unknown') {
        this.rememberOutbound(messageId, params.template, to);
      }
    } catch (err) {
      if (err instanceof TimeoutError) {
        this.logger.warn(
          `whatsapp timeout template=${params.template} to=${to}: ${err.message}`,
        );
      }
      throw err;
    }
  }

  // ---- Delivery status webhook ----

  /**
   * Verify Meta's webhook subscription handshake. Meta calls
   * `GET /api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...`
   * once when you add the callback URL; echo `hub.challenge` back only when the
   * token matches `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Returns the challenge string
   * to reply with, or null to reject (403).
   */
  verifyWebhookChallenge(
    mode: string | undefined,
    token: string | undefined,
    challenge: string | undefined,
  ): string | null {
    const expected = this.config
      .get<string>('WHATSAPP_WEBHOOK_VERIFY_TOKEN')
      ?.trim();
    if (!expected) {
      this.logger.warn(
        'whatsapp webhook verify: WHATSAPP_WEBHOOK_VERIFY_TOKEN not set; rejecting handshake',
      );
      return null;
    }
    if (mode === 'subscribe' && token === expected && challenge) {
      this.logger.log('whatsapp webhook verify: handshake accepted');
      return challenge;
    }
    this.logger.warn(
      `whatsapp webhook verify: handshake rejected (mode=${mode ?? '<none>'}, token match=${token === expected})`,
    );
    return null;
  }

  /**
   * Persist a delivery-status callback against the send it belongs to.
   *
   * The in-memory `outbound` map below is a best-effort convenience for log
   * lines only — it is bounded, lost on restart, and empty on a second replica.
   * The NotificationLog row keyed by wamid is the durable record.
   */
  async recordStatusUpdate(update: {
    messageId: string;
    status: string;
    errors?: Array<{ code?: number; message?: string; title?: string }>;
  }): Promise<void> {
    const status = mapWhatsAppStatus(update.status);
    if (!status) return;
    const err = update.errors?.[0];
    await this.notificationLog.applyProviderStatus({
      providerMessageId: update.messageId,
      status,
      errorMessage: err ? (err.message ?? err.title ?? null) : null,
    });
  }

  /**
   * Log a delivery-status callback from Meta. This is where a send is finally
   * reported as truly `sent` / `delivered` / `read`, or `failed` with the Meta
   * error code + reason — as opposed to the `accepted` (queued) line emitted at
   * POST time. The template/recipient are filled in from the outbound map when
   * known (best-effort). Phone-verification sends additionally get the outcome
   * persisted onto their `PhoneOtp` row (see {@link recordOtpDelivery}).
   */
  async noteStatusUpdate(update: {
    messageId: string;
    recipient?: string;
    status: string;
    timestamp?: string;
    errors?: Array<{
      code?: number;
      title?: string;
      message?: string;
      error_data?: { details?: string };
    }>;
  }): Promise<void> {
    const known = this.outbound.get(update.messageId);
    const template = known?.template ?? 'unknown';
    const to = update.recipient || known?.to || 'unknown';
    const base = `whatsapp delivery template=${template} to=${to} messageId=${update.messageId} status=${update.status}`;

    if (update.status === 'failed') {
      const err = update.errors?.[0];
      const detail =
        err?.error_data?.details || err?.message || err?.title || 'no detail';
      this.logger.warn(
        `${base} error_code=${err?.code ?? '?'} error="${detail}"`,
      );
      await this.recordOtpDelivery(update.messageId, 'failed', {
        code: err?.code,
        detail,
      });
      return;
    }

    this.logger.log(base);
    await this.recordOtpDelivery(update.messageId, update.status);
    // A terminal state means we no longer need to remember this id.
    if (update.status === 'delivered' || update.status === 'read') {
      this.outbound.delete(update.messageId);
    }
  }

  /**
   * Mirror a delivery status onto the `PhoneOtp` row that owns this `wamid`.
   *
   * Phone verification needs this durably, not just in a log line: the send API
   * only reports `accepted` (queued), so error 131026 ("not on WhatsApp") is the
   * *only* signal that a number cannot receive its code, and it arrives here —
   * after the browser already got its response. The OTP status endpoint reads
   * what this writes.
   *
   * It cannot use the in-memory `outbound` map for the lookup: that map is
   * bounded, evicting, and per-replica, so on a multi-pod deploy the webhook
   * routinely lands on a pod that never saw the send. The database row is the
   * only reliable join. Failures here are swallowed — a webhook must not 500
   * back to Meta over bookkeeping.
   */
  private async recordOtpDelivery(
    messageId: string,
    status: string,
    failure?: { code?: number; detail?: string },
  ): Promise<void> {
    if (!messageId || messageId === 'unknown') return;
    try {
      await this.prisma.phoneOtp.updateMany({
        where: { wamid: messageId },
        data: {
          deliveryStatus: status,
          ...(failure
            ? {
                failureCode: failure.code ?? null,
                failureDetail: failure.detail?.slice(0, 500) ?? null,
                failedAt: new Date(),
              }
            : {}),
        },
      });
    } catch (err) {
      this.logger.warn(
        `could not persist OTP delivery status for ${messageId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /** Record an accepted send so the status webhook can name it later. */
  private rememberOutbound(
    messageId: string,
    template: string,
    to: string,
  ): void {
    if (this.outbound.size >= WhatsAppService.OUTBOUND_MAX) {
      // Evict the oldest ~10% (Map preserves insertion order) to stay bounded.
      const drop = Math.ceil(WhatsAppService.OUTBOUND_MAX * 0.1);
      let removed = 0;
      for (const key of this.outbound.keys()) {
        this.outbound.delete(key);
        if (++removed >= drop) break;
      }
    }
    this.outbound.set(messageId, { template, to, at: Date.now() });
  }

  /**
   * Normalize to E.164 digits with no `+`, as the Cloud API expects
   * (e.g. `+91 98123-45678` -> `919812345678`). Returns null if nothing usable.
   */
  private normalizePhone(raw: string | null | undefined): string | null {
    const digits = (raw ?? '').replace(/\D/g, '');
    // Guard against obviously-not-a-phone values (needs a country code + number).
    return digits.length >= 8 ? digits : null;
  }

  private async canSendToProfile(
    gate: WhatsAppNotificationGate | undefined,
  ): Promise<boolean> {
    if (!gate) return false;
    if (gate.profileType === 'creator') {
      const profile = await this.prisma.creatorProfile.findUnique({
        where: { id: gate.profileId },
        select: { whatsappNotificationsEnabled: true },
      });
      return profile?.whatsappNotificationsEnabled ?? false;
    }
    if (gate.profileType === 'agency') {
      const agency = await this.prisma.agency.findUnique({
        where: { id: gate.profileId },
        select: { whatsappNotificationsEnabled: true },
      });
      return agency?.whatsappNotificationsEnabled ?? false;
    }
    const profile = await this.prisma.brandProfile.findUnique({
      where: { id: gate.profileId },
      select: { whatsappNotificationsEnabled: true },
    });
    return profile?.whatsappNotificationsEnabled ?? false;
  }
}

/** Meta's status vocabulary, mapped onto ours. Unknown values are ignored. */
function mapWhatsAppStatus(status: string): NotificationLogStatus | null {
  switch (status) {
    case 'sent':
      return NotificationLogStatus.SENT;
    case 'delivered':
      return NotificationLogStatus.DELIVERED;
    case 'read':
      return NotificationLogStatus.READ;
    case 'failed':
      return NotificationLogStatus.FAILED;
    default:
      return null;
  }
}
