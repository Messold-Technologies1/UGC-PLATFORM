import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { SuperAdminGuard } from '../auth/guards/super-admin.guard';
import {
  BanCreatorDto,
  CreatorBanStatusDto,
} from './dto/admin-creator-ban.dto';
import { CreatorProfileResponseDto } from './dto/creator-profile-response.dto';
import { UpdateCreatorProfileDto } from './dto/update-creator-profile.dto';
import { PendingCreatorsListResponseDto } from './dto/pending-creators-list-response.dto';
import { RejectedCreatorsListResponseDto } from './dto/rejected-creators-list-response.dto';
import { AdminReshuffleResultDto } from './dto/admin-reshuffle-result.dto';
import { CreatorRankingService } from './creator-ranking.service';
import {
  PendingApprovalsQueryDto,
  RejectCreatorProfileDto,
} from './dto/admin-creator-approval.dto';
import {
  AdminBrowseOrderListResponseDto,
  AdminBrowseOrderQueryDto,
  AdminCreatorListItemDto,
  AdminFirstOrderFreeDto,
  AdminSaveBrowseOrderDto,
  AdminCreatorsListQueryDto,
  AdminCreatorsListResponseDto,
  AdminCreatorFilterOptionsDto,
  AdminCreatorSegmentCountsDto,
  AdminCreatorSegmentCountsQueryDto,
  AdminCreatorPublicNameDto,
  AdminCreatorPublicNameResultDto,
} from './dto/admin-creator-list.dto';
import {
  FirstOrderFreeCreatorsQueryDto,
  FirstOrderFreeCreatorsListResponseDto,
} from './dto/first-order-free-creators.dto';
import { CreatorProfileService } from './creator-profile.service';
import { CreatorPayoutDetailsService } from './creator-payout-details.service';
import { AdminCreatorPayoutDetailsDto } from './dto/admin-creator-payout-details.dto';
import { AdminBuildingProfileAnalyticsDto } from './dto/admin-building-profile-analytics.dto';
import {
  AdminCreatorAttributionSummaryDto,
  CreatorAttributionSummaryQueryDto,
} from './dto/admin-creator-attribution-summary.dto';
import { ExportListedCreatorsQueryDto } from './dto/export-listed-creators-query.dto';

@ApiTags('Admin - Creators')
@ApiBearerAuth()
@Controller('admin/creators')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminCreatorController {
  constructor(
    private readonly creatorProfileService: CreatorProfileService,
    private readonly creatorPayoutDetailsService: CreatorPayoutDetailsService,
    private readonly creatorRankingService: CreatorRankingService,
  ) {}

  @Get('segment-counts')
  @ApiOperation({
    summary: 'Counts for each admin creator list segment',
    description:
      'Takes the same search and filters as the list, so the number on a tab ' +
      'is what clicking it returns. With none of them set these are the ' +
      'totals for every segment.',
  })
  @ApiOkResponse({ type: AdminCreatorSegmentCountsDto })
  async getSegmentCounts(
    @Query() query: AdminCreatorSegmentCountsQueryDto,
  ): Promise<AdminCreatorSegmentCountsDto> {
    return this.creatorProfileService.getAdminCreatorSegmentCounts(query);
  }

  @Get('filter-options')
  @ApiOperation({
    summary: 'Niches and cities present across creators, for the filter menus',
  })
  @ApiOkResponse({ type: AdminCreatorFilterOptionsDto })
  async getFilterOptions(): Promise<AdminCreatorFilterOptionsDto> {
    return this.creatorProfileService.getAdminCreatorFilterOptions();
  }

  @Get('building-profile-analytics')
  @ApiOperation({
    summary:
      'Incomplete-field analytics across profiles still building (completeProfile = false)',
  })
  @ApiOkResponse({ type: AdminBuildingProfileAnalyticsDto })
  async getBuildingProfileAnalytics(): Promise<AdminBuildingProfileAnalyticsDto> {
    return this.creatorProfileService.getBuildingProfileAnalytics();
  }

  @Get('attribution-summary')
  @ApiOperation({
    summary:
      'UTM attribution for profile completions — creators per source/medium/campaign',
  })
  @ApiOkResponse({ type: AdminCreatorAttributionSummaryDto })
  async getAttributionSummary(
    @Query() query: CreatorAttributionSummaryQueryDto,
  ): Promise<AdminCreatorAttributionSummaryDto> {
    return this.creatorProfileService.getCreatorAttributionSummary({
      windowDays: query.windowDays,
    });
  }

  @Get('export-listed')
  @ApiOperation({
    summary:
      'Download listed creators as CSV or Excel (name, phone, Instagram)',
  })
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
  )
  @ApiQuery({ name: 'format', required: false, enum: ['xlsx', 'csv', 'xls'] })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiOkResponse({
    description: 'File download (Excel .xlsx or CSV)',
  })
  async exportListedCreators(
    @Query() query: ExportListedCreatorsQueryDto,
  ): Promise<StreamableFile> {
    const { buffer, filename, contentType } =
      await this.creatorProfileService.exportListedCreatorsContacts(query);
    return new StreamableFile(buffer, {
      type: contentType,
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Get('export-listed-missing-instagram-identity')
  @ApiOperation({
    summary:
      'Download listed creators missing Instagram and/or Identity (name, email, phone, instagramConnected, identityComplete)',
  })
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
  )
  @ApiQuery({ name: 'format', required: false, enum: ['xlsx', 'csv', 'xls'] })
  @ApiOkResponse({
    description: 'File download (Excel .xlsx or CSV)',
  })
  async exportListedMissingInstagramAndIdentity(
    @Query() query: ExportListedCreatorsQueryDto,
  ): Promise<StreamableFile> {
    const { buffer, filename, contentType } =
      await this.creatorProfileService.exportListedCreatorsMissingInstagramAndIdentity(
        query,
      );
    return new StreamableFile(buffer, {
      type: contentType,
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Get()
  @ApiOperation({
    summary:
      'List creators for admin (segment: pending, approved, non_approved, incomplete, self_completed, withdrawn, listed, featured)',
  })
  @ApiOkResponse({ type: AdminCreatorsListResponseDto })
  async listCreators(
    @Query() query: AdminCreatorsListQueryDto,
  ): Promise<AdminCreatorsListResponseDto> {
    return this.creatorProfileService.listAdminCreators(query);
  }

  @Get('first-order-free')
  @UseGuards(SuperAdminGuard)
  @ApiOperation({
    summary:
      "Lightweight listed-creator picker for the 'first order free' grid (super-admin)",
  })
  @ApiOkResponse({ type: FirstOrderFreeCreatorsListResponseDto })
  async listFirstOrderFreeCreators(
    @Query() query: FirstOrderFreeCreatorsQueryDto,
  ): Promise<FirstOrderFreeCreatorsListResponseDto> {
    return this.creatorProfileService.listFirstOrderFreeCreators(query);
  }

  @Get('pending-approvals')
  @ApiOperation({
    summary: 'List creator profiles awaiting approval (oldest first)',
  })
  @ApiOkResponse({ type: PendingCreatorsListResponseDto })
  async listPendingApprovals(
    @Query() query: PendingApprovalsQueryDto,
  ): Promise<PendingCreatorsListResponseDto> {
    return this.creatorProfileService.listPendingCreatorApprovals(query);
  }

  @Get('rejected-approvals')
  @ApiOperation({
    summary: 'List rejected creator profiles (most recently rejected first)',
  })
  @ApiOkResponse({ type: RejectedCreatorsListResponseDto })
  async listRejectedApprovals(
    @Query() query: PendingApprovalsQueryDto,
  ): Promise<RejectedCreatorsListResponseDto> {
    return this.creatorProfileService.listRejectedCreatorApprovals(query);
  }

  @Get('browse-order')
  @ApiOperation({
    summary:
      'Browse-board cards: the public listing, page for page, plus each ' +
      "creator's real name",
  })
  @ApiOkResponse({ type: AdminBrowseOrderListResponseDto })
  async listCreatorsForBrowseOrderBoard(
    @Query() query: AdminBrowseOrderQueryDto,
  ): Promise<AdminBrowseOrderListResponseDto> {
    return this.creatorProfileService.listCreatorsForBrowseOrderBoard(query);
  }

  @Post('browse-order/reshuffle')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Run the fortnightly browse reshuffle now',
    description:
      'Does exactly what the scheduled run does: scores every listed creator ' +
      'on the last 90 days and rewrites the board. Anything an admin dragged ' +
      'since the last run is replaced, which is the point of the reshuffle. ' +
      'A creator with a featuredUntil still in the future keeps their place.',
  })
  @ApiOkResponse({ type: AdminReshuffleResultDto })
  async reshuffleBrowseOrder(): Promise<AdminReshuffleResultDto> {
    const result = await this.creatorRankingService.reshuffleBrowseOrder();
    return {
      ranked: result.ranked,
      pinned: result.pinned,
      newCreators: result.newCreators,
      ranAt: result.ranAt.toISOString(),
    };
  }

  @Patch('browse-order')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Save the order the admin dragged the browse board into (index = position)',
  })
  @ApiNoContentResponse({ description: 'Order saved' })
  async saveCreatorBrowseOrder(
    @Body() dto: AdminSaveBrowseOrderDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<void> {
    await this.creatorProfileService.saveCreatorBrowseOrder(
      req.user.id,
      dto.creatorIds,
    );
  }

  @Patch(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve a creator profile' })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async approveCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.approveCreatorProfile(req.user.id, id);
  }

  @Patch(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject a creator profile' })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async rejectCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectCreatorProfileDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.rejectCreatorProfile(
      req.user.id,
      id,
      dto.rejectionReason,
    );
  }

  @Patch(':id/send-for-review')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Move a self completed profile into the review queue (awaiting review). No email is sent.',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async sendCreatorForReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.sendCreatorProfileForReview(
      req.user.id,
      id,
    );
  }

  @Patch(':id/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Withdraw a submitted (Self complete / Awaiting review) profile back to Building so it can be edited and resubmitted',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async withdrawCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.withdrawCreatorProfileForEditing(
      req.user.id,
      id,
    );
  }

  @Get(':id/ban-status')
  @ApiOperation({
    summary: 'Whether a creator can be banned, and which orders are in the way',
    description:
      'Returns the current ban (if any) plus every order still in flight for ' +
      'this creator. A ban is refused while that list is non-empty, so the ' +
      'same response both answers "can I ban?" and names what to chase.',
  })
  @ApiOkResponse({ type: CreatorBanStatusDto })
  async getBanStatus(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CreatorBanStatusDto> {
    return this.creatorProfileService.getCreatorBanStatus(id);
  }

  @Post(':id/ban')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ban a creator for a number of days (admin only)',
    description:
      'Hides the creator from brand browse, 404s their public profile and ' +
      'blocks new orders until the ban lapses. They can still sign in. ' +
      'Nothing else on the profile changes, so when the ban expires they are ' +
      'back in whichever stage they were in. 409 while orders are in flight.',
  })
  @ApiOkResponse({ type: CreatorBanStatusDto })
  async banCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BanCreatorDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorBanStatusDto> {
    return this.creatorProfileService.banCreator({
      creatorProfileId: id,
      adminUserId: req.user.id,
      days: dto.days,
      reason: dto.reason,
    });
  }

  @Post(':id/unban')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Lift a creator ban early (admin only)' })
  @ApiOkResponse({ type: CreatorBanStatusDto })
  async unbanCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorBanStatusDto> {
    return this.creatorProfileService.unbanCreator({
      creatorProfileId: id,
      adminUserId: req.user.id,
    });
  }

  @Patch(':id/first-order-free')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SuperAdminGuard)
  @ApiOperation({
    summary:
      "Enable/disable 'first order free' for a creator (super-admin only)",
  })
  @ApiOkResponse({ type: AdminCreatorListItemDto })
  async setFirstOrderFree(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminFirstOrderFreeDto,
  ): Promise<AdminCreatorListItemDto> {
    return this.creatorProfileService.setFirstOrderFree(id, dto.enabled);
  }

  @Patch(':id/public-name')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Show (or hide) a creator's real name on their public page",
    description:
      "Revealing puts the creator's own name (their profile `displayName`) " +
      'at the top of their public profile page and mints a URL slug from it ' +
      '(e.g. /riya-sharma), which becomes the canonical public URL. The ' +
      'opaque slug keeps resolving and redirects there. Hiding clears the ' +
      'slug and the page returns to the anonymous niche headline. The name ' +
      'is read by the public page only — orders, chat and brand browse stay ' +
      'anonymous.',
  })
  @ApiOkResponse({ type: AdminCreatorPublicNameResultDto })
  async setCreatorPublicName(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminCreatorPublicNameDto,
  ): Promise<AdminCreatorPublicNameResultDto> {
    return this.creatorProfileService.setCreatorPublicNameRevealed(
      id,
      dto.reveal,
    );
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Update a creator profile as admin (same body as PATCH /creators/:id for the profile owner)',
  })
  @ApiOkResponse({ type: CreatorProfileResponseDto })
  async updateCreator(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCreatorProfileDto,
    @Req() req: Request & { user: { id: string } },
  ): Promise<CreatorProfileResponseDto> {
    return this.creatorProfileService.updateCreatorProfile(
      req.user.id,
      id,
      dto,
    );
  }

  @Get(':id/payout-details')
  @ApiOperation({
    summary:
      'Full bank / UPI details for manual payouts (admin only; not exposed to brands or creators via this field)',
  })
  @ApiOkResponse({ type: AdminCreatorPayoutDetailsDto })
  async getCreatorPayoutDetails(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminCreatorPayoutDetailsDto> {
    return this.creatorPayoutDetailsService.getFullForAdmin(id);
  }
}
