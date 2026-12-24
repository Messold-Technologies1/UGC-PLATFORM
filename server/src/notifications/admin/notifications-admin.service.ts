import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  NotificationChannel,
  NotificationLogStatus,
  type NotificationTemplateCategory,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  NOTIFICATION_EVENTS_BY_KEY,
  defaultWhatsAppTemplateName,
  getEventDefinition,
} from '../catalog/event-catalog';
import type { NotificationVarSpec } from '../catalog/define-events';
import { eventCategory, templateArea } from '../catalog/event-categories';
import { categoryVars } from '../catalog/template-categories';
import { notificationLogRowSelect } from '../log/notification-log-feed';
import {
  STAGE_MOVE_STATUSES,
  expectedOrderNotifications,
  type OrderExpectationFacts,
} from '../catalog/order-expected-notifications';
import {
  ORDER_NOTIFICATION_STAGE_LABELS,
  ORDER_NOTIFICATION_STAGE_SEQUENCE,
  OrderNotificationStage,
  stageForEvent,
  stageForOrderStatus,
} from '../catalog/order-event-stages';
import { TemplateValidatorService } from '../rendering/template-validator.service';
import { NotificationTemplateRenderer } from '../rendering/notification-template-renderer.service';
import { deriveTextHbs } from '../rendering/derive-text';
import {
  EmailBodyDocError,
  renderEmailBodyDoc,
} from '../rendering/email-body-doc';
import {
  emailBodyImportSupport,
  importEmailBodyHtml,
} from '../rendering/email-body-import';
import { NotificationQueueService } from '../queues/notification-queue.service';
import { NotificationSweepService } from '../dispatch/notification-sweep.service';
import { NotificationCustomVariablesService } from '../custom-variables/notification-custom-variables.service';
import { parseWhatsAppButtons } from '../dispatch/whatsapp-buttons';
import type {
  BackfillDto,
  ReplaceScheduleDto,
  SaveTemplateDto,
  UpdateEventDto,
} from './dto/notifications-admin.dto';
import type {
  OrderNotificationGapDto,
  OrderNotificationLogDto,
  OrderNotificationLogRowDto,
  OrderNotificationStageCountsDto,
} from './dto/order-notification-log.dto';

@Injectable()
export class NotificationsAdminService {
  /** See {@link NotificationsAdminService.firstLoggedAt}. */
  private logStart: Promise<Date | null> | null = null;

  private readonly logger = new Logger(NotificationsAdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly validator: TemplateValidatorService,
    private readonly renderer: NotificationTemplateRenderer,
    private readonly queues: NotificationQueueService,
    private readonly sweeps: NotificationSweepService,
    private readonly customVars: NotificationCustomVariablesService,
  ) {}

  // ---------------------------------------------------------------- events

  async listEvents() {
    const rows = await this.prisma.notificationEvent.findMany({
      orderBy: { key: 'asc' },
      select: {
        key: true,
        label: true,
        description: true,
        recipient: true,
        isActive: true,
        deprecated: true,
        supportsDelay: true,
        alwaysSend: true,
        whatsappTemplateName: true,
        emailTemplate: { select: { id: true, name: true } },
        schedule: {
          orderBy: { offsetMinutes: 'asc' },
          select: { offsetMinutes: true, channels: true, isActive: true },
        },
      },
    });

    return rows.map((row) => ({
      ...row,
      whatsappTemplateName:
        row.whatsappTemplateName ?? defaultWhatsAppTemplateName(row.key),
      // Which part of the product the event belongs to, so the admin screens
      // can group ~50 flat keys into the handful of areas people think in.
      category: eventCategory(row.key),
      scheduleCount: row.schedule.length,
    }));
  }

  async getEvent(key: string) {
    const row = await this.prisma.notificationEvent.findUnique({
      where: { key },
      select: {
        key: true,
        label: true,
        description: true,
        recipient: true,
        vars: true,
        isActive: true,
        deprecated: true,
        supportsDelay: true,
        alwaysSend: true,
        emailTemplateId: true,
        whatsappTemplateName: true,
        whatsappSendRecipientName: true,
        whatsappSendActionButton: true,
        whatsappButtons: true,
        emailTemplate: { select: { id: true, name: true } },
        schedule: {
          orderBy: { offsetMinutes: 'asc' },
          select: {
            id: true,
            offsetMinutes: true,
            channels: true,
            isActive: true,
            templateOverrideId: true,
            whatsappTemplateOverride: true,
            templateOverride: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!row) throw new NotFoundException(`Unknown event ${key}`);

    return {
      ...row,
      whatsappTemplateName:
        row.whatsappTemplateName ?? defaultWhatsAppTemplateName(row.key),
      category: eventCategory(row.key),
      // Normalise the JSON to a clean, typed array for the admin UI.
      whatsappButtons: parseWhatsAppButtons(row.whatsappButtons),
      // Events with no moment to emit from can be enrolled instead; the UI
      // shows the backfill control only for those.
      canSweep: Boolean(getEventDefinition(key)?.population),
    };
  }

  async updateEvent(key: string, dto: UpdateEventDto) {
    await this.getEvent(key);

    if (dto.emailTemplateId) {
      const exists = await this.prisma.notificationTemplate.findUnique({
        where: { id: dto.emailTemplateId },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Unknown template');
    }

    await this.prisma.notificationEvent.update({
      where: { key },
      data: {
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.emailTemplateId !== undefined
          ? { emailTemplateId: dto.emailTemplateId }
          : {}),
        ...(dto.whatsappTemplateName !== undefined
          ? { whatsappTemplateName: dto.whatsappTemplateName }
          : {}),
        ...(dto.whatsappSendRecipientName !== undefined
          ? { whatsappSendRecipientName: dto.whatsappSendRecipientName }
          : {}),
        ...(dto.whatsappSendActionButton !== undefined
          ? { whatsappSendActionButton: dto.whatsappSendActionButton }
          : {}),
        ...(dto.whatsappButtons !== undefined
          ? {
              whatsappButtons: dto.whatsappButtons.map((b) => ({
                index: b.index,
                source: b.source,
              })),
            }
          : {}),
      },
    });
    return this.getEvent(key);
  }

  /**
   * Replace the whole schedule in one transaction.
   *
   * Replace-all rather than per-row edits because the offset identifies a row:
   * retiming 24h to 48h one row at a time would collide with an existing 48h
   * row halfway through. Doing it as a set means there is no intermediate state.
   */
  async replaceSchedule(key: string, dto: ReplaceScheduleDto) {
    const event = await this.prisma.notificationEvent.findUnique({
      where: { key },
      select: { key: true, supportsDelay: true, label: true },
    });
    if (!event) throw new NotFoundException(`Unknown event ${key}`);

    const offsets = dto.rows.map((r) => r.offsetMinutes);
    if (new Set(offsets).size !== offsets.length) {
      throw new BadRequestException(
        'Two rows share an offset. Each send time appears once.',
      );
    }

    // The guard from the plan: a delayed row on an event with no relevance
    // check would fire unconditionally — "you haven't accepted the brief" to
    // someone who accepted an hour ago. Refused rather than warned about.
    if (!event.supportsDelay && offsets.some((o) => o > 0)) {
      throw new UnprocessableEntityException(
        `${key} can only send immediately. A delayed row needs a stillRelevant ` +
          `check in the event catalog, otherwise it would notify people who have ` +
          `already acted. Add one in code, then this row can be saved.`,
      );
    }

    for (const row of dto.rows) {
      if (row.templateOverrideId) {
        const exists = await this.prisma.notificationTemplate.findUnique({
          where: { id: row.templateOverrideId },
          select: { id: true },
        });
        if (!exists) {
          throw new BadRequestException(
            `Unknown template for the +${row.offsetMinutes}m row`,
          );
        }
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.notificationSchedule.deleteMany({ where: { eventKey: key } });
      if (dto.rows.length === 0) return;
      await tx.notificationSchedule.createMany({
        data: dto.rows.map((row, i) => ({
          eventKey: key,
          offsetMinutes: row.offsetMinutes,
          channels: row.channels,
          templateOverrideId: row.templateOverrideId ?? null,
          whatsappTemplateOverride: row.whatsappTemplateOverride ?? null,
          isActive: row.isActive ?? true,
          sortOrder: i,
        })),
      });
    });

    return this.getEvent(key);
  }

  /**
   * Apply a newly added row to entities that already fired this event.
   *
   * New rows are not retro-applied by default — adding a +7d row today does
   * nothing for yesterday's orders — which reliably produces a "why did nothing
   * happen" question. The log already records every entity that fired the
   * event, so the backfill is a query over it rather than new bookkeeping.
   */
  async backfill(key: string, dto: BackfillDto) {
    const event = await this.prisma.notificationEvent.findUnique({
      where: { key },
      select: {
        schedule: {
          where: { offsetMinutes: dto.offsetMinutes, isActive: true },
          select: { offsetMinutes: true, channels: true },
        },
      },
    });
    if (!event) throw new NotFoundException(`Unknown event ${key}`);

    const row = event.schedule[0];
    if (!row) {
      throw new BadRequestException(
        `No active row at +${dto.offsetMinutes}m on ${key}`,
      );
    }

    const since = new Date(
      Date.now() - (dto.withinDays ?? 7) * 24 * 60 * 60_000,
    );
    // The immediate row is the record that the event happened for an entity.
    const fired = await this.prisma.notificationLog.findMany({
      where: { eventKey: key, offsetMinutes: 0, queuedAt: { gte: since } },
      distinct: ['entityId', 'occurrenceKey'],
      select: { entityId: true, occurrenceKey: true, queuedAt: true },
    });

    if (dto.dryRun) return { matched: fired.length, enqueued: 0 };

    for (const item of fired) {
      await this.queues.enqueueStep({
        eventKey: key,
        entityId: item.entityId,
        occurrenceKey: item.occurrenceKey,
        // Measured from when the event actually happened, so a 7-day row on a
        // 3-day-old order fires in 4 days, not 7.
        occurredAt: item.queuedAt.toISOString(),
        offsetMinutes: row.offsetMinutes,
        channels: row.channels,
      });
    }

    this.logger.log(
      `backfilled ${key} +${dto.offsetMinutes}m for ${fired.length} entit(ies)`,
    );
    return { matched: fired.length, enqueued: fired.length };
  }

  /**
   * Reach the entities this event can never be emitted for — the profiles that
   * existed before the system did, which no signup ever emitted for.
   *
   * Deliberately a button rather than a cron: on the completion reminder this
   * is the largest send the platform will have done, so it should be a decision
   * with the number in front of you, not something that fires at 10am.
   */
  async sweepPopulation(key: string, dryRun: boolean) {
    const definition = getEventDefinition(key);
    if (!definition) throw new NotFoundException(`Unknown event ${key}`);
    if (!definition.population) {
      throw new BadRequestException(
        `${key} is emitted when it happens, so there is nothing to sweep.`,
      );
    }

    return dryRun
      ? this.sweeps.preview(key, definition.population)
      : this.sweeps.sweep(key, definition.population);
  }

  // ------------------------------------------------------------- templates

  async listTemplates() {
    const rows = await this.prisma.notificationTemplate.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        description: true,
        category: true,
        isActive: true,
        version: true,
        updatedAt: true,
        updatedByUserId: true,
        _count: { select: { versions: true } },
        // Only to place the template in an area. One is enough: a template
        // wired to several events is wired to several events of one area.
        events: { orderBy: { key: 'asc' }, take: 1, select: { key: true } },
      },
    });

    return rows.map(({ events, ...row }) => ({
      ...row,
      // Which part of the product this template's mail belongs to, so the
      // list can be cut the same way the events and the log are.
      area: templateArea({ ...row, events }),
    }));
  }

  /**
   * Every template, as a browser notification.
   *
   * Its own listing rather than a column on the template list, because the
   * question here is different: not "what email is this" but "what does this
   * event look like on a lock screen, and has anyone written it". The
   * rendered copy comes back with each row, derived where nobody has
   * overridden it, so the list answers that without opening anything.
   *
   * Rendered with the event's declared examples, like every other preview, so
   * nothing real is read.
   */
  async listPushTemplates() {
    const rows = await this.prisma.notificationTemplate.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        description: true,
        isActive: true,
        category: true,
        pushTitleHbs: true,
        pushBodyHbs: true,
        subjectHbs: true,
        htmlHbs: true,
        textHbs: true,
      },
    });

    return Promise.all(
      rows.map(async (row) => {
        const vars = await this.varsForTemplate(row.id, row.name, row.category);
        const context: Record<string, string> = {};
        for (const [name, spec] of Object.entries(vars)) {
          context[name] = spec.example;
        }

        let preview: { title: string; body: string };
        try {
          preview = this.renderer.renderPushDraft({
            subjectHbs: row.subjectHbs,
            htmlHbs: row.htmlHbs,
            textHbs: row.textHbs,
            pushTitleHbs: row.pushTitleHbs,
            pushBodyHbs: row.pushBodyHbs,
            context,
          });
        } catch {
          // One unrenderable template must not blank the whole list; the
          // editor will say what is wrong with it.
          preview = { title: '', body: '' };
        }

        return {
          id: row.id,
          name: row.name,
          description: row.description,
          isActive: row.isActive,
          pushTitleHbs: row.pushTitleHbs,
          pushBodyHbs: row.pushBodyHbs,
          /** True when somebody wrote it rather than it being derived. */
          customised: Boolean(row.pushTitleHbs ?? row.pushBodyHbs),
          preview,
        };
      }),
    );
  }

  /**
   * Save only the notification copy.
   *
   * Deliberately not a call to saveTemplate with the email fields echoed back:
   * that would make a page about two fields capable of overwriting the body,
   * and a stale copy held open in another tab would do exactly that on save.
   * This touches the two columns and nothing else.
   *
   * It still versions and validates, because those are properties of the
   * template rather than of the email — a reverted version should restore the
   * notification too, and a typo'd variable renders an empty notification at
   * send time either way.
   */
  async savePushCopy(
    id: string,
    dto: { pushTitleHbs?: string | null; pushBodyHbs?: string | null },
    userId: string,
  ) {
    const existing = await this.getTemplate(id);
    const vars = await this.varsForTemplate(id, existing.name);

    const pushTitleHbs = dto.pushTitleHbs?.trim() || null;
    const pushBodyHbs = dto.pushBodyHbs?.trim() || null;

    const result = this.validator.validate(
      {
        subjectHbs: existing.subjectHbs,
        htmlHbs: existing.htmlHbs,
        textHbs: existing.textHbs,
        pushTitleHbs,
        pushBodyHbs,
      },
      vars,
      this.customVars.snapshot(),
    );
    if (!result.ok) {
      throw new UnprocessableEntityException({
        message: 'Template did not validate',
        issues: result.issues,
      });
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.notificationTemplateVersion.create({
        data: {
          templateId: existing.id,
          version: existing.version,
          subjectHbs: existing.subjectHbs,
          htmlHbs: existing.htmlHbs,
          textHbs: existing.textHbs,
          pushTitleHbs: existing.pushTitleHbs,
          pushBodyHbs: existing.pushBodyHbs,
          note: 'Browser notification copy',
          createdByUserId: userId,
        },
      });
      return tx.notificationTemplate.update({
        where: { id: existing.id },
        data: {
          pushTitleHbs,
          pushBodyHbs,
          referencedVars: result.referencedVars,
          updatedByUserId: userId,
          version: { increment: 1 },
        },
        select: { id: true, version: true },
      });
    });

    this.renderer.invalidate();
    return saved;
  }

  async getTemplate(id: string) {
    const row = await this.prisma.notificationTemplate.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        description: true,
        subjectHbs: true,
        htmlHbs: true,
        bodyDoc: true,
        textHbs: true,
        pushTitleHbs: true,
        pushBodyHbs: true,
        referencedVars: true,
        category: true,
        isActive: true,
        version: true,
        updatedAt: true,
        updatedByUserId: true,
      },
    });
    if (!row) throw new NotFoundException('Unknown template');
    return row;
  }

  /** The union of declared vars across every event that uses this template. */
  /**
   * The variables a template may use: its category's canonical palette, plus
   * the vars of every event it is linked to (or named after). Event vars are
   * layered last, so a linked event's spec wins over the category default.
   *
   * `category === undefined` means "look it up from the row" (the id is known);
   * pass it explicitly — including `null` — to skip the query, which is how the
   * template list avoids one lookup per row and the create path supplies the
   * category the admin just picked, before any row exists.
   */
  private async varsForTemplate(
    templateId: string | null,
    templateName: string,
    category?: NotificationTemplateCategory | null,
  ): Promise<Record<string, NotificationVarSpec>> {
    const usingEvents = await this.prisma.notificationEvent.findMany({
      where: {
        OR: [
          ...(templateId
            ? [
                { emailTemplateId: templateId },
                { schedule: { some: { templateOverrideId: templateId } } },
              ]
            : []),
          { key: templateName },
        ],
      },
      select: { key: true },
    });

    const resolvedCategory =
      category === undefined && templateId
        ? ((
            await this.prisma.notificationTemplate.findUnique({
              where: { id: templateId },
              select: { category: true },
            })
          )?.category ?? null)
        : (category ?? null);

    // The category's canonical palette is the base; a template not linked to
    // anything (a fresh standalone one) is validated against it alone.
    const merged: Record<string, NotificationVarSpec> = {
      ...categoryVars(resolvedCategory),
    };

    // A template not yet attached to anything is validated against the event
    // it is named after, which is how the seeded ones line up.
    const keys = usingEvents.map((e) => e.key);
    for (const key of keys.length > 0 ? keys : [templateName]) {
      const def = getEventDefinition(key);
      if (!def) continue;
      Object.assign(merged, def.vars);
    }
    return merged;
  }

  /**
   * The body HTML a request means.
   *
   * A document always wins over any htmlHbs sent with it: the whole point of
   * the visual editor is that the markup is produced here, under styles the
   * admin cannot reach, so trusting a client-supplied string would hand that
   * back. A malformed document is rejected the same way a malformed template
   * is — loudly, at save time, rather than as a blank email later.
   */
  private bodyHtmlFrom(input: {
    bodyDoc?: Record<string, unknown> | null;
    htmlHbs?: string;
    fallback?: string;
  }): string {
    if (input.bodyDoc) {
      try {
        return renderEmailBodyDoc(input.bodyDoc);
      } catch (error) {
        throw new UnprocessableEntityException({
          message: 'Template did not validate',
          issues: [
            {
              field: 'htmlHbs',
              message:
                error instanceof EmailBodyDocError
                  ? error.message
                  : 'The editor content could not be rendered',
            },
          ],
        });
      }
    }
    return input.htmlHbs ?? input.fallback ?? '';
  }

  /**
   * The document for a template's body, for opening it in the visual editor.
   *
   * A stored document is returned as-is. Without one the HTML is read back,
   * which is how the hand-written templates become editable — but only when it
   * can be done faithfully; a body with a conditional or a data table says so
   * instead, and keeps the HTML editor.
   */
  async bodyDocFor(id: string): Promise<{
    supported: boolean;
    reason?: string;
    doc?: unknown;
  }> {
    const template = await this.getTemplate(id);
    if (template.bodyDoc) return { supported: true, doc: template.bodyDoc };

    const support = emailBodyImportSupport(template.htmlHbs);
    if (!support.supported) return support;
    return { supported: true, doc: importEmailBodyHtml(template.htmlHbs) };
  }

  async saveTemplate(
    dto: SaveTemplateDto,
    userId: string,
    id?: string,
  ): Promise<{ id: string; version: number }> {
    const existing = id ? await this.getTemplate(id) : null;

    if (!existing) {
      const clash = await this.prisma.notificationTemplate.findUnique({
        where: { name: dto.name },
        select: { id: true },
      });
      if (clash)
        throw new ConflictException(`A template named ${dto.name} exists`);
    }

    const htmlHbs = this.bodyHtmlFrom({
      bodyDoc: dto.bodyDoc,
      htmlHbs: dto.htmlHbs,
    });

    // The category decides the variable palette. It is set on create and can be
    // changed on edit; `undefined` means the field was not sent, so keep what is
    // stored, while an explicit value (including null) replaces it.
    const category =
      dto.category !== undefined
        ? dto.category
        : (existing?.category ?? null);

    const vars = await this.varsForTemplate(id ?? null, dto.name, category);
    const result = this.validator.validate(
      { ...dto, htmlHbs },
      vars,
      this.customVars.snapshot(),
    );
    if (!result.ok) {
      // A bad template fails silently at send time, so it never gets saved.
      throw new UnprocessableEntityException({
        message: 'Template did not validate',
        issues: result.issues,
      });
    }

    const data = {
      name: dto.name,
      description: dto.description ?? null,
      subjectHbs: dto.subjectHbs,
      htmlHbs,
      // Clearing it when the body came as HTML is deliberate: the two would
      // otherwise drift, and the stale document would silently win next time
      // the visual editor opened.
      bodyDoc: (dto.bodyDoc ?? null) as
        Prisma.InputJsonValue | typeof Prisma.DbNull,
      textHbs: dto.textHbs ?? null,
      // Empty is the same as absent here: a cleared field in the editor means
      // "go back to deriving it from the email", not "send a blank title".
      pushTitleHbs: dto.pushTitleHbs?.trim() || null,
      pushBodyHbs: dto.pushBodyHbs?.trim() || null,
      referencedVars: result.referencedVars,
      // Set from the DTO on create; on update this is the unchanged existing one.
      category,
      updatedByUserId: userId,
    };

    if (!existing) {
      const created = await this.prisma.notificationTemplate.create({
        data,
        select: { id: true, version: true },
      });
      return created;
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      // Snapshot what is being replaced, so a bad edit is one click from undo.
      await tx.notificationTemplateVersion.create({
        data: {
          templateId: existing.id,
          version: existing.version,
          subjectHbs: existing.subjectHbs,
          htmlHbs: existing.htmlHbs,
          textHbs: existing.textHbs,
          pushTitleHbs: existing.pushTitleHbs,
          pushBodyHbs: existing.pushBodyHbs,
          note: dto.note ?? null,
          createdByUserId: userId,
        },
      });
      return tx.notificationTemplate.update({
        where: { id: existing.id },
        // Bumping the version invalidates the renderer's compiled cache, so the
        // edit is live on the next send without a restart.
        data: { ...data, version: { increment: 1 } },
        select: { id: true, version: true },
      });
    });

    this.renderer.invalidate();
    return saved;
  }

  async listVersions(id: string) {
    await this.getTemplate(id);
    return this.prisma.notificationTemplateVersion.findMany({
      where: { templateId: id },
      orderBy: { version: 'desc' },
      select: {
        id: true,
        version: true,
        note: true,
        createdAt: true,
        createdByUserId: true,
      },
    });
  }

  async revert(id: string, version: number, userId: string) {
    const snapshot = await this.prisma.notificationTemplateVersion.findUnique({
      where: { templateId_version: { templateId: id, version } },
      select: {
        subjectHbs: true,
        htmlHbs: true,
        textHbs: true,
        pushTitleHbs: true,
        pushBodyHbs: true,
      },
    });
    if (!snapshot) throw new NotFoundException(`No version ${version}`);

    const current = await this.getTemplate(id);
    // Reverting goes through save, so the restored content is validated too —
    // the event's variables may have changed since it was written.
    return this.saveTemplate(
      {
        name: current.name,
        description: current.description,
        subjectHbs: snapshot.subjectHbs,
        htmlHbs: snapshot.htmlHbs,
        textHbs: snapshot.textHbs,
        pushTitleHbs: snapshot.pushTitleHbs,
        pushBodyHbs: snapshot.pushBodyHbs,
        note: `Reverted to version ${version}`,
      },
      userId,
      id,
    );
  }

  /**
   * Render with the event's declared examples, so nothing real is needed.
   *
   * With `draft` content the editor previews what is on screen rather than
   * what is stored, which is what makes the preview live. Drafts render through
   * `renderDraft`, which never touches the cache the send path reads.
   *
   * `derivedTextHbs` comes back either way: it is the plain-text *template*
   * that the HTML implies, which the editor offers when the admin has not
   * written one by hand.
   */
  async preview(
    id: string,
    eventKey?: string,
    draft?: {
      subjectHbs?: string;
      htmlHbs?: string;
      bodyDoc?: Record<string, unknown>;
      textHbs?: string | null;
      pushTitleHbs?: string | null;
      pushBodyHbs?: string | null;
      /** A not-yet-saved category pick, so the preview shows its palette. */
      category?: NotificationTemplateCategory | null;
    },
  ) {
    const template = await this.getTemplate(id);
    // `undefined` (the field was not sent) falls back to the stored category.
    const vars = await this.varsForTemplate(
      id,
      eventKey ?? template.name,
      draft?.category,
    );

    const context: Record<string, string> = {};
    for (const [name, spec] of Object.entries(vars)) {
      context[name] = spec.example;
    }

    const htmlHbs = this.bodyHtmlFrom({
      bodyDoc: draft?.bodyDoc,
      htmlHbs: draft?.htmlHbs,
      fallback: template.htmlHbs,
    });
    const usingDraft =
      draft?.subjectHbs !== undefined ||
      draft?.htmlHbs !== undefined ||
      draft?.bodyDoc !== undefined;

    const push = this.renderer.renderPushDraft({
      subjectHbs: draft?.subjectHbs ?? template.subjectHbs,
      htmlHbs,
      textHbs: draft?.textHbs ?? template.textHbs,
      // `undefined` means the editor did not send the field, so fall back to
      // what is stored; an explicit null or '' means the admin cleared it and
      // wants the derived copy back.
      pushTitleHbs:
        draft?.pushTitleHbs === undefined
          ? template.pushTitleHbs
          : draft.pushTitleHbs,
      pushBodyHbs:
        draft?.pushBodyHbs === undefined
          ? template.pushBodyHbs
          : draft.pushBodyHbs,
      context,
    });

    if (usingDraft) {
      const rendered = this.renderer.renderDraft({
        subjectHbs: draft?.subjectHbs ?? template.subjectHbs,
        htmlHbs,
        textHbs: draft?.textHbs ?? null,
        context,
      });
      return {
        ...rendered,
        push,
        source: 'draft' as const,
        templateId: id,
        context,
        derivedTextHbs: deriveTextHbs(htmlHbs),
      };
    }

    const rendered = await this.renderer.render({
      templateId: id,
      templateName: eventKey ?? template.name,
      context,
    });
    return {
      ...rendered,
      push,
      context,
      derivedTextHbs: deriveTextHbs(htmlHbs),
    };
  }

  /**
   * Renders draft content for a template that does not exist yet, so the create
   * form gets the same live preview as the editor. Variables resolve from the
   * name the admin is typing, which is how a seeded template lines up with its
   * event.
   */
  async previewDraft(
    name: string,
    draft: {
      subjectHbs: string;
      htmlHbs?: string;
      bodyDoc?: Record<string, unknown>;
      textHbs?: string | null;
    },
    eventKey?: string,
    category?: NotificationTemplateCategory | null,
  ) {
    const vars = await this.varsForTemplate(
      null,
      eventKey ?? name,
      category ?? null,
    );
    const context: Record<string, string> = {};
    for (const [varName, spec] of Object.entries(vars)) {
      context[varName] = spec.example;
    }

    const htmlHbs = this.bodyHtmlFrom({
      bodyDoc: draft.bodyDoc,
      htmlHbs: draft.htmlHbs,
    });
    const rendered = this.renderer.renderDraft({ ...draft, htmlHbs, context });
    return {
      ...rendered,
      source: 'draft' as const,
      templateId: null,
      context,
      derivedTextHbs: deriveTextHbs(htmlHbs),
    };
  }

  /**
   * The plain-text template a block of HTML implies, with no template row
   * needed — the create form has nothing to look up yet.
   */
  deriveText(htmlHbs: string): { textHbs: string } {
    return { textHbs: deriveTextHbs(htmlHbs) };
  }

  // ------------------------------------------------------------------ logs

  async listLogs(query: {
    eventKey?: string;
    recipientUserId?: string;
    status?: string;
    channel?: NotificationChannel;
    take?: number;
    cursor?: string;
  }) {
    const where: Prisma.NotificationLogWhereInput = {
      ...(query.eventKey ? { eventKey: query.eventKey } : {}),
      ...(query.recipientUserId
        ? { recipientUserId: query.recipientUserId }
        : {}),
      ...(query.status
        ? { status: query.status as Prisma.NotificationLogWhereInput['status'] }
        : {}),
      ...(query.channel ? { channel: query.channel } : {}),
    };

    const take = Math.min(Math.max(query.take ?? 50, 1), 200);
    const rows = await this.prisma.notificationLog.findMany({
      where,
      orderBy: { queuedAt: 'desc' },
      take: take + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      // Shared with the live feed, so a pushed row and a fetched row cannot
      // drift apart into two shapes the page has to tell between.
      select: notificationLogRowSelect,
    });

    const hasMore = rows.length > take;
    return {
      items: hasMore ? rows.slice(0, take) : rows,
      nextCursor: hasMore ? rows[take - 1].id : null,
    };
  }

  /**
   * Every notification this order produced, grouped by the stage it belongs to.
   *
   * Scoped by `entityId`, which for every order event — the chat ones included
   * — is the order's own id, so no new column or write path was needed to make
   * an order answerable on its own.
   *
   * Ordered oldest first, unlike the global log. This is read as a history of
   * one order, so it runs the way the order ran; the global log is a feed of
   * what just happened and stays newest first.
   *
   * Returns the whole thing rather than a page: an order's lifetime is tens of
   * rows, and a reader asking "was the creator ever told" wants the answer on
   * screen, not spread over pages. {@link ORDER_LOG_ROW_CAP} is a guard against
   * a pathological order, not a paging scheme — hence the `truncated` flag,
   * which says so plainly instead of silently showing part of the story.
   */
  async orderDeliveryLog(orderId: string): Promise<OrderNotificationLogDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        // The evidence the gap detection reads: each of these is written by
        // the same transaction that emits the event for its moment.
        paidAt: true,
        placedByAgencyId: true,
        briefSubmittedAt: true,
        briefAcceptedAt: true,
        dispatchedAt: true,
        productReceivedAt: true,
        deliveredAt: true,
        acceptedAt: true,
        acceptedBy: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const found = await this.prisma.notificationLog.findMany({
      where: { entityId: orderId },
      orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
      take: ORDER_LOG_ROW_CAP + 1,
      select: orderNotificationLogSelect,
    });
    const truncated = found.length > ORDER_LOG_ROW_CAP;
    const rows = truncated ? found.slice(0, ORDER_LOG_ROW_CAP) : found;

    const currentStage = stageForOrderStatus(order.status);

    const byStage = new Map<
      OrderNotificationStage,
      OrderNotificationLogRowDto[]
    >();
    for (const row of rows) {
      const definition = NOTIFICATION_EVENTS_BY_KEY[row.eventKey] ?? null;
      const stage = stageForEvent(row.eventKey);
      const list = byStage.get(stage) ?? [];
      list.push({
        ...row,
        eventLabel: definition?.label ?? null,
        recipientRole: definition?.recipient ?? null,
      });
      byStage.set(stage, list);
    }

    const {
      byStage: gapsByStage,
      logStartedAt,
      predatesLog,
    } = await this.orderNotificationGaps(order);

    const stages = ORDER_NOTIFICATION_STAGE_SEQUENCE.filter(
      (stage) => byStage.has(stage) || gapsByStage.has(stage),
    ).map((stage) => {
      const stageRows = byStage.get(stage) ?? [];
      const gaps = gapsByStage.get(stage) ?? [];
      return {
        stage,
        label: ORDER_NOTIFICATION_STAGE_LABELS[stage],
        isCurrent: stage === currentStage,
        counts: countOutcomes(stageRows),
        rows: stageRows,
        gaps,
        neverQueued: gaps.filter((g) => g.reason === 'never_queued').length,
      };
    });

    return {
      orderId,
      currentStage,
      totals: countOutcomes(
        rows.map((r) => r as { status: NotificationLogStatus }),
      ),
      stages,
      neverQueued: stages.reduce((n, s) => n + s.neverQueued, 0),
      logStartedAt,
      predatesLog,
      truncated,
    };
  }

  /**
   * The notifications this order called for that are not in the log at all.
   *
   * Three readings, none of which can be taken from the log rows themselves:
   * what the order's own timestamps say was due, what the admin has the engine
   * configured to send, and which stages support set by hand with
   * notifications switched off.
   *
   * Presence is read from a grouped count over EVERY row for the order, not
   * from the page above, so a log truncated at the cap cannot invent a gap for
   * something that was sent.
   */
  private async orderNotificationGaps(
    order: OrderExpectationFacts & { id: string },
  ): Promise<{
    byStage: Map<OrderNotificationStage, OrderNotificationGapDto[]>;
    logStartedAt: Date | null;
    predatesLog: boolean;
  }> {
    const byStage = new Map<
      OrderNotificationStage,
      OrderNotificationGapDto[]
    >();
    const all = expectedOrderNotifications(order);
    if (all.length === 0) {
      return { byStage, logStartedAt: null, predatesLog: false };
    }

    /**
     * Nothing before the engine's first row can be called missing.
     *
     * The delivery log only exists from the cutover; the notifiers it replaced
     * wrote nothing to it. An order from before then has every timestamp set
     * and no rows at all, so without this every one of its moments would be
     * reported as never sent — on orders where the brand and the creator were
     * in fact emailed, by the system that came before.
     *
     * Filtered per moment rather than per order, so an order that straddles
     * the cutover is judged on the part of its life the engine was there for.
     */
    const logStartedAt = await this.firstLoggedAt();
    const expected = logStartedAt
      ? all.filter((e) => e.momentAt.getTime() >= logStartedAt.getTime())
      : [];
    const predatesLog = expected.length < all.length;
    if (expected.length === 0) return { byStage, logStartedAt, predatesLog };

    const keys = [...new Set(expected.map((e) => e.eventKey))];
    const [events, logged, stageMoves] = await Promise.all([
      this.prisma.notificationEvent.findMany({
        where: { key: { in: keys } },
        select: {
          key: true,
          isActive: true,
          deprecated: true,
          schedule: {
            where: { isActive: true },
            select: { offsetMinutes: true, channels: true },
          },
        },
      }),
      this.prisma.notificationLog.groupBy({
        by: ['eventKey', 'channel', 'offsetMinutes'],
        where: { entityId: order.id, eventKey: { in: keys } },
        _count: { _all: true },
      }),
      this.prisma.orderStageChange.findMany({
        where: {
          orderId: order.id,
          toStatus: { in: [...STAGE_MOVE_STATUSES] },
        },
        orderBy: { createdAt: 'desc' },
        select: { toStatus: true, notified: true },
      }),
    ]);

    const eventsByKey = new Map(events.map((e) => [e.key, e]));
    const sent = new Set(
      logged.map((l) => `${l.eventKey}|${l.channel}|${l.offsetMinutes}`),
    );
    /**
     * The LATEST hand-set move to each stage, which is the one that explains
     * the current timestamp. An admin move writes a dispatch date the admin
     * types, which can pre-date the move itself, so the audit row is matched
     * by stage rather than by comparing clocks.
     */
    const lastMoveNotified = new Map<string, boolean>();
    for (const move of stageMoves) {
      if (!lastMoveNotified.has(move.toStatus)) {
        lastMoveNotified.set(move.toStatus, move.notified);
      }
    }

    const now = Date.now();
    for (const { eventKey, momentAt, silencedByStageMoveTo } of expected) {
      const definition = NOTIFICATION_EVENTS_BY_KEY[eventKey] ?? null;
      const base = {
        eventKey,
        eventLabel: definition?.label ?? null,
        recipientRole: definition?.recipient ?? null,
        momentAt,
      };
      const push = (gap: OrderNotificationGapDto) => {
        const stage = stageForEvent(eventKey);
        byStage.set(stage, [...(byStage.get(stage) ?? []), gap]);
      };

      const event = eventsByKey.get(eventKey);
      if (!event || event.deprecated || !event.isActive) {
        push({
          ...base,
          channel: null,
          offsetMinutes: null,
          dueAt: null,
          reason: 'event_inactive',
        });
        continue;
      }

      const rows = event.schedule.filter((r) => r.channels.length > 0);
      if (rows.length === 0) {
        push({
          ...base,
          channel: null,
          offsetMinutes: null,
          dueAt: null,
          reason: 'no_schedule',
        });
        continue;
      }

      const silenced =
        silencedByStageMoveTo !== undefined &&
        lastMoveNotified.get(silencedByStageMoveTo) === false;

      for (const row of rows) {
        for (const channel of row.channels) {
          if (sent.has(`${eventKey}|${channel}|${row.offsetMinutes}`)) continue;

          const dueAt = new Date(
            momentAt.getTime() + row.offsetMinutes * 60_000,
          );
          push({
            ...base,
            channel,
            offsetMinutes: row.offsetMinutes,
            dueAt,
            reason: silenced
              ? 'stage_set_without_notifying'
              : dueAt.getTime() > now
                ? 'not_due_yet'
                : 'never_queued',
          });
        }
      }
    }

    return { byStage, logStartedAt, predatesLog };
  }

  /**
   * When the delivery log begins: the oldest row in it, or null if the engine
   * has never logged anything at all.
   *
   * Cached for the life of the process because it cannot change — nothing in
   * the codebase deletes a NotificationLog row, so the oldest one stays the
   * oldest one. The promise rather than the value is held, so concurrent first
   * requests share a single read instead of each starting their own.
   *
   * An empty answer is deliberately NOT cached: on a fresh database the engine
   * has simply not sent anything yet, and the next send must not have to wait
   * for a redeploy before gaps are reported again.
   */
  private firstLoggedAt(): Promise<Date | null> {
    if (!this.logStart) {
      this.logStart = this.prisma.notificationLog
        .findFirst({
          orderBy: { queuedAt: 'asc' },
          select: { queuedAt: true },
        })
        .then((row) => {
          if (!row) this.logStart = null;
          return row?.queuedAt ?? null;
        })
        .catch((err) => {
          this.logStart = null;
          throw err;
        });
    }
    return this.logStart;
  }

  /** Catalog keys, for the admin variable picker and template attach dropdown. */
  catalogKeys(): Array<{ key: string; label: string; vars: string[] }> {
    return Object.entries(NOTIFICATION_EVENTS_BY_KEY).map(([key, def]) => ({
      key,
      label: def.label,
      vars: Object.keys(def.vars).sort(),
    }));
  }

  /**
   * Click report: per (event, channel), how many sent messages had their
   * button clicked. "Sent" is the denominator (a skipped/queued row can't be
   * clicked), windowed by sentAt. clickedRecipients counts distinct sent rows
   * with a click; totalClicks counts repeat clicks too.
   */
  async clickSummary(params: { windowDays?: number }): Promise<{
    windowDays: number | null;
    rows: Array<{
      eventKey: string;
      label: string | null;
      channel: NotificationChannel;
      sent: number;
      clickedRecipients: number;
      totalClicks: number;
      clickRate: number;
    }>;
  }> {
    const windowDays =
      params.windowDays && params.windowDays > 0 ? params.windowDays : null;
    const sentWhere: Prisma.NotificationLogWhereInput = {
      sentAt: windowDays
        ? { gte: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000) }
        : { not: null },
    };

    const [sent, clicked] = await Promise.all([
      this.prisma.notificationLog.groupBy({
        by: ['eventKey', 'channel'],
        where: sentWhere,
        _count: { _all: true },
        _sum: { clickCount: true },
        orderBy: { eventKey: 'asc' },
      }),
      this.prisma.notificationLog.groupBy({
        by: ['eventKey', 'channel'],
        where: { ...sentWhere, firstClickedAt: { not: null } },
        _count: { _all: true },
        orderBy: { eventKey: 'asc' },
      }),
    ]);

    const clickedBy = new Map<string, number>();
    for (const c of clicked) {
      clickedBy.set(`${c.eventKey}|${c.channel}`, c._count._all);
    }

    const rows = sent
      .map((s) => {
        const sentCount = s._count._all;
        const clickedRecipients = clickedBy.get(`${s.eventKey}|${s.channel}`) ?? 0;
        return {
          eventKey: s.eventKey,
          label: getEventDefinition(s.eventKey)?.label ?? null,
          channel: s.channel,
          sent: sentCount,
          clickedRecipients,
          totalClicks: s._sum.clickCount ?? 0,
          clickRate:
            sentCount > 0
              ? Math.round((clickedRecipients / sentCount) * 100)
              : 0,
        };
      })
      // Most-clicked first, so the events that engage lead the table.
      .sort(
        (a, b) =>
          b.clickedRecipients - a.clickedRecipients || b.sent - a.sent,
      );

    return { windowDays, rows };
  }

  /** The recipients who clicked a given event (optionally one channel). */
  async clickRecipients(params: {
    eventKey: string;
    channel?: NotificationChannel;
    windowDays?: number;
  }): Promise<{
    eventKey: string;
    recipients: Array<{
      channel: NotificationChannel;
      recipientProfileType: string | null;
      recipientProfileId: string | null;
      toAddress: string;
      clickCount: number;
      firstClickedAt: string;
      lastClickedAt: string;
    }>;
  }> {
    const windowDays =
      params.windowDays && params.windowDays > 0 ? params.windowDays : null;
    const rows = await this.prisma.notificationLog.findMany({
      where: {
        eventKey: params.eventKey,
        firstClickedAt: { not: null },
        ...(params.channel ? { channel: params.channel } : {}),
        ...(windowDays
          ? {
              sentAt: {
                gte: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000),
              },
            }
          : {}),
      },
      orderBy: { lastClickedAt: 'desc' },
      take: 200,
      select: {
        channel: true,
        recipientProfileType: true,
        recipientProfileId: true,
        toAddress: true,
        clickCount: true,
        firstClickedAt: true,
        lastClickedAt: true,
      },
    });

    return {
      eventKey: params.eventKey,
      recipients: rows.map((r) => ({
        channel: r.channel,
        recipientProfileType: r.recipientProfileType,
        recipientProfileId: r.recipientProfileId,
        toAddress: r.toAddress,
        clickCount: r.clickCount,
        firstClickedAt: (r.firstClickedAt ?? new Date()).toISOString(),
        lastClickedAt: (r.lastClickedAt ?? new Date()).toISOString(),
      })),
    };
  }

  /**
   * Orders opened from a notification click. For every `order-*` event the
   * log row's entityId is the order id, so a clicked order-notification tells
   * us "this order was opened from this event, on this channel". One row per
   * clicked (order, event, channel), newest first.
   */
  async orderClicks(params: { windowDays?: number }): Promise<{
    windowDays: number | null;
    rows: Array<{
      orderId: string;
      eventKey: string;
      label: string | null;
      channel: NotificationChannel;
      recipientProfileType: string | null;
      toAddress: string;
      clickCount: number;
      firstClickedAt: string;
      lastClickedAt: string;
    }>;
  }> {
    const windowDays =
      params.windowDays && params.windowDays > 0 ? params.windowDays : null;
    const rows = await this.prisma.notificationLog.findMany({
      where: {
        firstClickedAt: { not: null },
        eventKey: { startsWith: 'order-' },
        ...(windowDays
          ? {
              sentAt: {
                gte: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000),
              },
            }
          : {}),
      },
      orderBy: { lastClickedAt: 'desc' },
      take: 200,
      select: {
        entityId: true,
        eventKey: true,
        channel: true,
        recipientProfileType: true,
        toAddress: true,
        clickCount: true,
        firstClickedAt: true,
        lastClickedAt: true,
      },
    });

    return {
      windowDays,
      rows: rows.map((r) => ({
        orderId: r.entityId,
        eventKey: r.eventKey,
        label: getEventDefinition(r.eventKey)?.label ?? null,
        channel: r.channel,
        recipientProfileType: r.recipientProfileType,
        toAddress: r.toAddress,
        clickCount: r.clickCount,
        firstClickedAt: (r.firstClickedAt ?? new Date()).toISOString(),
        lastClickedAt: (r.lastClickedAt ?? new Date()).toISOString(),
      })),
    };
  }
}

/**
 * How many rows the order view will return before it says it stopped.
 *
 * Far above any real order — the busiest lifetime is a few dozen sends, and
 * chat is already collapsed into one notification per two-minute window — so
 * hitting this means something is wrong, which is exactly when a page that
 * silently showed the first N would mislead.
 */
const ORDER_LOG_ROW_CAP = 500;

/**
 * The order view's columns: the shared feed shape plus the ones that say why
 * something did not arrive — `failedAt` and `errorMessage` for a send the
 * provider rejected, `skippedReason` for one deliberately never made.
 */
const orderNotificationLogSelect = {
  id: true,
  eventKey: true,
  channel: true,
  status: true,
  offsetMinutes: true,
  recipientProfileType: true,
  toAddress: true,
  renderedSubject: true,
  providerMessageId: true,
  errorMessage: true,
  skippedReason: true,
  queuedAt: true,
  sentAt: true,
  deliveredAt: true,
  failedAt: true,
  clickCount: true,
  firstClickedAt: true,
} as const satisfies Prisma.NotificationLogSelect;

/**
 * Tally a set of rows by outcome.
 *
 * The three failure statuses are counted as one number on purpose: to an admin
 * asking whether this order's brand heard about the delivery, a hard bounce, a
 * send error and a spam complaint are the same answer — they did not.
 */
function countOutcomes(
  rows: Array<{ status: NotificationLogStatus }>,
): OrderNotificationStageCountsDto {
  const counts: OrderNotificationStageCountsDto = {
    total: rows.length,
    delivered: 0,
    sent: 0,
    queued: 0,
    failed: 0,
    skipped: 0,
  };
  for (const { status } of rows) {
    switch (status) {
      case NotificationLogStatus.DELIVERED:
      case NotificationLogStatus.READ:
        counts.delivered += 1;
        break;
      case NotificationLogStatus.SENT:
        counts.sent += 1;
        break;
      case NotificationLogStatus.QUEUED:
        counts.queued += 1;
        break;
      case NotificationLogStatus.FAILED:
      case NotificationLogStatus.BOUNCED:
      case NotificationLogStatus.COMPLAINED:
        counts.failed += 1;
        break;
      case NotificationLogStatus.SKIPPED:
        counts.skipped += 1;
        break;
    }
  }
  return counts;
}
