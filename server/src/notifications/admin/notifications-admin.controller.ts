import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '../../auth/guards/admin.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { ListNotificationLogsQueryDto } from './dto/list-notification-logs-query.dto';
import {
  NotificationClickQueryDto,
  NotificationClickRecipientsQueryDto,
  NotificationClickSummaryDto,
  NotificationClickRecipientsDto,
  OrderClicksDto,
} from './dto/notification-click-report.dto';
import { OrderNotificationLogDto } from './dto/order-notification-log.dto';
import { NotificationsAdminService } from './notifications-admin.service';
import { NotificationBroadcastService } from '../broadcast/notification-broadcast.service';
import { NotificationCustomVariablesService } from '../custom-variables/notification-custom-variables.service';
import { CATEGORY_VARS } from '../catalog/template-categories';
import {
  BackfillDto,
  CreateCustomVariableDto,
  DeriveTextDto,
  SendBroadcastDto,
  PreviewDraftDto,
  PreviewTemplateDto,
  ReplaceScheduleDto,
  SaveTemplateDto,
  UpdateCustomVariableDto,
  UpdateEventDto,
  SavePushCopyDto,
} from './dto/notifications-admin.dto';

type AuthedRequest = Request & { user: { id: string } };

@ApiTags('Admin - Notifications')
@ApiBearerAuth()
@Controller('admin/notifications')
@UseGuards(JwtAuthGuard, AdminGuard)
export class NotificationsAdminController {
  constructor(
    private readonly service: NotificationsAdminService,
    private readonly broadcasts: NotificationBroadcastService,
    private readonly customVars: NotificationCustomVariablesService,
  ) {}

  // ---- custom variables ----

  @Get('custom-variables')
  @ApiOperation({
    summary: 'List admin-defined custom variables usable in any template',
  })
  listCustomVariables() {
    return this.customVars.list();
  }

  @Post('custom-variables')
  @ApiOperation({ summary: 'Create a custom variable' })
  createCustomVariable(
    @Body() dto: CreateCustomVariableDto,
    @Req() req: AuthedRequest,
  ) {
    return this.customVars.create(dto, req.user.id);
  }

  @Patch('custom-variables/:id')
  @ApiOperation({ summary: 'Update a custom variable’s value or description' })
  updateCustomVariable(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomVariableDto,
    @Req() req: AuthedRequest,
  ) {
    return this.customVars.update(id, dto, req.user.id);
  }

  @Delete('custom-variables/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a custom variable' })
  async deleteCustomVariable(@Param('id', ParseUUIDPipe) id: string) {
    await this.customVars.remove(id);
  }

  @Get('template-categories')
  @ApiOperation({
    summary:
      'The canonical variable palette for each template category, for the new-template picker and editor',
  })
  templateCategories() {
    return CATEGORY_VARS;
  }

  // ---- events ----

  @Get('events')
  @ApiOperation({
    summary: 'List notification events with their templates and schedule',
  })
  listEvents() {
    return this.service.listEvents();
  }

  @Get('events/:key')
  @ApiOperation({
    summary: 'Event detail including the variables its templates may use',
  })
  @ApiParam({ name: 'key', example: 'order-brief-submitted-for-creator' })
  getEvent(@Param('key') key: string) {
    return this.service.getEvent(key);
  }

  @Patch('events/:key')
  @ApiOperation({
    summary: 'Toggle an event, or change which templates it uses',
  })
  updateEvent(@Param('key') key: string, @Body() dto: UpdateEventDto) {
    return this.service.updateEvent(key, dto);
  }

  @Put('events/:key/schedule')
  @ApiOperation({
    summary: 'Replace the whole schedule for an event',
    description:
      'Replaces every row in one transaction, so re-timing a row cannot collide with its neighbour mid-save.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'A row with an offset was sent for an event that has no relevance check, so a delayed send would notify people who have already acted.',
  })
  replaceSchedule(@Param('key') key: string, @Body() dto: ReplaceScheduleDto) {
    return this.service.replaceSchedule(key, dto);
  }

  @Post('events/:key/backfill')
  @ApiOperation({
    summary:
      'Apply a newly added row to entities that already fired this event',
    description:
      'New rows only affect future events. This applies one to the recent past, using the delivery log as the record of what fired.',
  })
  backfill(@Param('key') key: string, @Body() dto: BackfillDto) {
    return this.service.backfill(key, dto);
  }

  @Post('events/:key/sweep')
  @ApiOperation({
    summary: 'Send this event to entities it was never emitted for',
    description:
      'For events with no moment to emit from — a profile that simply sits unfinished. Pass dryRun to get the count without sending.',
  })
  sweep(@Param('key') key: string, @Query('dryRun') dryRun?: string) {
    return this.service.sweepPopulation(key, dryRun === 'true');
  }

  // ---- templates ----

  @Get('templates')
  @ApiOperation({ summary: 'List email templates' })
  listTemplates() {
    return this.service.listTemplates();
  }

  @Get('push')
  @ApiOperation({
    summary: 'Every template as a browser notification, copy already rendered',
  })
  listPushTemplates() {
    return this.service.listPushTemplates();
  }

  @Put('push/:id')
  @ApiOperation({ summary: 'Save a template’s browser-notification copy' })
  savePushCopy(
    @Param('id') id: string,
    @Body() dto: SavePushCopyDto,
    @Req() req: Request & { user: { id: string } },
  ) {
    return this.service.savePushCopy(id, dto, req.user.id);
  }

  @Get('templates/catalog')
  @ApiOperation({
    summary: 'Event keys and their variables, for the editor picker',
  })
  catalog() {
    return this.service.catalogKeys();
  }

  @Get('templates/:id')
  @ApiOperation({ summary: 'Template content' })
  getTemplate(@Param('id') id: string) {
    return this.service.getTemplate(id);
  }

  @Post('templates')
  @ApiOperation({ summary: 'Create a template' })
  @ApiUnprocessableEntityResponse({
    description:
      'Validation failed; the body lists each issue with its part and kind.',
  })
  createTemplate(@Body() dto: SaveTemplateDto, @Req() req: AuthedRequest) {
    return this.service.saveTemplate(dto, req.user.id);
  }

  @Put('templates/:id')
  @ApiOperation({
    summary: 'Save a template',
    description:
      'Validates before writing, snapshots the previous content as a version, and bumps the version so the edit is live without a restart.',
  })
  @ApiUnprocessableEntityResponse({ description: 'Validation failed.' })
  saveTemplate(
    @Param('id') id: string,
    @Body() dto: SaveTemplateDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.saveTemplate(dto, req.user.id, id);
  }

  @Get('templates/:id/body-doc')
  @ApiOperation({
    summary: 'The template body as a visual-editor document',
    description:
      'Returns the stored document, or reads one back from hand-written HTML. ' +
      'supported=false means the body uses something the editor cannot hold.',
  })
  bodyDoc(@Param('id') id: string) {
    return this.service.bodyDocFor(id);
  }

  @Post('templates/:id/preview')
  @ApiOperation({
    summary: 'Render a template against the event’s example values',
  })
  @ApiOkResponse({
    description: 'Rendered subject, html and text plus the context used.',
  })
  preview(@Param('id') id: string, @Body() dto: PreviewTemplateDto) {
    return this.service.preview(id, dto.eventKey, {
      subjectHbs: dto.subjectHbs,
      htmlHbs: dto.htmlHbs,
      bodyDoc: dto.bodyDoc,
      textHbs: dto.textHbs,
      pushTitleHbs: dto.pushTitleHbs,
      pushBodyHbs: dto.pushBodyHbs,
      category: dto.category,
    });
  }

  @Post('templates/preview')
  @ApiOperation({
    summary: 'Render draft content for a template that has no row yet',
    description:
      'Same rendering as the saved preview, for the create form. Variables ' +
      'resolve from the name being typed.',
  })
  previewDraft(@Body() dto: PreviewDraftDto) {
    return this.service.previewDraft(
      dto.name,
      {
        subjectHbs: dto.subjectHbs,
        htmlHbs: dto.htmlHbs,
        bodyDoc: dto.bodyDoc,
        textHbs: dto.textHbs,
      },
      dto.eventKey,
      dto.category,
    );
  }

  @Post('templates/derive-text')
  @ApiOperation({
    summary: 'Plain-text template implied by a block of HTML',
    description:
      'Used by the editor to keep the plain-text part in step with the HTML, ' +
      'including for a template that does not exist yet.',
  })
  deriveText(@Body() dto: DeriveTextDto) {
    return this.service.deriveText(dto.htmlHbs);
  }

  @Get('templates/:id/versions')
  @ApiOperation({ summary: 'Version history' })
  listVersions(@Param('id') id: string) {
    return this.service.listVersions(id);
  }

  @Post('templates/:id/revert/:version')
  @ApiOperation({
    summary: 'Restore a previous version',
    description:
      'Goes through the same validation as a save, since the event’s variables may have changed since.',
  })
  revert(
    @Param('id') id: string,
    @Param('version', ParseIntPipe) version: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.revert(id, version, req.user.id);
  }

  // ---- logs ----

  @Get('broadcasts/audiences')
  @ApiOperation({
    summary: 'The standing broadcast audiences and their current sizes',
    description:
      'Size is how many profiles the audience matches, not how many messages ' +
      'will arrive: opt-outs, suppressed addresses and missing phone numbers ' +
      'are decided per recipient at send time and recorded in the log.',
  })
  broadcastAudiences() {
    return this.broadcasts.listAudiences();
  }

  @Get('broadcasts')
  @ApiOperation({ summary: 'Past broadcast runs, newest first' })
  listBroadcasts(@Query('take') take?: string) {
    return this.broadcasts.list(take ? Number(take) : undefined);
  }

  @Post('broadcasts')
  @ApiOperation({
    summary: 'Send a broadcast',
    description:
      'Walks the audience onto the bulk queue. Each run gets its own id as the ' +
      'occurrence key, which is what allows the same audience to be messaged ' +
      'again later instead of the delivery log refusing it as a duplicate.',
  })
  sendBroadcast(@Body() dto: SendBroadcastDto, @Req() req: AuthedRequest) {
    return this.broadcasts.send({ ...dto, createdByUserId: req.user.id });
  }

  @Get('logs')
  @ApiOperation({
    summary: 'Delivery log',
    description:
      'Every send and every deliberate skip, so "did they get it, and if not why" is answerable here.',
  })
  listLogs(@Query() query: ListNotificationLogsQueryDto) {
    return this.service.listLogs(query);
  }

  @Get('orders/:orderId/logs')
  @ApiOperation({
    summary: "One order's notifications, grouped by the stage they belong to",
    description:
      'Every send and every deliberate skip for this order, oldest first, ' +
      'with the failure reason on anything that did not arrive. Admin-only: ' +
      "the rows carry both parties' email addresses and phone numbers.",
  })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiOkResponse({ type: OrderNotificationLogDto })
  orderLogs(
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<OrderNotificationLogDto> {
    return this.service.orderDeliveryLog(orderId);
  }

  @Get('click-summary')
  @ApiOperation({
    summary: 'Click report — which events/channels get their button clicked',
  })
  @ApiOkResponse({ type: NotificationClickSummaryDto })
  clickSummary(
    @Query() query: NotificationClickQueryDto,
  ): Promise<NotificationClickSummaryDto> {
    return this.service.clickSummary({ windowDays: query.windowDays });
  }

  @Get('click-recipients')
  @ApiOperation({ summary: 'Who clicked a given event (drill-down)' })
  @ApiOkResponse({ type: NotificationClickRecipientsDto })
  clickRecipients(
    @Query() query: NotificationClickRecipientsQueryDto,
  ): Promise<NotificationClickRecipientsDto> {
    return this.service.clickRecipients({
      eventKey: query.eventKey,
      channel: query.channel,
      windowDays: query.windowDays,
    });
  }

  @Get('order-clicks')
  @ApiOperation({
    summary: 'Orders opened from a notification — which order, event, medium',
  })
  @ApiOkResponse({ type: OrderClicksDto })
  orderClicks(@Query() query: NotificationClickQueryDto): Promise<OrderClicksDto> {
    return this.service.orderClicks({ windowDays: query.windowDays });
  }
}
