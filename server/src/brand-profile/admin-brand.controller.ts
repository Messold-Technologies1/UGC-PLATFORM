import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { BrandProfileService } from './brand-profile.service';
import { ListBrandsQueryDto } from './dto/list-brands-query.dto';
import { BrandsListResponseDto } from './dto/brands-list-response.dto';
import { BrandUserStatusDto } from './dto/brand-user-status.dto';
import { AdminBrandDetailDto } from './dto/admin-brand-detail.dto';
import { AdminBrandWishlistsResponseDto } from './dto/admin-brand-wishlists.dto';
import {
  AdminBrandAttributionSummaryDto,
  BrandAttributionSummaryQueryDto,
} from './dto/admin-brand-attribution-summary.dto';

@ApiTags('Admin - Brands')
@ApiBearerAuth()
@Controller('admin/brands')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminBrandController {
  constructor(private readonly brandProfileService: BrandProfileService) {}

  @Get()
  @ApiOperation({
    summary: 'List all users with current brand access (paginated)',
  })
  @ApiOkResponse({ type: BrandsListResponseDto })
  async listBrands(
    @Query() query: ListBrandsQueryDto,
  ): Promise<BrandsListResponseDto> {
    return this.brandProfileService.listBrands(query);
  }

  @Get('attribution-summary')
  @ApiOperation({
    summary:
      'UTM attribution for brand registrations — brands per source/medium/campaign',
  })
  @ApiOkResponse({ type: AdminBrandAttributionSummaryDto })
  async getAttributionSummary(
    @Query() query: BrandAttributionSummaryQueryDto,
  ): Promise<AdminBrandAttributionSummaryDto> {
    return this.brandProfileService.getBrandAttributionSummary({
      windowDays: query.windowDays,
    });
  }

  @Get(':brandProfileId')
  @ApiOperation({ summary: 'Get a single brand (header) by BrandProfile id' })
  @ApiOkResponse({ type: AdminBrandDetailDto })
  async getBrand(
    @Param('brandProfileId', ParseUUIDPipe) brandProfileId: string,
  ): Promise<AdminBrandDetailDto> {
    return this.brandProfileService.getBrandForAdmin(brandProfileId);
  }

  @Get(':brandProfileId/wishlists')
  @ApiOperation({
    summary: "List a brand's wishlists (with their creators)",
  })
  @ApiOkResponse({ type: AdminBrandWishlistsResponseDto })
  async getBrandWishlists(
    @Param('brandProfileId', ParseUUIDPipe) brandProfileId: string,
  ): Promise<AdminBrandWishlistsResponseDto> {
    return this.brandProfileService.listBrandWishlistsForAdmin(brandProfileId);
  }

  @Patch('user/:userId/deactivate')
  @ApiOperation({
    summary:
      'Deactivate a brand user. Blocks login and every workspace guard; keeps the account and all brand data intact so it can be reactivated.',
  })
  @ApiOkResponse({ type: BrandUserStatusDto })
  async deactivateBrandUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BrandUserStatusDto> {
    return this.brandProfileService.setBrandUserActive(
      req.user.id,
      userId,
      false,
    );
  }

  @Patch('user/:userId/activate')
  @ApiOperation({
    summary: 'Reactivate a deactivated brand user and restore their access.',
  })
  @ApiOkResponse({ type: BrandUserStatusDto })
  async activateBrandUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Req() req: Request & { user: { id: string } },
  ): Promise<BrandUserStatusDto> {
    return this.brandProfileService.setBrandUserActive(
      req.user.id,
      userId,
      true,
    );
  }
}
