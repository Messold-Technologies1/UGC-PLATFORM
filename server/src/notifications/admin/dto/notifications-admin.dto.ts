import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  BroadcastAudience,
  NotificationChannel,
  NotificationTemplateCategory,
} from '@prisma/client';

/** 90 days — long enough for a monthly win-back drip (the longest offset the drips use). */
export const MAX_OFFSET_MINUTES = 129600;

/**
 * An optional "override" field the UI leaves blank to mean "use the event's
 * default". The empty input arrives as "" (or whitespace), which would fail the
 * `@IsUUID` / `@Matches` checks and reject the WHOLE schedule save — reverting
 * every row. Normalising it to `null` before validation makes "blank = default"
 * the behaviour the UI already assumes, instead of a silent 400.
 */
const blankToNull = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** One dynamic WhatsApp URL button: which template button, filled by which link. */
export class WhatsAppButtonDto {
  @ApiProperty({
    description: '0-based button position in the approved Meta template.',
    example: 0,
  })
  @IsInt()
  @Min(0)
  @Max(9)
  index!: number;

  @ApiProperty({
    enum: ['action', 'creator'],
    description:
      'Which link fills this button: "action" = the event’s action link; "creator" = the creator’s public profile link.',
  })
  @IsIn(['action', 'creator'])
  source!: 'action' | 'creator';
}

export class UpdateEventDto {
  @ApiPropertyOptional({ description: 'Turn the whole event on or off.' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description: 'Email template used when a row sets no override.',
  })
  @IsOptional()
  @IsUUID()
  emailTemplateId?: string | null;

  @ApiPropertyOptional({
    description:
      'Meta template name. Must match a template approved in WhatsApp Manager; Meta requires ^[a-z0-9_]+$.',
    example: 'order_brief_submitted_for_creator',
  })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @Matches(/^[a-z0-9_]+$/, {
    message:
      'whatsappTemplateName must match ^[a-z0-9_]+$ — that is what Meta accepts.',
  })
  @MaxLength(512)
  whatsappTemplateName?: string | null;

  @ApiPropertyOptional({
    description:
      'Pass the recipient’s name as the WhatsApp {{1}} body variable. Turn off for a Meta template whose body has no {{1}}.',
  })
  @IsOptional()
  @IsBoolean()
  whatsappSendRecipientName?: boolean;

  @ApiPropertyOptional({
    description:
      'Fill a dynamic WhatsApp URL button with this event’s action link. Turn off for a template with no button or a static one.',
  })
  @IsOptional()
  @IsBoolean()
  whatsappSendActionButton?: boolean;

  @ApiPropertyOptional({
    type: [WhatsAppButtonDto],
    description:
      'Explicit dynamic WhatsApp URL buttons, for templates with more than one button or a dynamic button that is not first. When non-empty it defines the buttons in full (the flag above is ignored); static buttons take no entry.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => WhatsAppButtonDto)
  whatsappButtons?: WhatsAppButtonDto[];
}

export class ScheduleRowDto {
  @ApiProperty({
    description: '0 sends immediately. 30 = +30min, 1440 = +24h.',
    example: 0,
  })
  @IsInt()
  @Min(0)
  @Max(MAX_OFFSET_MINUTES)
  offsetMinutes!: number;

  @ApiProperty({ enum: NotificationChannel, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsEnum(NotificationChannel, { each: true })
  channels!: NotificationChannel[];

  @ApiPropertyOptional({
    description:
      'Overrides the event email template for this row. Blank means use the event default.',
  })
  @IsOptional()
  @Transform(blankToNull)
  @IsUUID()
  templateOverrideId?: string | null;

  @ApiPropertyOptional({
    description:
      'Overrides the event WhatsApp template for this row. Blank means use the event default.',
  })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @Matches(/^[a-z0-9_]+$/)
  whatsappTemplateOverride?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReplaceScheduleDto {
  @ApiProperty({ type: () => [ScheduleRowDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ScheduleRowDto)
  rows!: ScheduleRowDto[];
}

export class SaveTemplateDto {
  @ApiProperty({ example: 'order-brief-submitted-for-creator' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({
    enum: NotificationTemplateCategory,
    description:
      'Audience this template is for. Decides the variable palette it is validated against. Settable on create and on update; omit to leave it unchanged.',
  })
  @IsOptional()
  @IsEnum(NotificationTemplateCategory)
  category?: NotificationTemplateCategory | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  subjectHbs!: string;

  @ApiPropertyOptional({
    description:
      'Required unless bodyDoc is sent, in which case the server renders it.',
  })
  @ValidateIf((o: SaveTemplateDto) => o.bodyDoc === undefined)
  @IsString()
  @MinLength(1)
  htmlHbs!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'The visual editor document. When present it is the source of truth: the ' +
      'server renders htmlHbs from it and ignores any htmlHbs sent alongside.',
  })
  @IsOptional()
  @IsObject()
  bodyDoc?: Record<string, unknown>;

  @ApiPropertyOptional({
    description: 'Null derives the plain-text part from the HTML.',
  })
  @IsOptional()
  @IsString()
  textHbs?: string | null;

  @ApiPropertyOptional({
    description:
      'Browser-notification title. Null derives it from the subject. Keep it ' +
      'short — a lock screen shows about 40 characters.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pushTitleHbs?: string | null;

  @ApiPropertyOptional({
    description:
      'Browser-notification body. Null derives it from the plain-text part. ' +
      'Truncated at 120 characters when sent.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  pushBodyHbs?: string | null;

  @ApiPropertyOptional({ description: 'Shown in the version history.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

/** The browser-notification page saves these two fields and nothing else. */
export class SavePushCopyDto {
  @ApiPropertyOptional({
    description: 'Null or empty derives the title from the email subject.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pushTitleHbs?: string | null;

  @ApiPropertyOptional({
    description: 'Null or empty derives the body from the plain-text part.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  pushBodyHbs?: string | null;
}

export class PreviewTemplateDto {
  @ApiPropertyOptional({
    description:
      'Render with this event’s declared examples. Omit to use whatever the template references.',
  })
  @IsOptional()
  @IsString()
  eventKey?: string;

  @ApiPropertyOptional({
    enum: NotificationTemplateCategory,
    description:
      'A not-yet-saved category pick, so the preview resolves its palette. Omit to use the stored one.',
  })
  @IsOptional()
  @IsEnum(NotificationTemplateCategory)
  category?: NotificationTemplateCategory | null;

  @ApiPropertyOptional({
    description:
      'Unsaved subject to render instead of the stored one. Send the draft ' +
      'fields together so the editor can preview edits before they are saved.',
  })
  @IsOptional()
  @IsString()
  subjectHbs?: string;

  @ApiPropertyOptional({ description: 'Unsaved HTML body to render.' })
  @IsOptional()
  @IsString()
  htmlHbs?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'Unsaved visual-editor document. Takes precedence over htmlHbs, so the ' +
      'preview shows exactly what a save would store.',
  })
  @IsOptional()
  @IsObject()
  bodyDoc?: Record<string, unknown>;

  @ApiPropertyOptional({
    description:
      'Unsaved plain text. Null or omitted derives it from the HTML.',
  })
  @IsOptional()
  @IsString()
  textHbs?: string | null;

  @ApiPropertyOptional({
    description:
      'Browser-notification title. Null derives it from the subject. Keep it ' +
      'short — a lock screen shows about 40 characters.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pushTitleHbs?: string | null;

  @ApiPropertyOptional({
    description:
      'Browser-notification body. Null derives it from the plain-text part. ' +
      'Truncated at 120 characters when sent.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  pushBodyHbs?: string | null;
}

export class BackfillDto {
  @ApiProperty({
    description: 'Apply this row to entities that fired the event recently.',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_OFFSET_MINUTES)
  offsetMinutes!: number;

  @ApiPropertyOptional({
    description: 'How far back to look, in days.',
    default: 7,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  withinDays?: number;

  @ApiPropertyOptional({
    description: 'Report the count without enqueueing anything.',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class DeriveTextDto {
  @ApiProperty({ description: 'The HTML body template to derive text from.' })
  @IsString()
  @MinLength(1)
  htmlHbs!: string;
}

export class PreviewDraftDto {
  @ApiProperty({ description: 'The name being typed; resolves the variables.' })
  @IsString()
  @MinLength(1)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  eventKey?: string;

  @ApiPropertyOptional({
    enum: NotificationTemplateCategory,
    description:
      'Category of the template being created, for its variable palette.',
  })
  @IsOptional()
  @IsEnum(NotificationTemplateCategory)
  category?: NotificationTemplateCategory | null;

  @ApiProperty()
  @IsString()
  subjectHbs!: string;

  @ApiPropertyOptional({ description: 'Required unless bodyDoc is sent.' })
  @ValidateIf((o: PreviewDraftDto) => o.bodyDoc === undefined)
  @IsString()
  @MinLength(1)
  htmlHbs!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  bodyDoc?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  textHbs?: string | null;
}

export class SendBroadcastDto {
  @ApiProperty({
    enum: BroadcastAudience,
    description: 'Which standing audience to send to.',
  })
  @IsEnum(BroadcastAudience)
  audience!: BroadcastAudience;

  @ApiProperty({
    enum: NotificationChannel,
    isArray: true,
    description:
      'Channels to send on. May only narrow what the event\u2019s schedule row already allows.',
  })
  @IsArray()
  @ArrayUnique()
  @IsEnum(NotificationChannel, { each: true })
  channels!: NotificationChannel[];

  @ApiPropertyOptional({
    description:
      'Email template for this run. Null falls back to whatever the event points at.',
  })
  @IsOptional()
  @IsUUID()
  emailTemplateId?: string | null;

  @ApiPropertyOptional({
    description: 'Approved Meta template name for the WhatsApp side.',
  })
  @IsOptional()
  @IsString()
  whatsappTemplateName?: string | null;

  @ApiPropertyOptional({ description: 'Shown in the broadcast history.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

/**
 * A reusable custom variable an admin defines in the UI. The `name` is the
 * `{{token}}` usable in any template body; `value` is rendered in its place,
 * the same for every recipient.
 */
export class CreateCustomVariableDto {
  @ApiProperty({
    description:
      'The {{name}} token. Must start with a letter and use only letters, numbers and underscores.',
    example: 'support_email',
  })
  @IsString()
  @MaxLength(64)
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]*$/, {
    message:
      'name must start with a letter and use only letters, numbers and underscores.',
  })
  name!: string;

  @ApiProperty({
    description: 'The value rendered in the variable’s place.',
    example: 'help@gocollab.io',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  value!: string;

  @ApiPropertyOptional({ description: 'Shown to admins; never rendered.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string | null;
}

/** The name is immutable (it is already pasted into templates), so only the value and description change. */
export class UpdateCustomVariableDto {
  @ApiPropertyOptional({
    description: 'The value rendered in the variable’s place.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  value?: string;

  @ApiPropertyOptional({ description: 'Shown to admins; never rendered.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string | null;
}
