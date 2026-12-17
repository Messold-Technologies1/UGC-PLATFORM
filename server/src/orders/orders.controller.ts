import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiNoContentResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequiredWorkspace } from '../auth/decorators/required-workspace.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { WorkspacePermissionGuard } from '../auth/guards/workspace-permission.guard';
import { CreateCheckoutDto } from './dto/create-checkout.dto';
import { CheckoutResponseDto } from './dto/checkout-response.dto';
import { CreateBulkCheckoutDto } from './dto/create-bulk-checkout.dto';
import { BulkCheckoutResponseDto } from './dto/bulk-checkout-response.dto';
import { OrdersService } from './orders.service';
import { SubmitBriefDto } from './dto/submit-brief.dto';
import { RejectBriefDto } from './dto/reject-brief.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { OrderCancellationReasonsResponseDto } from './dto/order-cancellation-reasons-response.dto';
import {
  ORDER_CANCELLATION_REASONS,
  ORDER_CANCELLATION_REASON_LABELS,
  cancellationReasonRequiresNote,
} from './order-cancellation-reasons';
import { OpenDisputeDto } from './dto/open-dispute.dto';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { BrandOrdersListResponseDto } from './dto/brand-orders-list-response.dto';
import { CreatorOrdersListResponseDto } from './dto/creator-orders-list-response.dto';
import { AcceptBriefResponseDto } from './dto/accept-brief-response.dto';
import { MarkProductReceivedResponseDto } from './dto/mark-product-received-response.dto';
import { OrderBriefResponseDto } from './dto/order-brief-response.dto';
import { BrandOrderDetailsResponseDto } from './dto/brand-order-details-response.dto';
import { CreatorOrderDetailsResponseDto } from './dto/creator-order-details-response.dto';
import { PresignDeliveryUploadDto } from './dto/presign-delivery-upload.dto';
import { PresignDeliveryUploadResponseDto } from './dto/presign-delivery-upload-response.dto';
import {
  AbortDeliveryMultipartUploadDto,
  CompleteDeliveryMultipartUploadDto,
  CompleteDeliveryMultipartUploadResponseDto,
  CreateDeliveryMultipartUploadDto,
  CreateDeliveryMultipartUploadResponseDto,
  SignDeliveryMultipartPartDto,
  SignDeliveryMultipartPartResponseDto,
} from './dto/multipart-delivery-upload.dto';
import {
  SubmitDeliveryDto,
  SubmitDeliveryResponseDto,
} from './dto/submit-delivery.dto';
import { CreatorReviewsService } from '../creator-reviews/creator-reviews.service';
import { CreateCreatorRatingReviewDto } from '../creator-reviews/dto/create-creator-rating-review.dto';
import { CreateCreatorRatingReviewResponseDto } from '../creator-reviews/dto/create-creator-rating-review-response.dto';
import { CreatorRatingReviewDto } from '../creator-reviews/dto/creator-rating-review.dto';
import { OrderDeliveriesResponseDto } from './dto/order-deliveries-response.dto';
import { MarkProductShippedDto } from './dto/mark-product-shipped.dto';
import { CreatorDeliveriesResponseDto } from './dto/creator-deliveries-response.dto';
import { RequestRevisionDto } from './dto/request-revision.dto';
import { BuyExtraRevisionsDto } from './dto/buy-extra-revisions.dto';
import { BuyExtraUsageRightsDto } from './dto/buy-extra-usage-rights.dto';
import { OrderRevisionsResponseDto } from './dto/order-revisions-response.dto';
import { brandActorParams } from '../brand-access/brand-actor-params.util';

@ApiTags('Orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly creatorReviewsService: CreatorReviewsService,
  ) {}

  @Get('brand')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'List orders for the authenticated brand (creator snapshot per row)',
  })
  @ApiOkResponse({ type: BrandOrdersListResponseDto })
  async listBrandOrders(
    @Query() query: ListOrdersQueryDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BrandOrdersListResponseDto> {
    return this.ordersService.listOrdersForBrand({
      ...brandActorParams(req),
      page: query.page,
      limit: query.limit,
      status: query.status,
    });
  }

  @Get('brand/:id')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Get order details for the authenticated brand (excludes brief payload)',
  })
  @ApiOkResponse({ type: BrandOrderDetailsResponseDto })
  async getBrandOrderDetails(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BrandOrderDetailsResponseDto> {
    return this.ordersService.getOrderDetailsForBrand({
      orderId: id,
      ...brandActorParams(req),
    });
  }

  @Get('brand/:id/deliveries')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'List submitted deliveries for an order (authenticated brand only)',
  })
  @ApiOkResponse({ type: OrderDeliveriesResponseDto })
  async listBrandOrderDeliveries(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<OrderDeliveriesResponseDto> {
    return this.ordersService.listDeliveriesForBrand({
      orderId: id,
      ...brandActorParams(req),
    });
  }

  @Get('creator')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'List orders for the authenticated creator (excludes awaiting-payment orders; brand snapshot per row)',
  })
  @ApiOkResponse({ type: CreatorOrdersListResponseDto })
  async listCreatorOrders(
    @Query() query: ListOrdersQueryDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorOrdersListResponseDto> {
    return this.ordersService.listOrdersForCreator({
      creatorUserId: req.user.id,
      page: query.page,
      limit: query.limit,
    });
  }

  @Get('creator/deliveries')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'List all deliveries submitted by the authenticated creator (paginated)',
  })
  @ApiOkResponse({ type: CreatorDeliveriesResponseDto })
  async listCreatorDeliveries(
    @Query() query: ListOrdersQueryDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorDeliveriesResponseDto> {
    return this.ordersService.listDeliveriesForCreator({
      creatorUserId: req.user.id,
      page: query.page,
      limit: query.limit,
    });
  }

  @Get('creator/:id')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Get order details for the authenticated creator (excludes brief payload)',
  })
  @ApiOkResponse({ type: CreatorOrderDetailsResponseDto })
  async getCreatorOrderDetails(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorOrderDetailsResponseDto> {
    return this.ordersService.getOrderDetailsForCreator({
      orderId: id,
      creatorUserId: req.user.id,
    });
  }

  @Get(':id/brief')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Get campaign brief for an order (brand owner, creator owner, or admin)',
  })
  @ApiOkResponse({ type: OrderBriefResponseDto })
  async getOrderBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<OrderBriefResponseDto> {
    return this.ordersService.getOrderBrief({
      orderId: id,
      viewerUserId: req.user.id,
    });
  }

  @Post('checkout')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create or reuse platform order + Razorpay order for checkout',
    description:
      'Idempotent within one checkout attempt: repeating a call with the same checkoutSessionKey reuses that attempt’s PENDING_PAYMENT order instead of creating a duplicate. A different key is a different intent and creates a separate order, so a brand can hold several unpaid orders with the same creator.',
  })
  @ApiCreatedResponse({ type: CheckoutResponseDto })
  async createCheckout(
    @Body() dto: CreateCheckoutDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CheckoutResponseDto> {
    return this.ordersService.createCheckout({
      ...brandActorParams(req),
      creatorId: dto.creatorId,
      packageId: dto.packageId,
      addOnIds: dto.addOnIds,
      couponCode: dto.couponCode,
      useCredits: dto.useCredits,
      checkoutSessionKey: dto.checkoutSessionKey,
      metaFbp: dto.metaFbp,
      metaFbc: dto.metaFbc,
      utmSource: dto.utmSource,
      utmMedium: dto.utmMedium,
      utmCampaign: dto.utmCampaign,
    });
  }

  @Post('checkout-bulk')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Bulk checkout: create one order per creator, collect one payment',
    description:
      'Places an order for each item (e.g. creators selected from a wishlist) and returns a single Razorpay order covering the total. Invalid items are skipped and reported in `skipped`. Single-creator checkout is unaffected.',
  })
  @ApiCreatedResponse({ type: BulkCheckoutResponseDto })
  async createBulkCheckout(
    @Body() dto: CreateBulkCheckoutDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BulkCheckoutResponseDto> {
    return this.ordersService.createBulkCheckout({
      ...brandActorParams(req),
      items: dto.items.map((item) => ({
        creatorId: item.creatorId,
        packageId: item.packageId,
        addOnIds: item.addOnIds,
      })),
      couponCode: dto.couponCode,
      metaFbp: dto.metaFbp,
      metaFbc: dto.metaFbc,
      utmSource: dto.utmSource,
      utmMedium: dto.utmMedium,
      utmCampaign: dto.utmCampaign,
    });
  }

  @Post(':id/resume-checkout')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Resume Razorpay checkout for an existing awaiting-payment order',
  })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiOkResponse({ type: CheckoutResponseDto })
  async resumeCheckout(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CheckoutResponseDto> {
    return this.ordersService.resumeCheckout({
      orderId: id,
      ...brandActorParams(req),
    });
  }

  @Post(':id/brief/accept')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Creator accepts the brand-submitted brief (order moves to BRIEF_ACCEPTED; required before delivery uploads)',
  })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiOkResponse({ type: AcceptBriefResponseDto })
  async acceptBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<AcceptBriefResponseDto> {
    return this.ordersService.acceptBrief({
      creatorUserId: req.user.id,
      orderId: id,
    });
  }

  @Post(':id/brief/reject')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Creator rejects the brand-submitted brief with a required note (order moves to REJECTED; both parties are emailed the note)',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Brief rejected' })
  async rejectBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectBriefDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.rejectBrief({
      creatorUserId: req.user.id,
      orderId: id,
      note: dto.note,
    });
  }

  @Get('cancellation-reasons')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'The options the brand picks from when cancelling an order. Served rather than hard-coded in the client so the label the brand reads and the sentence stored on the order cannot drift apart.',
  })
  @ApiOkResponse({ type: OrderCancellationReasonsResponseDto })
  getCancellationReasons(): OrderCancellationReasonsResponseDto {
    return {
      reasons: ORDER_CANCELLATION_REASONS.map((code) => ({
        code,
        label: ORDER_CANCELLATION_REASON_LABELS[code],
        requiresNote: cancellationReasonRequiresNote(code),
      })),
    };
  }

  @Post(':id/cancel')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Brand cancels the order before the creator accepts (allowed while BRIEF_SUBMISSION_PENDING or BRIEF_SUBMITTED); requires one of the options from GET /orders/cancellation-reasons, and a note when that option is OTHER; both parties are emailed',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Order cancelled' })
  async cancelOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.cancelOrderByBrand({
      ...brandActorParams(req),
      orderId: id,
      reasonCode: dto.reasonCode,
      note: dto.note,
    });
  }

  @Post(':id/brief')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Submit campaign brief (starts delivery timeline)' })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Brief submitted' })
  async submitBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitBriefDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.submitBrief({
      ...brandActorParams(req),
      orderId: id,
      briefId: dto.briefId,
    });
  }

  @Post(':id/product-shipment')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Mark physical product shipped to creator (PRODUCT_SHIPPED; only when brief required shipment)',
  })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Shipment recorded; creator notified' })
  async markProductShipped(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkProductShippedDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.markProductShipped({
      ...brandActorParams(req),
      orderId: id,
      courierName: dto.courierName,
      trackingId: dto.trackingId,
      dispatchDateYmd: dto.dispatchDate,
    });
  }

  @Post(':id/product-received')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary:
      'Creator confirms physical product received (PRODUCT_RECEIVED; required before first delivery when shipment applies). Allowed from PRODUCT_SHIPPED and from BRIEF_ACCEPTED, for a parcel that arrived without the brand marking it sent. Starts the delivery clock from now.',
  })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiOkResponse({ type: MarkProductReceivedResponseDto })
  async markProductReceived(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<MarkProductReceivedResponseDto> {
    return this.ordersService.markProductReceived({
      creatorUserId: req.user.id,
      orderId: id,
    });
  }

  @Post(':id/deliveries/presign')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create presigned S3 URLs for delivery uploads' })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiCreatedResponse({ type: PresignDeliveryUploadResponseDto })
  async presignDeliveryUploads(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PresignDeliveryUploadDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<PresignDeliveryUploadResponseDto> {
    return this.ordersService.presignDeliveryUploads({
      orderId: id,
      creatorUserId: req.user.id,
      dto,
    });
  }

  @Post(':id/deliveries/uploads/multipart/create')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Begin a multipart S3 upload for a large delivery asset',
    description:
      'Used for large videos so each part uploads against its own presigned URL, avoiding the single-PUT expiry. Follow with sign-part (per part) then complete.',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiCreatedResponse({ type: CreateDeliveryMultipartUploadResponseDto })
  async createDeliveryMultipartUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateDeliveryMultipartUploadDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreateDeliveryMultipartUploadResponseDto> {
    return this.ordersService.createDeliveryMultipartUpload({
      orderId: id,
      creatorUserId: req.user.id,
      dto,
    });
  }

  @Post(':id/deliveries/uploads/multipart/sign-part')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Presign a single part of a delivery upload' })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiCreatedResponse({ type: SignDeliveryMultipartPartResponseDto })
  async signDeliveryMultipartPart(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SignDeliveryMultipartPartDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<SignDeliveryMultipartPartResponseDto> {
    return this.ordersService.signDeliveryMultipartPart({
      orderId: id,
      creatorUserId: req.user.id,
      dto,
    });
  }

  @Post(':id/deliveries/uploads/multipart/complete')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Finalize a delivery multipart upload once all parts are done',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiCreatedResponse({ type: CompleteDeliveryMultipartUploadResponseDto })
  async completeDeliveryMultipartUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteDeliveryMultipartUploadDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CompleteDeliveryMultipartUploadResponseDto> {
    return this.ordersService.completeDeliveryMultipartUpload({
      orderId: id,
      creatorUserId: req.user.id,
      dto,
    });
  }

  @Post(':id/deliveries/uploads/multipart/abort')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Cancel a delivery multipart upload and discard uploaded parts',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Multipart upload aborted' })
  async abortDeliveryMultipartUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AbortDeliveryMultipartUploadDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.abortDeliveryMultipartUpload({
      orderId: id,
      creatorUserId: req.user.id,
      dto,
    });
  }

  @Post(':id/deliveries')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Submit delivery assets and transition order status (excludes brief)',
  })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiCreatedResponse({ type: SubmitDeliveryResponseDto })
  async submitDelivery(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitDeliveryDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<SubmitDeliveryResponseDto> {
    return this.ordersService.submitDelivery({
      orderId: id,
      creatorUserId: req.user.id,
      dto,
    });
  }

  @Post(':id/revisions/request')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Brand requests revision with optional feedback note (enforces max revisions)',
  })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Revision requested' })
  async requestRevision(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestRevisionDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.requestRevision({
      orderId: id,
      ...brandActorParams(req),
      note: dto.note,
    });
  }

  @Post(':id/revisions/checkout')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Create/reuse a Razorpay checkout to buy extra revisions for an order',
    description:
      'Available once the order has reached its revision cap. Each paid purchase raises the cap by a fixed amount after the payment is captured (webhook).',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiCreatedResponse({ type: CheckoutResponseDto })
  async createRevisionCheckout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BuyExtraRevisionsDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CheckoutResponseDto> {
    return this.ordersService.createRevisionCheckout({
      orderId: id,
      ...brandActorParams(req),
      quantity: dto.quantity,
    });
  }

  @Post(':id/usage-rights/checkout')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Create/reuse a Razorpay checkout to buy extra usage-rights time for a completed order',
    description:
      'Available only after the order is completed. Each paid 30-day block extends the order usage-rights window after the payment is captured (webhook). Non-refundable.',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiCreatedResponse({ type: CheckoutResponseDto })
  async createUsageRightsCheckout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BuyExtraUsageRightsDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CheckoutResponseDto> {
    return this.ordersService.createUsageRightsCheckout({
      orderId: id,
      ...brandActorParams(req),
      quantity: dto.quantity,
    });
  }

  @Post(':id/travel-add-on/checkout')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      "Create/reuse a Razorpay checkout to add the creator's travel add-on to a paid order",
    description:
      'For a brief that asks for an on-location shoot (outdoor / brand-selected location) on an order checked out without travel. Available until the creator accepts the brief; the add-on is folded into the order once the payment is captured (webhook). Non-refundable.',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiCreatedResponse({ type: CheckoutResponseDto })
  async createTravelAddOnCheckout(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CheckoutResponseDto> {
    return this.ordersService.createTravelAddOnCheckout({
      orderId: id,
      ...brandActorParams(req),
    });
  }

  @Get(':id/revisions')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Get revision history for an order (brand, creator, or admin on that order)',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiOkResponse({ type: OrderRevisionsResponseDto })
  async listOrderRevisions(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<OrderRevisionsResponseDto> {
    return this.ordersService.listRevisionsForOrder({
      orderId: id,
      viewerUserId: req.user.id,
    });
  }

  @Post(':id/rating-review')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Brand or agency rates and reviews the creator (allowed when order is ACCEPTED, CREATOR_PAYMENT_DONE, or REJECTED)',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiCreatedResponse({ type: CreateCreatorRatingReviewResponseDto })
  async createOrderRatingReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateCreatorRatingReviewDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreateCreatorRatingReviewResponseDto> {
    return this.creatorReviewsService.createForOrder({
      ...brandActorParams(req),
      orderId: id,
      dto,
    });
  }

  @Get(':id/rating-review')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Get rating/review for an order (brand, creator, or admin)',
  })
  @ApiParam({ name: 'id', description: 'Order ID (UUID)', format: 'uuid' })
  @ApiOkResponse({ type: CreatorRatingReviewDto })
  async getOrderRatingReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorRatingReviewDto | null> {
    return this.creatorReviewsService.getForOrder({
      orderId: id,
      viewerUserId: req.user.id,
    });
  }

  @Post(':id/accept')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Brand accepts delivery (order completed)' })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Accepted' })
  async accept(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.acceptDelivery({
      ...brandActorParams(req),
      orderId: id,
    });
  }

  @Post(':id/disputes/brand')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Brand opens dispute' })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Dispute opened' })
  async openBrandDispute(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OpenDisputeDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.openDispute({
      orderId: id,
      openedBy: 'BRAND',
      openerUserId: req.user.id,
      ...brandActorParams(req),
      reason: dto.reason,
    });
  }

  @Post(':id/disputes/creator')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Creator opens dispute' })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Dispute opened' })
  async openCreatorDispute(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OpenDisputeDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.openDispute({
      orderId: id,
      openedBy: 'CREATOR',
      openerUserId: req.user.id,
      reason: dto.reason,
    });
  }

  @Post(':id/disputes/brand/withdraw')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Brand withdraws its own open dispute' })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Dispute withdrawn' })
  async withdrawBrandDispute(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.withdrawDispute({
      orderId: id,
      openedBy: 'BRAND',
      openerUserId: req.user.id,
      ...brandActorParams(req),
    });
  }

  @Post(':id/disputes/creator/withdraw')
  @RequiredWorkspace('CREATOR')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Creator withdraws its own open dispute' })
  @ApiParam({
    name: 'id',
    description: 'Order ID (UUID)',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Dispute withdrawn' })
  async withdrawCreatorDispute(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.ordersService.withdrawDispute({
      orderId: id,
      openedBy: 'CREATOR',
      openerUserId: req.user.id,
    });
  }
}
