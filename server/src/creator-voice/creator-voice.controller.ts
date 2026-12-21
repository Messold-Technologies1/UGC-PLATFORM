import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PresignUploadResponseDto } from '../brand-profile/dto/presign-brand-logo-upload.dto';
import { CreatorVoiceService } from './creator-voice.service';
import {
  PresignVoiceSampleUploadDto,
  SaveVoiceSampleDto,
  SetVoiceLanguageDto,
  VoiceSectionResponseDto,
} from './dto/creator-voice.dto';

type AuthedRequest = Request & { user: { id: string } };

@ApiTags('Creator Voice')
@Controller('creator-voice')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class CreatorVoiceController {
  constructor(private readonly service: CreatorVoiceService) {}

  /**
   * Everything the voice section renders, in one call: the creator's languages,
   * which one is primary, the ten lines for it, and the existing recording.
   * Split endpoints would mean three round trips to paint one card.
   */
  @Get('me')
  @ApiOperation({ summary: 'Voice section state for the signed-in creator' })
  @ApiOkResponse({ type: VoiceSectionResponseDto })
  async getSection(
    @Req() req: AuthedRequest,
  ): Promise<VoiceSectionResponseDto> {
    return this.service.getSection(req.user.id);
  }

  @Put('me/language')
  @ApiOperation({
    summary: 'Choose the language to record the voice sample in',
    description:
      "Must be one of the creator's own profile languages. Returns the refreshed section, including that language's lines.",
  })
  @ApiOkResponse({ type: VoiceSectionResponseDto })
  async setLanguage(
    @Body() dto: SetVoiceLanguageDto,
    @Req() req: AuthedRequest,
  ): Promise<VoiceSectionResponseDto> {
    return this.service.setPrimaryLanguage(req.user.id, dto);
  }

  @Post('uploads/presign')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Presigned S3 PUT for a voice sample' })
  @ApiCreatedResponse({ type: PresignUploadResponseDto })
  async presign(
    @Body() dto: PresignVoiceSampleUploadDto,
    @Req() req: AuthedRequest,
  ): Promise<PresignUploadResponseDto> {
    return this.service.presignUpload(req.user.id, dto);
  }

  @Put('me')
  @ApiOperation({
    summary: 'Save the uploaded voice sample',
    description:
      'Call after the presigned PUT succeeds. Replaces any existing sample and deletes the old object.',
  })
  @ApiOkResponse({ type: VoiceSectionResponseDto })
  async save(
    @Body() dto: SaveVoiceSampleDto,
    @Req() req: AuthedRequest,
  ): Promise<VoiceSectionResponseDto> {
    return this.service.saveSample(req.user.id, dto);
  }

  @Delete('me')
  @ApiOperation({ summary: 'Delete the voice sample' })
  @ApiOkResponse({ type: VoiceSectionResponseDto })
  async remove(@Req() req: AuthedRequest): Promise<VoiceSectionResponseDto> {
    return this.service.deleteSample(req.user.id);
  }
}
