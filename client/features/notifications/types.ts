export type NotificationChannel = "EMAIL" | "WHATSAPP" | "PUSH";
export type NotificationRecipientRole = "CREATOR" | "BRAND" | "USER";

/**
 * Which part of the product an event comes from, as opposed to who it reaches
 * (`recipient`). Order chat reaches a creator but is an order event; a listing
 * broadcast reaches creators but is a broadcast. Derived server-side from the
 * event key — see `catalog/event-categories.ts`.
 */
export type NotificationEventCategory =
  | "ORDER"
  | "CREATOR"
  | "BRAND"
  | "AGENCY"
  | "BROADCAST"
  | "OTHER";

/** Filter order for the admin screens, widest area first. */
export const NOTIFICATION_EVENT_CATEGORIES: NotificationEventCategory[] = [
  "ORDER",
  "CREATOR",
  "BRAND",
  "AGENCY",
  "BROADCAST",
  "OTHER",
];

export const EVENT_CATEGORY_LABELS: Record<NotificationEventCategory, string> =
  {
    ORDER: "Order",
    CREATOR: "Creator",
    BRAND: "Brand",
    AGENCY: "Agency",
    BROADCAST: "Broadcast",
    OTHER: "Other",
  };

export type NotificationLogStatus =
  | "QUEUED"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED"
  | "SKIPPED"
  | "BOUNCED"
  | "COMPLAINED";

export interface TemplateRef {
  id: string;
  name: string;
}

export interface ScheduleRow {
  id?: string;
  /** 0 sends immediately. 30 = +30min, 1440 = +24h, 10080 = +7d. */
  offsetMinutes: number;
  channels: NotificationChannel[];
  templateOverrideId?: string | null;
  templateOverride?: TemplateRef | null;
  whatsappTemplateOverride?: string | null;
  isActive: boolean;
}

export interface NotificationEventSummary {
  key: string;
  label: string;
  description: string | null;
  recipient: NotificationRecipientRole;
  category: NotificationEventCategory;
  isActive: boolean;
  deprecated: boolean;
  /**
   * False means the event has no relevance check in code, so the API refuses a
   * row with an offset — a delayed send would notify people who already acted.
   */
  supportsDelay: boolean;
  alwaysSend: boolean;
  whatsappTemplateName: string;
  emailTemplate: TemplateRef | null;
  schedule: Pick<ScheduleRow, "offsetMinutes" | "channels" | "isActive">[];
  scheduleCount: number;
}

export interface VarSpec {
  type: "string" | "number" | "date" | "money" | "url";
  example: string;
}

/** A dynamic WhatsApp URL button: which template button position, which link. */
export interface WhatsAppButton {
  /** 0-based button position in the approved Meta template. */
  index: number;
  source: "action" | "creator";
}

export interface NotificationEventDetail extends Omit<
  NotificationEventSummary,
  "schedule" | "scheduleCount"
> {
  /** What this event's templates may interpolate. Drives the variable picker. */
  vars: Record<string, VarSpec>;
  emailTemplateId: string | null;
  /** Pass the recipient's name as the WhatsApp {{1}} body variable. */
  whatsappSendRecipientName: boolean;
  /** Fill a dynamic WhatsApp URL button with this event's action link. */
  whatsappSendActionButton: boolean;
  /** Explicit dynamic WhatsApp URL buttons, by template button position. */
  whatsappButtons: WhatsAppButton[];
  schedule: ScheduleRow[];
  /**
   * True for events with no moment to emit from — a profile that simply sits
   * unfinished. Those can be sent to the entities that pre-date the system.
   */
  canSweep: boolean;
}

export interface SweepResult {
  scanned: number;
  /** Present on a preview. */
  wouldSend?: number;
  /** Present on a real run. */
  enqueued?: number;
  superseded?: number;
}

/** The audience a standalone template is authored for. */
export type TemplateCategory = "CREATOR" | "BRAND" | "AGENCY" | "ORDER";

/** An admin-defined reusable variable with a fixed value, usable in any template. */
export interface CustomVariable {
  id: string;
  name: string;
  value: string;
  description: string | null;
  updatedAt: string;
}

/** The canonical variable palette for each template category. */
export type CategoryVarPalettes = Record<TemplateCategory, Record<string, VarSpec>>;

export interface NotificationTemplateSummary {
  id: string;
  name: string;
  description: string | null;
  category: TemplateCategory | null;
  /**
   * The part of the product this template's mail belongs to. Derived
   * server-side from the event it is wired to, else the category above, else
   * its name — see `catalog/event-categories.ts`. Distinct from `category`,
   * which is only ever set on a standalone template and only decides which
   * variables its editor offers.
   */
  area: NotificationEventCategory;
  isActive: boolean;
  version: number;
  updatedAt: string;
  updatedByUserId: string | null;
  _count: { versions: number };
}

export interface NotificationTemplateDetail {
  id: string;
  name: string;
  description: string | null;
  subjectHbs: string;
  htmlHbs: string;
  /** Present when the body was written in the visual editor. */
  bodyDoc: EmailBodyDoc | null;
  textHbs: string | null;
  /** Browser-notification overrides. Null derives them from the email. */
  pushTitleHbs: string | null;
  pushBodyHbs: string | null;
  referencedVars: string[];
  category: TemplateCategory | null;
  isActive: boolean;
  version: number;
  updatedAt: string;
}

export interface SaveTemplateInput {
  name: string;
  /** Set only on create; chooses the variable palette. */
  category?: TemplateCategory | null;
  description?: string | null;
  subjectHbs: string;
  /** Omitted when bodyDoc is sent: the server renders the HTML from it. */
  htmlHbs?: string;
  bodyDoc?: EmailBodyDoc;
  textHbs?: string | null;
  pushTitleHbs?: string | null;
  pushBodyHbs?: string | null;
  note?: string | null;
}

/**
 * The visual editor's document, as stored and as sent for preview.
 *
 * Deliberately loose: the server owns the schema and re-validates, so mirroring
 * every node type here would be a second definition to keep in step.
 */
export interface EmailBodyDoc {
  type: "doc";
  content?: Array<Record<string, unknown>>;
}

/** One reason a template cannot be saved. */
export interface TemplateIssue {
  part: "subject" | "html" | "text" | "pushTitle" | "pushBody";
  kind:
    | "syntax"
    | "unknown-variable"
    | "unknown-helper"
    | "unknown-partial"
    | "empty-render";
  message: string;
}

export interface TemplatePreview {
  subject: string;
  html: string;
  text: string;
  /** "draft" when the preview rendered unsaved editor content. */
  source: "db" | "disk" | "draft";
  templateId: string | null;
  context: Record<string, string>;
  /** The plain-text template the HTML implies, for keeping the two in step. */
  derivedTextHbs: string;
  /**
   * The browser notification this would produce, rendered by the same code
   * the sender uses — so a blank override previews its fallback rather than
   * an empty box.
   */
  push: { title: string; body: string };
}

/** Unsaved editor content, so the preview can show what is on screen. */
export interface TemplateDraft {
  subjectHbs: string;
  htmlHbs?: string;
  bodyDoc?: EmailBodyDoc;
  textHbs?: string | null;
  pushTitleHbs?: string | null;
  pushBodyHbs?: string | null;
  /** Category of a not-yet-saved template, so its palette resolves in preview. */
  category?: TemplateCategory | null;
}

export interface TemplateVersion {
  id: string;
  version: number;
  note: string | null;
  createdAt: string;
  createdByUserId: string | null;
}

export interface NotificationLogEntry {
  id: string;
  eventKey: string;
  entityId: string;
  occurrenceKey: string;
  offsetMinutes: number;
  channel: NotificationChannel;
  status: NotificationLogStatus;
  toAddress: string;
  renderedSubject: string | null;
  providerMessageId: string | null;
  errorMessage: string | null;
  skippedReason: string | null;
  queuedAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  /** The profile the send was addressed to; null for staff. */
  recipientProfileType: string | null;
  clickCount: number;
  firstClickedAt: string | null;
}

export interface NotificationLogPage {
  items: NotificationLogEntry[];
  nextCursor: string | null;
}

/** Offsets are stored as minutes; the editor shows a value plus a unit. */
export type OffsetUnit = "minutes" | "hours" | "days";

export function splitOffset(minutes: number): {
  value: number;
  unit: OffsetUnit;
} {
  if (minutes === 0) return { value: 0, unit: "minutes" };
  if (minutes % 1440 === 0) return { value: minutes / 1440, unit: "days" };
  if (minutes % 60 === 0) return { value: minutes / 60, unit: "hours" };
  return { value: minutes, unit: "minutes" };
}

export function toMinutes(value: number, unit: OffsetUnit): number {
  if (unit === "days") return value * 1440;
  if (unit === "hours") return value * 60;
  return value;
}

export function formatOffset(minutes: number): string {
  if (minutes === 0) return "Immediately";
  const { value, unit } = splitOffset(minutes);
  const noun = value === 1 ? unit.replace(/s$/, "") : unit;
  return `After ${value} ${noun}`;
}

/**
 * One template seen as a browser notification.
 *
 * `preview` is what would actually arrive, rendered server-side — derived
 * from the email where nobody has written anything, so the list reads the
 * same whether a row is customised or not.
 */
export interface PushTemplateSummary {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  pushTitleHbs: string | null;
  pushBodyHbs: string | null;
  /** Somebody wrote this one, rather than it being derived. */
  customised: boolean;
  preview: { title: string; body: string };
}

export interface SavePushCopyInput {
  pushTitleHbs?: string | null;
  pushBodyHbs?: string | null;
}

export type BroadcastAudienceKey =
  | "CREATORS_WITH_OPEN_TO"
  | "LISTED_CREATORS"
  | "ACTIVE_BRANDS"
  | "ACTIVE_AGENCIES"
  | "ORDERS_AWAITING_PAYMENT";

export type BroadcastStatus = "PENDING" | "SENDING" | "COMPLETED" | "FAILED";

export interface BroadcastAudienceInfo {
  audience: BroadcastAudienceKey;
  eventKey: string;
  label: string;
  description: string;
  /**
   * Profiles the audience matches — NOT messages that will arrive. Opt-outs,
   * suppressed addresses and missing phone numbers are decided per recipient
   * at send time and recorded in the delivery log.
   */
  size: number;
  /**
   * Whether the underlying event is switched on. A switched-off event cannot
   * send — the server refuses rather than queueing jobs that would all skip.
   */
  isActive: boolean;
}

export interface BroadcastRun {
  id: string;
  audience: BroadcastAudienceKey;
  note: string | null;
  emailTemplateId: string | null;
  emailTemplate: { id: string; name: string } | null;
  whatsappTemplateName: string | null;
  channels: NotificationChannel[];
  status: BroadcastStatus;
  matched: number;
  enqueued: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface SendBroadcastInput {
  audience: BroadcastAudienceKey;
  channels: NotificationChannel[];
  note?: string | null;
}

// ─── Click report ────────────────────────────────────────────────
export type NotificationChannelName = "EMAIL" | "WHATSAPP" | "PUSH";

export type NotificationClickSummaryRow = {
  eventKey: string;
  label: string | null;
  channel: NotificationChannelName;
  sent: number;
  clickedRecipients: number;
  totalClicks: number;
  clickRate: number;
};

export type NotificationClickSummary = {
  windowDays: number | null;
  rows: NotificationClickSummaryRow[];
};

export type NotificationClickRecipient = {
  channel: NotificationChannelName;
  recipientProfileType: string | null;
  recipientProfileId: string | null;
  toAddress: string;
  clickCount: number;
  firstClickedAt: string;
  lastClickedAt: string;
};

export type NotificationClickRecipients = {
  eventKey: string;
  recipients: NotificationClickRecipient[];
};

export type OrderClickRow = {
  orderId: string;
  eventKey: string;
  label: string | null;
  channel: NotificationChannelName;
  recipientProfileType: string | null;
  toAddress: string;
  clickCount: number;
  firstClickedAt: string;
  lastClickedAt: string;
};

export type OrderClicks = {
  windowDays: number | null;
  rows: OrderClickRow[];
};

// ---- one order's delivery log ----

/**
 * Where in an order's life a notification belongs. Derived server-side from the
 * event itself — the log does not record what the order's status was when a
 * send went out.
 */
export type OrderNotificationStage =
  | "PLACED"
  | "BRIEF"
  | "SHIPPING"
  | "DELIVERY"
  | "REVISIONS"
  | "ACCEPTANCE"
  | "DISPUTE"
  | "CLOSED"
  | "CHAT"
  | "OTHER";

export interface OrderNotificationLogRow {
  id: string;
  eventKey: string;
  /** Null for an event that has since left the catalog. */
  eventLabel: string | null;
  recipientRole: NotificationRecipientRole | null;
  recipientProfileType: string | null;
  toAddress: string;
  channel: NotificationChannel;
  status: NotificationLogStatus;
  offsetMinutes: number;
  renderedSubject: string | null;
  providerMessageId: string | null;
  /** Why it failed. Set on every FAILED, BOUNCED and COMPLAINED row. */
  errorMessage: string | null;
  /** Why it was deliberately never sent. Set on SKIPPED rows. */
  skippedReason: string | null;
  queuedAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  clickCount: number;
  firstClickedAt: string | null;
}

export interface OrderNotificationStageCounts {
  total: number;
  delivered: number;
  sent: number;
  queued: number;
  failed: number;
  skipped: number;
}

/** Why something the order called for is not in the log. See gap-reasons.ts. */
export type OrderNotificationGapReason =
  | "never_queued"
  | "not_due_yet"
  | "event_inactive"
  | "no_schedule"
  | "stage_set_without_notifying";

export interface OrderNotificationGap {
  eventKey: string;
  eventLabel: string | null;
  recipientRole: NotificationRecipientRole | null;
  /** Null when the whole event could never fire, so no one channel is at fault. */
  channel: NotificationChannel | null;
  offsetMinutes: number | null;
  /** The order's own timestamp that says this moment happened. */
  momentAt: string;
  /** momentAt plus the schedule row's offset. Null with channel. */
  dueAt: string | null;
  reason: OrderNotificationGapReason;
}

export interface OrderNotificationStageGroup {
  stage: OrderNotificationStage;
  label: string;
  isCurrent: boolean;
  counts: OrderNotificationStageCounts;
  rows: OrderNotificationLogRow[];
  /** Notifications this stage called for that are not in the log at all. */
  gaps: OrderNotificationGap[];
  /** Of those, how many were due and never written. */
  neverQueued: number;
}

export interface OrderNotificationLog {
  orderId: string;
  currentStage: OrderNotificationStage;
  totals: OrderNotificationStageCounts;
  /** Oldest stage first. A stage with neither rows nor gaps is omitted. */
  stages: OrderNotificationStageGroup[];
  /** Across every stage: notifications that were due and never written. */
  neverQueued: number;
  /**
   * The oldest row in the whole delivery log — where its history begins.
   * Null when the engine has never logged anything.
   */
  logStartedAt: string | null;
  /**
   * True when part of this order happened before the log began, so its
   * earliest notifications are not in here and were not checked for.
   */
  predatesLog: boolean;
  truncated: boolean;
}
