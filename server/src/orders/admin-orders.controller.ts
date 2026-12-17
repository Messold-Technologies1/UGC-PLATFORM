import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { AdminRejectOrderDto } from './dto/admin-reject-order.dto';
import { AdminBriefActionDto } from './dto/admin-brief-action.dto';
import { AdminForceCancelOrderDto } from './dto/admin-force-cancel-order.dto';
import { AdminSetOrderStageDto } from './dto/admin-set-order-stage.dto';
import { AdminOrderStageResponseDto } from './dto/admin-order-stage-response.dto';
import { AcceptBriefResponseDto } from './dto/accept-brief-response.dto';
import { ResolveDisputeDto } from './dto/resolve-dispute.dto';
import { OrdersService } from './orders.service';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { AdminOrdersListResponseDto } from './dto/admin-orders-list-response.dto';
import { AdminAttributionSummaryDto } from './dto/admin-attribution-summary.dto';
import { AttributionSummaryQueryDto } from './dto/attribution-summary-query.dto';
import { AdminOrderDetailsResponseDto } from './dto/admin-order-details-response.dto';
import { OrderDeliveriesResponseDto } from './dto/order-deliveries-response.dto';
import { RetryDeliveryPreviewResponseDto } from './dto/retry-delivery-preview-response.dto';
import { OrderChatService } from '../order-chat/order-chat.service';
import { ListOrderChatMessagesQueryDto } from '../order-chat/dto/list-order-chat-messages-query.dto';
import { OrderChatMessagesResponseDto } from '../order-chat/dto/order-chat-messages-response.dto';
import { OrderChatStateDto } from '../order-chat/dto/order-chat-state.dto';
import { OrderChatMessageDto } from '../order-chat/dto/order-chat-message.dto';
import { SendOrderChatMessageDto } from '../order-chat/dto/send-order-chat-message.dto';
import { toOrderChatMessageDto } from '../order-chat/order-chat-message.mapper';

@ApiTags('Admin Orders')
@ApiBearerAuth()
@Controller('admin/orders')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminOrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly chat: OrderChatService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List all orders (creator + brand snapshot per row)',
  })
  @ApiOkResponse({ type: AdminOrdersListResponseDto })
  async listOrders(
    @Query() query: ListOrdersQueryDto,
  ): Promise<AdminOrdersListResponseDto> {
    return this.orders.listOrdersForAdmin({
      page: query.page,
      limit: query.limit,
      brandId: query.brandId,
      agencyId: query.agencyId,
      statuses: query.statuses,
      dueToday: query.dueToday,
      inGracePeriod: query.inGracePeriod,
      overdue: query.overdue,
      awaitingProductShipment: query.awaitingProductShipment,
      cancelledBy: query.cancelledBy,
      search: query.search,
    });
  }

  @Get('attribution-summary')
  @ApiOperation({
    summary: 'UTM attribution report — orders + value per source/medium/campaign',
  })
  @ApiOkResponse({ type: AdminAttributionSummaryDto })
  async getAttributionSummary(
    @Query() query: AttributionSummaryQueryDto,
  ): Promise<AdminAttributionSummaryDto> {
    return this.orders.getAttributionSummaryForAdmin({
      windowDays: query.windowDays,
    });
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get order details (admin; excludes brief payload)',
  })
  @ApiOkResponse({ type: AdminOrderDetailsResponseDto })
  async getOrderDetails(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminOrderDetailsResponseDto> {
    return this.orders.getOrderDetailsForAdmin({ orderId: id });
  }

  @Get(':id/deliveries')
  @ApiOperation({
    summary: "List an order's submitted deliveries (admin; original files)",
  })
  @ApiOkResponse({ type: OrderDeliveriesResponseDto })
  async listOrderDeliveries(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderDeliveriesResponseDto> {
    return this.orders.listDeliveriesForAdmin({ orderId: id });
  }

  @Post(':id/deliveries/:deliveryId/retry-preview')
  @ApiOperation({
    summary:
      'Re-arm a delivery whose watermark preview is parked dead/failed (admin)',
    description:
      'A delivery only promotes the order to DELIVERED once its brand-facing ' +
      'preview copies exist. Six failed attempts park it `dead`, which no ' +
      'automatic path will ever pick up again — this is the manual way back ' +
      'in once the cause has been dealt with.',
  })
  @ApiOkResponse({ type: RetryDeliveryPreviewResponseDto })
  async retryDeliveryPreview(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deliveryId', ParseUUIDPipe) deliveryId: string,
  ): Promise<RetryDeliveryPreviewResponseDto> {
    return this.orders.adminRetryDeliveryPreview({
      orderId: id,
      deliveryId,
    });
  }

  @Post(':id/stage')
  @ApiOperation({
    summary:
      "Move an order's stage by hand within the shipping stretch (admin): Brief Accepted / Product Shipped / Product Received, forwards or back",
    description:
      'For parcels the normal flow got wrong — shipped without the courier form filled in, receipt confirmed on the wrong order. ' +
      'Rewrites the stamps the stage is defined by, not just the status column, and sends the same mail / WhatsApp the real transition sends unless `notify` is false. ' +
      'A rollback is always silent. Stages that move money or need content (delivery, acceptance, revisions, refunds, credits, payouts) keep their own endpoints and are refused here.',
  })
  @ApiOkResponse({ type: AdminOrderStageResponseDto })
  async setStage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminSetOrderStageDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<AdminOrderStageResponseDto> {
    return this.orders.adminSetOrderStage({
      orderId: id,
      adminUserId: req.user.id,
      status: dto.status,
      notify: dto.notify ?? true,
      courierName: dto.courierName,
      trackingId: dto.trackingId,
      dispatchDateYmd: dto.dispatchDate,
    });
  }

  @Post(':id/mark-creator-paid')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Mark creator as paid manually (after bank transfer from company account)',
  })
  @ApiNoContentResponse()
  async markCreatorPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.orders.adminMarkCreatorPaymentDone({
      orderId: id,
      adminUserId: req.user.id,
    });
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Mark order REJECTED (refund path); resolves open disputes as RESOLVED_REFUNDED',
  })
  @ApiNoContentResponse()
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminRejectOrderDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.orders.adminRejectOrder({
      orderId: id,
      adminUserId: req.user.id,
      resolutionNotes: dto.resolutionNotes,
    });
  }

  @Post(':id/brief/accept')
  @ApiOperation({
    summary: "Accept the brief on the creator's behalf (support action)",
  })
  @ApiCreatedResponse({ type: AcceptBriefResponseDto })
  async acceptBriefOnBehalf(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<AcceptBriefResponseDto> {
    return this.orders.adminAcceptBriefOnBehalf({
      orderId: id,
      adminUserId: req.user.id,
    });
  }

  @Post(':id/brief/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      "Reject the brief on the creator's behalf (support action); notifies both parties",
  })
  @ApiNoContentResponse()
  async rejectBriefOnBehalf(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminBriefActionDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.orders.adminRejectBriefOnBehalf({
      orderId: id,
      adminUserId: req.user.id,
      note: dto.note,
    });
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      "Cancel the order on the brand's behalf (support action); notifies both parties",
  })
  @ApiNoContentResponse()
  async cancelOnBehalf(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminBriefActionDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.orders.adminCancelOrderOnBehalf({
      orderId: id,
      adminUserId: req.user.id,
      note: dto.note,
    });
  }

  @Post(':id/force-cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Cancel an order at any open stage (admin only); credits the brand wallet and notifies both parties',
    description:
      "Unlike POST :id/cancel, which only works before the creator accepts the brief, this ends an order from any stage it is still open in. The full net amount is credited to the brand's store credit and the order lands on CANCELLED_CREDITED. Refused once the creator has been paid out.",
  })
  @ApiNoContentResponse()
  async forceCancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminForceCancelOrderDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.orders.adminForceCancelOrder({
      orderId: id,
      adminUserId: req.user.id,
      reason: dto.reason,
    });
  }

  @Post(':id/close-dispute')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Close dispute without a refund; order returns to its pre-dispute state (RESOLVED_CLOSED)',
  })
  @ApiNoContentResponse()
  async closeDispute(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDisputeDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.orders.adminCloseDispute({
      orderId: id,
      adminUserId: req.user.id,
      resolutionNotes: dto.resolutionNotes,
    });
  }

  @Post(':id/chat/messages')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Admin posts a message into the order chat (group chat with brand + creator; disputed orders only)',
  })
  @ApiCreatedResponse({ type: OrderChatMessageDto })
  async sendChatMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendOrderChatMessageDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<OrderChatMessageDto> {
    const message = await this.chat.sendMessageAsAdmin({
      orderId: id,
      adminUserId: req.user.id,
      text: dto.text,
      clientMessageId: dto.clientMessageId,
    });
    return toOrderChatMessageDto(message);
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Mark a REJECTED order REFUNDED (the refund itself is issued manually outside the platform) and email the brand.',
  })
  @ApiCreatedResponse({
    schema: {
      type: 'object',
      properties: {
        orderId: { type: 'string' },
        refundedAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  async refund(@Param('id', ParseUUIDPipe) id: string): Promise<{
    orderId: string;
    refundedAt: Date;
  }> {
    return this.orders.adminTriggerRefund({ orderId: id });
  }

  @Get(':id/chat/messages')
  @ApiOperation({ summary: 'List order chat messages (admin; read-only)' })
  @ApiOkResponse({ type: OrderChatMessagesResponseDto })
  async listOrderChatMessages(
    @Param('id', ParseUUIDPipe) orderId: string,
    @Query() query: ListOrderChatMessagesQueryDto,
  ): Promise<OrderChatMessagesResponseDto> {
    const { items, nextCursor } = await this.chat.listMessagesForAdmin({
      orderId,
      limit: query.limit ?? 20,
      cursor: query.cursor,
    });
    return {
      items: items.map(toOrderChatMessageDto),
      nextCursor,
    };
  }

  @Get(':id/chat/state')
  @ApiOperation({ summary: 'Get order chat read state (admin; read-only)' })
  @ApiOkResponse({ type: OrderChatStateDto })
  async getOrderChatState(
    @Param('id', ParseUUIDPipe) orderId: string,
  ): Promise<OrderChatStateDto> {
    const state = await this.chat.getStateForAdmin({ orderId });
    return {
      orderId: state.orderId,
      brandUserId: state.brandUserId,
      creatorUserId: state.creatorUserId,
      isChatWritable: true,
      brandLastReadMessageId: state.brandLastReadMessageId,
      brandLastReadAt: state.brandLastReadAt?.toISOString(),
      creatorLastReadMessageId: state.creatorLastReadMessageId,
      creatorLastReadAt: state.creatorLastReadAt?.toISOString(),
    };
  }
}
