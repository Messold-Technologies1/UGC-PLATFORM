import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationChannel, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BrandAccessService } from '../../brand-access/brand-access.service';
import { EmailSuppressionService } from '../../mail/email-suppression.service';
import { SesMailTransport } from '../../mail/ses-mail.transport';
import { WhatsAppCloudTransport } from '../../whatsapp/whatsapp-cloud.transport';
import {
  PermanentPushError,
  WebPushTransport,
} from '../../push/web-push.transport';
import { PushSubscriptionsService } from '../../push/push-subscriptions.service';
import {
  frontendBaseUrl,
  frontendRelativePath,
} from '../../util/frontend-url.util';
import {
  getEventDefinition,
  defaultWhatsAppTemplateName,
} from '../catalog/event-catalog';
import type { EventContext, ResolvedRecipient } from '../catalog/define-events';
import { NotificationTemplateRenderer } from '../rendering/notification-template-renderer.service';
import { pushClickUrl } from '../rendering/push-copy';
import {
  NotificationLogService,
  type ClaimInput,
  type SkipReason,
} from '../log/notification-log.service';
import type { StepJobData } from '../queues/notification-queues';
import { notificationsSendingEnabled } from '../sending-enabled';
import {
  parseWhatsAppButtons,
  type WhatsAppButtonConfig,
  type WhatsAppButtonSource,
} from './whatsapp-buttons';
import { signClickToken } from './click-token';

/** Thrown for a failure that retrying cannot fix, so it burns one attempt not three. */
export class PermanentSendError extends Error {}

/** Append UTM query params to an absolute URL; a non-URL is returned untouched. */
function appendUtm(
  url: string,
  utm: { source: string; medium: string; campaign: string },
): string {
  try {
    const u = new URL(url);
    u.searchParams.set('utm_source', utm.source);
    u.searchParams.set('utm_medium', utm.medium);
    u.searchParams.set('utm_campaign', utm.campaign);
    return u.toString();
  } catch {
    return url;
  }
}

const UTM_MEDIUM: Record<NotificationChannel, string> = {
  [NotificationChannel.EMAIL]: 'email',
  [NotificationChannel.WHATSAPP]: 'whatsapp',
  [NotificationChannel.PUSH]: 'push',
};

/**
 * Tag a recipient's link variables with UTM parameters for one channel, so an
 * order placed after the click is attributable in admin: source=notification,
 * medium=the channel, campaign=the event. Only non-empty string links are
 * touched; everything else passes through unchanged.
 */
function withChannelUtm(
  recipient: ResolvedRecipient,
  channel: NotificationChannel,
  eventKey: string,
): ResolvedRecipient {
  const utm = {
    source: 'notification',
    medium: UTM_MEDIUM[channel] ?? 'notification',
    campaign: eventKey,
  };
  const { actionUrl, creatorPublicUrl } = recipient.vars;
  return {
    ...recipient,
    vars: {
      ...recipient.vars,
      ...(typeof actionUrl === 'string' && actionUrl
        ? { actionUrl: appendUtm(actionUrl, utm) }
        : {}),
      ...(typeof creatorPublicUrl === 'string' && creatorPublicUrl
        ? { creatorPublicUrl: appendUtm(creatorPublicUrl, utm) }
        : {}),
    },
  };
}

/**
 * Route a recipient's link variables through the signed click-redirect so each
 * click is logged against this exact send (`logId`).
 *
 * Runs AFTER `withChannelUtm`, so the UTM-tagged destination is preserved as
 * the redirect's forward path — conversion attribution is unaffected, we just
 * learn who clicked. Only same-origin links (ours) are wrapped; the relative
 * path (with its UTM query) is what the `/r/<token>` route forwards to.
 *
 * With no secret configured the links pass through untouched, so a
 * misconfigured deploy sends working (if untracked) links rather than broken
 * ones.
 */
function withClickTracking(
  recipient: ResolvedRecipient,
  logId: string,
  base: string,
  secret: string,
): ResolvedRecipient {
  if (!secret || !base) return recipient;
  const wrap = (url: unknown): string | undefined => {
    if (typeof url !== 'string' || !url) return undefined;
    const path = frontendRelativePath(base, url);
    if (!path) return undefined;
    const token = signClickToken({ l: logId, p: path }, secret);
    return `${base}/r?t=${token}`;
  };
  const wrappedAction = wrap(recipient.vars.actionUrl);
  const wrappedCreator = wrap(recipient.vars.creatorPublicUrl);
  return {
    ...recipient,
    vars: {
      ...recipient.vars,
      ...(wrappedAction ? { actionUrl: wrappedAction } : {}),
      ...(wrappedCreator ? { creatorPublicUrl: wrappedCreator } : {}),
    },
  };
}

/**
 * Which of several channel failures the job should fail with.
 *
 * A retryable one wins over a permanent one. The job carries a single error,
 * and that error decides whether BullMQ tries again — so if WhatsApp hit a
 * permanent bad-template error while email hit a timeout, raising the
 * permanent one would strand the email that a retry would have delivered.
 * Raising the retryable one costs at most a duplicate attempt at the channel
 * that was never going to work, and that attempt is refused by the claim.
 */
function pickFailureToRaise(failures: unknown[]): unknown {
  return (
    failures.find((err) => !(err instanceof PermanentSendError)) ?? failures[0]
  );
}

export type StepOutcome = {
  channel: NotificationChannel;
  result: 'sent' | 'skipped' | 'failed';
  reason?: SkipReason;
};

/**
 * Delivers one schedule row of one event: the gate chain from the plan.
 *
 * Kept free of BullMQ so it can be driven by the queue worker, the backstop
 * sweep or a test with equal directness.
 */
@Injectable()
export class NotificationStepService {
  private readonly logger = new Logger(NotificationStepService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly brandAccess: BrandAccessService,
    private readonly renderer: NotificationTemplateRenderer,
    private readonly log: NotificationLogService,
    private readonly suppression: EmailSuppressionService,
    private readonly ses: SesMailTransport,
    private readonly whatsapp: WhatsAppCloudTransport,
    private readonly push: WebPushTransport,
    private readonly pushSubscriptions: PushSubscriptionsService,
  ) {}

  /**
   * Until the cutover the engine runs in shadow: every decision is made and
   * recorded, but the legacy notifiers are still the ones actually sending.
   */
  private sendingEnabled(): boolean {
    return notificationsSendingEnabled(this.config);
  }

  async deliver(job: StepJobData): Promise<StepOutcome[]> {
    const definition = getEventDefinition(job.eventKey);
    if (!definition) {
      this.logger.warn(`step for unknown event ${job.eventKey}; ignoring`);
      return [];
    }

    // The row is looked up by offset, never by a row id, so replacing the
    // schedule cannot orphan a delayed job.
    const event = await this.prisma.notificationEvent.findUnique({
      where: { key: job.eventKey },
      select: {
        isActive: true,
        deprecated: true,
        alwaysSend: true,
        emailTemplateId: true,
        whatsappTemplateName: true,
        whatsappSendRecipientName: true,
        whatsappSendActionButton: true,
        whatsappButtons: true,
        schedule: {
          where: { offsetMinutes: job.offsetMinutes },
          select: {
            isActive: true,
            channels: true,
            templateOverrideId: true,
            whatsappTemplateOverride: true,
          },
        },
      },
    });

    if (!event || event.deprecated || !event.isActive) {
      return this.skipAll(job, 'event_inactive');
    }
    const row = event.schedule[0];
    if (!row?.isActive) {
      return this.skipAll(job, 'row_removed');
    }

    // Only delayed rows can be stale enough to need re-checking; an immediate
    // send is about something that just happened.
    if (job.offsetMinutes > 0 && definition.stillRelevant) {
      const relevant = await definition.stillRelevant(
        this.context(),
        job.entityId,
      );
      // null is "I could not find the entity", which the log must not record
      // as restraint: a worker pointed at the wrong database would otherwise
      // look exactly like a healthy one deciding not to nag anybody.
      if (relevant === null) return this.skipAll(job, 'entity_gone');
      if (!relevant) return this.skipAll(job, 'not_relevant');
    }

    const resolved = await definition.resolve(this.context(), job.entityId);
    // null means the entity or its recipient is gone. An empty array is a
    // different answer: the event found its audience and it was nobody — no
    // admin on duty, say — which is not a sign anything is broken.
    if (resolved === null) return this.skipAll(job, 'entity_gone');
    const recipients = Array.isArray(resolved) ? resolved : [resolved];
    if (recipients.length === 0) return this.skipAll(job, 'no_recipient');

    // The job may narrow the row's channels — a broadcast run sends on the
    // subset the admin ticked — but never widen them. The row is re-read at
    // send time precisely so that switching a channel off stops jobs already
    // in flight, and honouring the job's list outright would undo that.
    const channels = job.channels?.length
      ? row.channels.filter((c) => job.channels.includes(c))
      : row.channels;

    const outcomes: StepOutcome[] = [];
    const failures: unknown[] = [];

    // One event may address a group whose size is not known in advance. Each
    // recipient is claimed and logged separately — the log's identity already
    // includes the recipient — so one of them being inactive or unreachable
    // cannot silence the rest.
    for (const recipient of recipients) {
      if (recipient.userId && !(await this.userIsActive(recipient.userId))) {
        outcomes.push(...(await this.skipAll(job, 'user_inactive', recipient)));
        continue;
      }

      // Channels are independent: a WhatsApp failure must not cost the email.
      //
      // deliverChannel records its own failure and rethrows so the job retries,
      // but that throw used to escape this loop — so an SES outage silently took
      // WhatsApp with it, and the comment above was simply untrue. Each channel
      // is tried now, and the failures are re-raised together once every channel
      // has had its turn.
      for (const channel of channels) {
        try {
          outcomes.push(
            await this.deliverChannel(job, channel, recipient, {
              alwaysSend: event.alwaysSend,
              // Job first, then the schedule row, then the event. Only a
              // broadcast sets the job level, where the copy belongs to the
              // run rather than to the standing audience.
              emailTemplateId:
                job.templateOverrideId ??
                row.templateOverrideId ??
                event.emailTemplateId,
              whatsappTemplateName:
                job.whatsappTemplateOverride ??
                row.whatsappTemplateOverride ??
                event.whatsappTemplateName ??
                defaultWhatsAppTemplateName(job.eventKey),
              whatsappBodyVars: definition.whatsappBodyVars ?? [],
              whatsappSendRecipientName: event.whatsappSendRecipientName,
              whatsappSendActionButton: event.whatsappSendActionButton,
              whatsappButtons: parseWhatsAppButtons(event.whatsappButtons),
              suppressWhenViewing: definition.suppressWhenViewing ?? false,
            }),
          );
        } catch (err) {
          failures.push(err);
          outcomes.push({ channel, result: 'failed' });
        }
      }
    }

    if (failures.length > 0) throw pickFailureToRaise(failures);
    return outcomes;
  }

  private async deliverChannel(
    job: StepJobData,
    channel: NotificationChannel,
    recipient: ResolvedRecipient,
    opts: {
      alwaysSend: boolean;
      emailTemplateId: string | null;
      whatsappTemplateName: string;
      /** Keys of the event's vars to render after `{{1}}`. */
      whatsappBodyVars: readonly string[];
      /** Pass the recipient's name as the first body variable ({{1}}). */
      whatsappSendRecipientName: boolean;
      /** Fill a dynamic URL button with the action link. */
      whatsappSendActionButton: boolean;
      /** Explicit dynamic URL buttons by position; overrides the flag above. */
      whatsappButtons: WhatsAppButtonConfig[];
      /** Let the service worker drop this one if its page is already open. */
      suppressWhenViewing: boolean;
    },
  ): Promise<StepOutcome> {
    // Push is the odd one out: it has no address, it has an account with some
    // number of browsers attached. A synthetic one keeps the log's identity
    // intact — one row per user per event per offset, exactly as for the other
    // two channels — while the fan-out across devices happens below it, in the
    // transport. Without this the log would need a row per browser, and the
    // unique constraint that stops a double send would stop meaning anything.
    const address =
      channel === NotificationChannel.EMAIL
        ? recipient.email
        : channel === NotificationChannel.WHATSAPP
          ? recipient.phone
          : recipient.userId
            ? `push:${recipient.userId}`
            : null;
    const claimBase: ClaimInput = {
      eventKey: job.eventKey,
      entityId: job.entityId,
      occurrenceKey: job.occurrenceKey,
      offsetMinutes: job.offsetMinutes,
      channel,
      recipientUserId: recipient.userId,
      recipientProfileType: recipient.profileType ?? null,
      recipientProfileId: recipient.profileId ?? null,
      toAddress: address ?? '',
    };

    if (!address?.trim()) {
      const reason: SkipReason =
        channel === NotificationChannel.EMAIL
          ? 'no_address'
          : channel === NotificationChannel.WHATSAPP
            ? 'no_phone'
            : // Push with no address means no account to address, which is a
              // missing recipient rather than a missing contact detail.
              'no_recipient';
      await this.log.recordSkip({ ...claimBase, skippedReason: reason });
      // Reported as it is recorded. This used to answer 'no_address' for every
      // channel, so a missing phone read back as a missing email.
      return { channel, result: 'skipped', reason };
    }

    if (!opts.alwaysSend && !(await this.optedIn(recipient, channel))) {
      await this.log.recordSkip({ ...claimBase, skippedReason: 'opted_out' });
      return { channel, result: 'skipped', reason: 'opted_out' };
    }

    if (
      channel === NotificationChannel.EMAIL &&
      (await this.suppression.isSuppressed(address))
    ) {
      await this.log.recordSkip({ ...claimBase, skippedReason: 'suppressed' });
      return { channel, result: 'skipped', reason: 'suppressed' };
    }

    // Checked before the claim, not inside the send, so that granting
    // permission later is not refused as a duplicate of the send that found
    // nothing to deliver to.
    if (
      channel === NotificationChannel.PUSH &&
      recipient.userId &&
      (await this.pushSubscriptions.countForUser(recipient.userId)) === 0
    ) {
      await this.log.recordSkip({
        ...claimBase,
        skippedReason: 'no_push_subscription',
      });
      return { channel, result: 'skipped', reason: 'no_push_subscription' };
    }

    const claim = await this.log.claim(claimBase);
    if (!claim.claimed) {
      return { channel, result: 'skipped', reason: undefined };
    }

    if (!this.sendingEnabled()) {
      // Shadow mode: the decision is recorded, the provider is not called.
      await this.log.recordSkip({
        ...claimBase,
        skippedReason: 'sending_disabled',
      });
      return { channel, result: 'skipped', reason: 'sending_disabled' };
    }

    // Email and push render from a template (push derives from the email copy);
    // WhatsApp uses its own Meta template. When the event has no template yet —
    // no bundled file and no admin row — skip rather than fail, so an event can
    // ship before its template is authored in the UI.
    if (
      channel !== NotificationChannel.WHATSAPP &&
      !(await this.renderer.hasTemplate({
        templateId: opts.emailTemplateId,
        templateName: job.eventKey,
        context: recipient.vars,
      }))
    ) {
      await this.log.recordSkip({ ...claimBase, skippedReason: 'no_template' });
      return { channel, result: 'skipped', reason: 'no_template' };
    }

    // Tag the links with UTM parameters so an order placed after this message
    // is attributable in admin: source=notification, medium=the channel,
    // campaign=the event. The order stores these when the buyer checks out.
    const utmTagged = withChannelUtm(recipient, channel, job.eventKey);

    // Route the (UTM-tagged) links through the signed click-redirect so each
    // click is logged against this exact send. The UTM destination is kept as
    // the forward target, so attribution is unaffected.
    const tagged = withClickTracking(
      utmTagged,
      claim.logId,
      frontendBaseUrl(this.config),
      this.config.get<string>('JWT_ACCESS_SECRET') ?? '',
    );

    try {
      const providerMessageId =
        channel === NotificationChannel.EMAIL
          ? await this.sendEmail(job, tagged, address, opts.emailTemplateId)
          : channel === NotificationChannel.WHATSAPP
            ? await this.sendWhatsApp(
                tagged,
                address,
                opts.whatsappTemplateName,
                opts.whatsappBodyVars,
                opts.whatsappSendRecipientName,
                opts.whatsappSendActionButton,
                opts.whatsappButtons,
              )
            : await this.sendPush(job, tagged, opts.emailTemplateId, {
                suppressWhenViewing: opts.suppressWhenViewing,
              });

      await this.log.markSent(claim.logId, {
        providerMessageId: providerMessageId.messageId,
        renderedSubject: providerMessageId.subject,
        templateId: providerMessageId.templateId,
      });
      return { channel, result: 'sent' };
    } catch (err) {
      await this.log.markFailed(claim.logId, err);
      throw err;
    }
  }

  private async sendEmail(
    job: StepJobData,
    recipient: ResolvedRecipient,
    address: string,
    templateId: string | null,
  ): Promise<{
    messageId: string | null;
    subject: string;
    templateId: string | null;
  }> {
    const rendered = await this.renderer.render({
      templateId,
      templateName: job.eventKey,
      context: recipient.vars,
    });

    if (!rendered.subject.trim()) {
      // SES rejects an empty subject outright; failing here names the cause.
      throw new PermanentSendError(
        `template for ${job.eventKey} rendered an empty subject`,
      );
    }

    const messageId = await this.ses.send({
      to: address,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    return {
      messageId,
      subject: rendered.subject,
      templateId: rendered.templateId,
    };
  }

  private async sendWhatsApp(
    recipient: ResolvedRecipient,
    phone: string,
    templateName: string,
    extraBodyVars: readonly string[],
    sendRecipientName: boolean,
    sendActionButton: boolean,
    buttonConfig: WhatsAppButtonConfig[],
  ): Promise<{ messageId: string | null; subject: string; templateId: null }> {
    const base = frontendBaseUrl(this.config);
    const actionUrl = recipient.vars.actionUrl;
    // The parameter count has to match the approved Meta template exactly, or
    // the send is rejected (#132000). By default {{1}} is the recipient's name
    // and the action link fills a dynamic URL button; an admin turns either off
    // for a template whose shape differs. Anything after {{1}} is the event
    // opting in by name (see `whatsappBodyVars`).
    const bodyVars = [
      ...(sendRecipientName
        ? [sanitizeBodyVar(String(recipient.vars.recipientName ?? ''))]
        : []),
      ...extraBodyVars.map((key) =>
        sanitizeBodyVar(String(recipient.vars[key] ?? '')),
      ),
    ];

    // The URL each source supplies, as a frontend-relative path (the Meta button
    // base is `${FRONTEND_URL}/{{1}}`). A source with no value — a creator link
    // on an event with no creator — drops its button rather than sending blank.
    const resolveSource = (source: WhatsAppButtonSource): string | null => {
      const url =
        source === 'creator' ? recipient.vars.creatorPublicUrl : actionUrl;
      return typeof url === 'string' && url ? frontendRelativePath(base, url) : null;
    };

    // Explicit multi-button config wins; otherwise the single action button the
    // flag controls, at index 0.
    const configured = buttonConfig
      .map((b) => {
        const text = resolveSource(b.source);
        return text === null ? null : { index: b.index, text };
      })
      .filter((b): b is { index: number; text: string } => b !== null);

    const buttons =
      configured.length > 0
        ? configured
        : sendActionButton && typeof actionUrl === 'string' && actionUrl
          ? [{ index: 0, text: frontendRelativePath(base, actionUrl) }]
          : [];

    const messageId = await this.whatsapp.send({
      to: phone.replace(/\D/g, ''),
      templateName,
      language:
        this.config.get<string>('WHATSAPP_DEFAULT_LANGUAGE')?.trim() || 'en',
      bodyVars,
      buttons,
    });
    return { messageId, subject: templateName, templateId: null };
  }

  /**
   * Fan the event out to every browser the recipient has.
   *
   * Returns no provider message id, unlike the other two channels: one send
   * touches N push services and gets N responses, and none of them is an
   * identifier a webhook will later quote back. Push has no delivery callback
   * at all — the closest thing is the 410 on a *later* send, which the
   * transport handles by deleting the subscription. So the log row for a push
   * records that it was accepted for delivery and nothing more.
   */
  private async sendPush(
    job: StepJobData,
    recipient: ResolvedRecipient,
    templateId: string | null,
    opts: { suppressWhenViewing: boolean },
  ): Promise<{
    messageId: string | null;
    subject: string;
    templateId: string | null;
  }> {
    if (!recipient.userId) {
      throw new PermanentSendError(
        `push for ${job.eventKey} resolved no user to address`,
      );
    }

    const rendered = await this.renderer.renderPush({
      templateId,
      templateName: job.eventKey,
      context: recipient.vars,
    });

    if (!rendered.title.trim()) {
      // A notification with no title renders as the site name and nothing
      // else, which tells the recipient less than not sending would.
      throw new PermanentSendError(
        `template for ${job.eventKey} rendered an empty push title`,
      );
    }

    try {
      await this.push.sendToUser(recipient.userId, {
        title: rendered.title,
        body: rendered.body,
        url: pushClickUrl(
          recipient.vars.actionUrl,
          frontendBaseUrl(this.config),
        ),
        // One event about one entity collapses into one notification rather
        // than stacking: the second telling you about this order replaces the
        // first, which is what the recipient would want anyway.
        tag: `${job.eventKey}:${job.entityId}`,
        suppressIfVisible: opts.suppressWhenViewing,
      });
    } catch (err) {
      // Translate so the engine's retry decision keeps working: the transport
      // has its own permanent-error type, and `pickFailureToRaise` only knows
      // about this module's.
      if (err instanceof PermanentPushError) {
        throw new PermanentSendError(err.message);
      }
      throw err;
    }

    return {
      messageId: null,
      subject: rendered.title,
      templateId: rendered.templateId,
    };
  }

  /** The existing per-profile opt-in booleans, unchanged. */
  private async optedIn(
    recipient: ResolvedRecipient,
    channel: NotificationChannel,
  ): Promise<boolean> {
    // Staff have no profile row and therefore no preference to consult. Kept
    // explicit on the recipient rather than inferred from a missing
    // profileType, because "no profile" is also what a resolver looks like
    // when it forgot to set one — and that must keep failing closed.
    if (recipient.bypassProfileOptIn) return true;
    if (!recipient.profileType || !recipient.profileId) return false;
    const select =
      channel === NotificationChannel.EMAIL
        ? { emailNotificationsEnabled: true as const }
        : channel === NotificationChannel.WHATSAPP
          ? { whatsappNotificationsEnabled: true as const }
          : { pushNotificationsEnabled: true as const };

    if (recipient.profileType === 'creator') {
      const p = await this.prisma.creatorProfile.findUnique({
        where: { id: recipient.profileId },
        select,
      });
      return readFlag(p, channel);
    }
    if (recipient.profileType === 'agency') {
      const a = await this.prisma.agency.findUnique({
        where: { id: recipient.profileId },
        select,
      });
      return readFlag(a, channel);
    }
    const p = await this.prisma.brandProfile.findUnique({
      where: { id: recipient.profileId },
      select,
    });
    return readFlag(p, channel);
  }

  /** Suspended and deactivated accounts stop receiving mail. */
  private async userIsActive(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { status: true },
    });
    return user?.status === UserStatus.ACTIVE;
  }

  private context(): EventContext {
    return {
      prisma: this.prisma,
      config: this.config,
      brandAccess: this.brandAccess,
      frontendBaseUrl: frontendBaseUrl(this.config),
    };
  }

  private async skipAll(
    job: StepJobData,
    reason: SkipReason,
    recipient?: ResolvedRecipient,
  ): Promise<StepOutcome[]> {
    const outcomes: StepOutcome[] = [];
    for (const channel of job.channels) {
      await this.log.recordSkip({
        eventKey: job.eventKey,
        entityId: job.entityId,
        occurrenceKey: job.occurrenceKey,
        offsetMinutes: job.offsetMinutes,
        channel,
        recipientUserId: recipient?.userId ?? null,
        recipientProfileType: recipient?.profileType ?? null,
        recipientProfileId: recipient?.profileId ?? null,
        toAddress:
          (channel === NotificationChannel.EMAIL
            ? recipient?.email
            : recipient?.phone) ?? '',
        skippedReason: reason,
      });
      outcomes.push({ channel, result: 'skipped', reason });
    }
    return outcomes;
  }
}

function readFlag(
  profile: {
    emailNotificationsEnabled?: boolean;
    whatsappNotificationsEnabled?: boolean;
    pushNotificationsEnabled?: boolean;
  } | null,
  channel: NotificationChannel,
): boolean {
  if (!profile) return false;
  if (channel === NotificationChannel.EMAIL) {
    return profile.emailNotificationsEnabled ?? false;
  }
  if (channel === NotificationChannel.WHATSAPP) {
    return profile.whatsappNotificationsEnabled ?? false;
  }
  // Defaults true on the column, so the fallback here is only reached when the
  // profile row was selected without it — never on the send path.
  return profile.pushNotificationsEnabled ?? false;
}

/**
 * WhatsApp rejects a template parameter containing a newline, a tab, or four or
 * more consecutive spaces — so a brand name or note pasted with a line break
 * would fail the whole message.
 */
export function sanitizeBodyVar(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}
