import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type {
  CategoryVarPalettes,
  CustomVariable,
  EmailBodyDoc,
  NotificationEventDetail,
  NotificationEventSummary,
  NotificationLogPage,
  OrderNotificationLog,
  NotificationTemplateDetail,
  NotificationTemplateSummary,
  PushTemplateSummary,
  SavePushCopyInput,
  SaveTemplateInput,
  ScheduleRow,
  SweepResult,
  BroadcastAudienceInfo,
  BroadcastRun,
  SendBroadcastInput,
  TemplateCategory,
  TemplateDraft,
  TemplatePreview,
  TemplateVersion,
} from "../types";

const N = ENDPOINTS.ADMIN.NOTIFICATIONS;

export async function fetchEvents(): Promise<NotificationEventSummary[]> {
  const { data } = await api.get<NotificationEventSummary[]>(N.EVENTS);
  return data;
}

export async function fetchEvent(
  key: string,
): Promise<NotificationEventDetail> {
  const { data } = await api.get<NotificationEventDetail>(N.EVENT(key));
  return data;
}

export async function updateEvent(
  key: string,
  payload: {
    isActive?: boolean;
    emailTemplateId?: string | null;
    whatsappTemplateName?: string | null;
    whatsappSendRecipientName?: boolean;
    whatsappSendActionButton?: boolean;
    whatsappButtons?: { index: number; source: "action" | "creator" }[];
  },
): Promise<NotificationEventDetail> {
  const { data } = await api.patch<NotificationEventDetail>(
    N.EVENT(key),
    payload,
  );
  return data;
}

export async function replaceSchedule(
  key: string,
  rows: ScheduleRow[],
): Promise<NotificationEventDetail> {
  const { data } = await api.put<NotificationEventDetail>(
    N.EVENT_SCHEDULE(key),
    {
      rows: rows.map((row) => ({
        offsetMinutes: row.offsetMinutes,
        channels: row.channels,
        templateOverrideId: row.templateOverrideId ?? null,
        whatsappTemplateOverride: row.whatsappTemplateOverride ?? null,
        isActive: row.isActive,
      })),
    },
  );
  return data;
}

export async function backfillRow(
  key: string,
  payload: { offsetMinutes: number; withinDays?: number; dryRun?: boolean },
): Promise<{ matched: number; enqueued: number }> {
  const { data } = await api.post<{ matched: number; enqueued: number }>(
    N.EVENT_BACKFILL(key),
    payload,
  );
  return data;
}

export async function sweepEvent(
  key: string,
  dryRun: boolean,
): Promise<SweepResult> {
  const { data } = await api.post<SweepResult>(
    N.EVENT_SWEEP(key),
    {},
    { params: { dryRun: String(dryRun) } },
  );
  return data;
}

export async function fetchTemplates(): Promise<NotificationTemplateSummary[]> {
  const { data } = await api.get<NotificationTemplateSummary[]>(N.TEMPLATES);
  return data;
}

export async function fetchTemplate(
  id: string,
): Promise<NotificationTemplateDetail> {
  const { data } = await api.get<NotificationTemplateDetail>(N.TEMPLATE(id));
  return data;
}

export async function saveTemplate(
  id: string,
  payload: SaveTemplateInput,
): Promise<{ id: string; version: number }> {
  const { data } = await api.put<{ id: string; version: number }>(
    N.TEMPLATE(id),
    payload,
  );
  return data;
}

export async function createTemplate(
  payload: SaveTemplateInput,
): Promise<{ id: string; version: number }> {
  const { data } = await api.post<{ id: string; version: number }>(
    N.TEMPLATES,
    payload,
  );
  return data;
}

/** The body as an editor document, or why it cannot be one. */
export async function fetchTemplateBodyDoc(id: string): Promise<{
  supported: boolean;
  reason?: string;
  doc?: EmailBodyDoc;
}> {
  const { data } = await api.get<{
    supported: boolean;
    reason?: string;
    doc?: EmailBodyDoc;
  }>(N.TEMPLATE_BODY_DOC(id));
  return data;
}

export async function previewTemplate(
  id: string,
  eventKey?: string,
  draft?: TemplateDraft,
): Promise<TemplatePreview> {
  const { data } = await api.post<TemplatePreview>(N.TEMPLATE_PREVIEW(id), {
    eventKey,
    ...(draft ?? {}),
  });
  return data;
}

/** Renders draft content for a template with no row yet, for the create form. */
export async function previewDraftTemplate(payload: {
  name: string;
  eventKey?: string;
  category?: TemplateCategory | null;
  subjectHbs: string;
  /** One of these: a document renders through the server's block styles. */
  htmlHbs?: string;
  bodyDoc?: EmailBodyDoc;
  textHbs?: string | null;
}): Promise<TemplatePreview> {
  const { data } = await api.post<TemplatePreview>(
    N.TEMPLATE_PREVIEW_DRAFT,
    payload,
  );
  return data;
}

/**
 * The plain-text template a block of HTML implies. Server-side so the editor
 * and the send path derive it exactly the same way.
 */
export async function deriveTemplateText(htmlHbs: string): Promise<string> {
  const { data } = await api.post<{ textHbs: string }>(N.TEMPLATE_DERIVE_TEXT, {
    htmlHbs,
  });
  return data.textHbs;
}

export async function fetchTemplateVersions(
  id: string,
): Promise<TemplateVersion[]> {
  const { data } = await api.get<TemplateVersion[]>(N.TEMPLATE_VERSIONS(id));
  return data;
}

export async function revertTemplate(
  id: string,
  version: number,
): Promise<{ id: string; version: number }> {
  const { data } = await api.post<{ id: string; version: number }>(
    N.TEMPLATE_REVERT(id, version),
  );
  return data;
}

export async function fetchLogs(params: {
  eventKey?: string;
  status?: string;
  channel?: string;
  /** Id of the last row on the previous page; the API returns what follows it. */
  cursor?: string;
  take?: number;
}): Promise<NotificationLogPage> {
  const { data } = await api.get<NotificationLogPage>(N.LOGS, { params });
  return data;
}

/**
 * One order's notifications, grouped by the stage they belong to.
 *
 * Separate from `fetchLogs` because it is a different question: that one is a
 * filterable feed of the whole platform, this is the history of a single
 * order, already grouped and already carrying each event's label.
 */
export async function fetchOrderNotificationLog(
  orderId: string,
): Promise<OrderNotificationLog> {
  const { data } = await api.get<OrderNotificationLog>(N.ORDER_LOGS(orderId));
  return data;
}

export async function fetchPushTemplates(): Promise<PushTemplateSummary[]> {
  const { data } = await api.get<PushTemplateSummary[]>(
    ENDPOINTS.ADMIN.NOTIFICATIONS.PUSH_TEMPLATES,
  );
  return data;
}

export async function savePushCopy(
  id: string,
  input: SavePushCopyInput,
): Promise<{ id: string; version: number }> {
  const { data } = await api.put<{ id: string; version: number }>(
    ENDPOINTS.ADMIN.NOTIFICATIONS.PUSH_TEMPLATE(id),
    input,
  );
  return data;
}

export async function fetchBroadcastAudiences(): Promise<
  BroadcastAudienceInfo[]
> {
  const { data } = await api.get<BroadcastAudienceInfo[]>(
    N.BROADCAST_AUDIENCES,
  );
  return data;
}

export async function fetchBroadcasts(): Promise<BroadcastRun[]> {
  const { data } = await api.get<BroadcastRun[]>(N.BROADCASTS);
  return data;
}

export async function sendBroadcast(
  payload: SendBroadcastInput,
): Promise<BroadcastRun> {
  const { data } = await api.post<BroadcastRun>(N.BROADCASTS, payload);
  return data;
}

// ---- custom variables ----

export async function fetchCustomVariables(): Promise<CustomVariable[]> {
  const { data } = await api.get<CustomVariable[]>(N.CUSTOM_VARIABLES);
  return data;
}

export async function createCustomVariable(payload: {
  name: string;
  value: string;
  description?: string | null;
}): Promise<CustomVariable> {
  const { data } = await api.post<CustomVariable>(N.CUSTOM_VARIABLES, payload);
  return data;
}

export async function updateCustomVariable(
  id: string,
  payload: { value?: string; description?: string | null },
): Promise<CustomVariable> {
  const { data } = await api.patch<CustomVariable>(
    N.CUSTOM_VARIABLE(id),
    payload,
  );
  return data;
}

export async function deleteCustomVariable(id: string): Promise<void> {
  await api.delete(N.CUSTOM_VARIABLE(id));
}

/** The canonical variable palette for each template category. */
export async function fetchTemplateCategories(): Promise<CategoryVarPalettes> {
  const { data } = await api.get<CategoryVarPalettes>(N.TEMPLATE_CATEGORIES);
  return data;
}

export async function fetchClickSummary(
  windowDays: number,
): Promise<import("../types").NotificationClickSummary> {
  const { data } = await api.get<import("../types").NotificationClickSummary>(
    N.CLICK_SUMMARY,
    { params: windowDays ? { windowDays } : undefined },
  );
  return data;
}

export async function fetchClickRecipients(params: {
  eventKey: string;
  channel?: string;
  windowDays: number;
}): Promise<import("../types").NotificationClickRecipients> {
  const { data } = await api.get<
    import("../types").NotificationClickRecipients
  >(N.CLICK_RECIPIENTS, {
    params: {
      eventKey: params.eventKey,
      ...(params.channel ? { channel: params.channel } : {}),
      ...(params.windowDays ? { windowDays: params.windowDays } : {}),
    },
  });
  return data;
}

export async function fetchOrderClicks(
  windowDays: number,
): Promise<import("../types").OrderClicks> {
  const { data } = await api.get<import("../types").OrderClicks>(
    N.ORDER_CLICKS,
    { params: windowDays ? { windowDays } : undefined },
  );
  return data;
}
