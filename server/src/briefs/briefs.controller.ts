import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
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
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { RequiredWorkspace } from '../auth/decorators/required-workspace.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { WorkspacePermissionGuard } from '../auth/guards/workspace-permission.guard';
import { BriefsService } from './briefs.service';
import { BriefScriptGeneratorService } from './brief-script-generator.service';
import { BriefFieldOptionsResponseDto } from './dto/brief-field-options-response.dto';
import {
  GenerateBriefScriptDto,
  GeneratedBriefScriptsResponseDto,
} from './dto/generate-brief-script.dto';
import { CreateBriefDto } from './dto/create-brief.dto';
import { CreateBriefResponseDto } from './dto/create-brief-response.dto';
import { UpdateBriefDto } from './dto/update-brief.dto';
import { ReviseBriefForOrderDto } from './dto/revise-brief-for-order.dto';
import { ListBriefsResponseDto } from './dto/list-briefs-response.dto';
import { AttachBriefToOrderDto } from './dto/attach-brief-to-order.dto';
import { AttachBriefToOrdersDto } from './dto/attach-brief-to-orders.dto';
import { AttachBriefToOrdersResponseDto } from './dto/attach-brief-to-orders-response.dto';
import { BriefDto } from './dto/brief.dto';
import {
  PresignBriefProductImageUploadDto,
  PresignBriefProductImageUploadResponseDto,
} from './dto/presign-brief-product-image-upload.dto';
import { brandActorParams } from '../brand-access/brand-actor-params.util';

@ApiTags('Briefs')
@ApiBearerAuth()
@Controller('briefs')
export class BriefsController {
  constructor(
    private readonly briefsService: BriefsService,
    private readonly briefScriptGenerator: BriefScriptGeneratorService,
  ) {}

  @Get('field-options')
  @ApiOperation({
    summary:
      'List allowed values for brief shoot location, duration bucket, content type, and tone style',
    description:
      'Static catalog aligned with Prisma enums (for pickers). Does not require authentication.',
  })
  @ApiOkResponse({ type: BriefFieldOptionsResponseDto })
  getBriefFieldOptions(): BriefFieldOptionsResponseDto {
    return this.briefsService.getBriefFieldOptions();
  }

  @Get()
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({ summary: 'List saved briefs for the authenticated brand' })
  @ApiOkResponse({ type: ListBriefsResponseDto })
  async listBriefs(
    @Req() req: Request & { user: { id: string } },
  ): Promise<ListBriefsResponseDto> {
    const items = await this.briefsService.listBriefsForBrand({
      ...brandActorParams(req),
    });
    return { items };
  }

  @Post('generate-script')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  // An AI call per press, so this is metered tighter than the ordinary brief
  // writes. Enough for a brand to try a few angles, not enough to loop on.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Generate three script options for a brief with AI',
    description:
      'Takes the brief as it stands in the form — nothing has to be saved first — and returns three different takes the brand can pick from and edit. Nothing is stored; the chosen script saves with the brief as ordinary script text. Returns 503 when AI is not configured.',
  })
  @ApiOkResponse({ type: GeneratedBriefScriptsResponseDto })
  async generateScript(
    @Body() dto: GenerateBriefScriptDto,
  ): Promise<GeneratedBriefScriptsResponseDto> {
    const scripts = await this.briefScriptGenerator.generateScripts(dto);
    return { scripts };
  }

  @Post('generate-script/stream')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Generate three scripts with AI, streamed as they are written',
    description:
      'Server-sent events. `delta` frames carry new text for a script by index; a final `done` frame carries the parsed, sanitised scripts, which are what the client should keep. A failure before the stream opens is an ordinary 400/503; after that it can only be reported as an `error` frame, since the status line has already gone.',
  })
  async generateScriptStream(
    @Body() dto: GenerateBriefScriptDto,
    @Res() res: Response,
  ): Promise<void> {
    // Produces the generator, and throws for an unusable brief or missing
    // AI config, while a normal error response is still possible.
    const events = this.briefScriptGenerator.streamScripts(dto);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    // no-transform keeps a compressing proxy from buffering the stream, and
    // X-Accel-Buffering is nginx's own switch for the same thing — without
    // them the whole point of streaming is lost to a buffer upstream.
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      for await (const event of events) {
        if (res.writableEnded) break;
        send(event.type, event);
      }
    } catch (err) {
      // The status line is long gone, so the only way to report this is in
      // the stream. Shape matches the JSON endpoint's body so the client can
      // read either the same way.
      const response =
        err instanceof HttpException ? err.getResponse() : undefined;
      send(
        'error',
        typeof response === 'object' && response !== null
          ? response
          : {
              statusCode: 503,
              error: 'Service Unavailable',
              message: 'Could not generate scripts right now.',
              reason: 'unknown',
            },
      );
    } finally {
      res.end();
    }
  }

  @Post('uploads/presign-product-image')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Create a presigned URL for uploading a brief product image',
    description:
      'Upload to S3 with PUT, then pass the returned key as productImageKey when creating a brief.',
  })
  @ApiOkResponse({ type: PresignBriefProductImageUploadResponseDto })
  async presignProductImageUpload(
    @Body() dto: PresignBriefProductImageUploadDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<PresignBriefProductImageUploadResponseDto> {
    return this.briefsService.presignProductImageUpload({
      ...brandActorParams(req),
      dto,
    });
  }

  @Post(':id/attach-to-order')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Attach a saved brief to an order',
    description:
      'Links an existing saved brief to an order awaiting brief submission and starts the delivery timeline.',
  })
  @ApiNoContentResponse({ description: 'Brief attached to order' })
  async attachBriefToOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachBriefToOrderDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.briefsService.attachBriefToOrder({
      ...brandActorParams(req),
      briefId: id,
      orderId: dto.orderId,
    });
  }

  @Post(':id/attach-to-orders')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Attach a saved brief to multiple orders',
    description:
      'Links an existing saved brief to many orders awaiting brief submission in one action and starts each delivery timeline. Orders are processed independently; the response reports a per-order outcome.',
  })
  @ApiOkResponse({ type: AttachBriefToOrdersResponseDto })
  async attachBriefToOrders(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachBriefToOrdersDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<AttachBriefToOrdersResponseDto> {
    return this.briefsService.attachBriefToOrders({
      ...brandActorParams(req),
      briefId: id,
      orderIds: dto.orderIds,
    });
  }

  @Get(':id')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({ summary: 'Get a saved brief (brand only)' })
  @ApiOkResponse({ type: BriefDto })
  async getBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BriefDto> {
    return this.briefsService.getBriefForBrand({
      ...brandActorParams(req),
      briefId: id,
    });
  }

  @Patch(':id')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @ApiOperation({
    summary: 'Update a saved brief (brand only)',
    description:
      'Updates only the provided fields. Pass a new productImageKey (temp upload key) to replace the product image.',
  })
  @ApiOkResponse({ type: BriefDto })
  async updateBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBriefDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BriefDto> {
    return this.briefsService.updateBrief({
      ...brandActorParams(req),
      briefId: id,
      dto,
    });
  }

  @Post(':id/revise-for-order')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Edit and resubmit the brief on an order',
    description:
      'Available while the order is awaiting the creator\u2019s response (BRIEF_SUBMITTED). Because a saved brief is reusable across orders, the edit is applied to a private copy attached to this order; the saved brief is left untouched. The order keeps its status, its brief-submitted timestamp is reset so the creator\u2019s reminder starts over, and both sides see the brief marked as updated. Returns the revised copy.',
  })
  @ApiOkResponse({ type: BriefDto })
  async reviseBriefForOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviseBriefForOrderDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BriefDto> {
    const { orderId, ...briefFields } = dto;
    return this.briefsService.reviseBriefForOrder({
      ...brandActorParams(req),
      briefId: id,
      orderId,
      dto: briefFields,
    });
  }

  @Delete(':id')
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a saved brief (brand only)',
    description:
      'Permanently deletes a saved brief. Fails if the brief is attached to any order.',
  })
  @ApiNoContentResponse({ description: 'Brief deleted' })
  async deleteBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.briefsService.deleteBrief({
      ...brandActorParams(req),
      briefId: id,
    });
  }

  @Post()
  @RequiredWorkspace('BRAND')
  @UseGuards(JwtAuthGuard, WorkspacePermissionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a saved brief (reusable across orders)' })
  @ApiCreatedResponse({ type: CreateBriefResponseDto })
  async createBrief(
    @Body() dto: CreateBriefDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreateBriefResponseDto> {
    return this.briefsService.createBrief({ ...brandActorParams(req), dto });
  }
}
