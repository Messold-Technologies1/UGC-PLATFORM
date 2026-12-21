import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreatorFacetDimension } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import {
  PresignVoiceSampleUploadDto,
  SaveVoiceSampleDto,
  SetVoiceLanguageDto,
  VoiceSampleDto,
  VoiceSectionResponseDto,
} from './dto/creator-voice.dto';

/**
 * Rank values on CreatorProfileLanguage. 0 is the primary language, 1 is
 * everything else — see the schema comment, which explains why 0 is also the
 * default and therefore cannot by itself mean "chosen".
 */
const RANK_PRIMARY = 0;
const RANK_OTHER = 1;

/** The language whose lines stand in when a creator's own language has none. */
const FALLBACK_LANGUAGE_SLUG = 'english';

@Injectable()
export class CreatorVoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private async getCreatorProfileOrThrow(userId: string) {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: { id: true, userId: true },
    });
    if (!profile) throw new NotFoundException('Creator profile not found');
    return profile;
  }

  private async loadLanguages(creatorProfileId: string) {
    const rows = await this.prisma.creatorProfileLanguage.findMany({
      where: { creatorProfileId },
      select: {
        rank: true,
        option: { select: { slug: true, label: true, sortOrder: true } },
      },
    });
    return rows
      .filter((r) => r.option?.slug)
      .sort(
        (a, b) =>
          (a.option.sortOrder ?? 0) - (b.option.sortOrder ?? 0) ||
          a.option.label.localeCompare(b.option.label),
      );
  }

  /**
   * Which language the creator records in, or null if that is still an open
   * question.
   *
   * With a single language there is nothing to ask: it is their primary by
   * definition, and making them confirm it would be a pointless click. With
   * several, a primary exists only once exactly one row carries rank 0 —
   * every row starts at 0, so "all zero" is the untouched state, not a tie.
   */
  private resolvePrimary(
    langs: Awaited<ReturnType<CreatorVoiceService['loadLanguages']>>,
  ) {
    if (langs.length === 0) return null;
    if (langs.length === 1) return langs[0];
    const primaries = langs.filter((l) => l.rank === RANK_PRIMARY);
    return primaries.length === 1 ? primaries[0] : null;
  }

  /**
   * The ten lines for a language, falling back to English when that language
   * has none. "other" is the catalog's free-text escape hatch and never has
   * scripts of its own, but an unseeded new language behaves the same way.
   */
  private async loadScriptLines(languageSlug: string) {
    const own = await this.prisma.voiceScriptLine.findMany({
      where: { languageSlug, status: 'active' },
      orderBy: { lineNumber: 'asc' },
      select: { id: true, lineNumber: true, text: true },
    });
    if (own.length > 0) return { lines: own, fellBack: false };

    const fallback = await this.prisma.voiceScriptLine.findMany({
      where: { languageSlug: FALLBACK_LANGUAGE_SLUG, status: 'active' },
      orderBy: { lineNumber: 'asc' },
      select: { id: true, lineNumber: true, text: true },
    });
    return { lines: fallback, fellBack: true };
  }

  private toSampleDto(
    sample: {
      id: string;
      languageSlug: string;
      scriptText: string;
      audioKey: string;
      audioUrl: string | null;
      durationMs: number | null;
      createdAt: Date;
    } | null,
    labelBySlug: Map<string, string>,
  ): VoiceSampleDto | null {
    if (!sample) return null;
    return {
      id: sample.id,
      languageSlug: sample.languageSlug,
      languageLabel:
        labelBySlug.get(sample.languageSlug) ?? sample.languageSlug,
      scriptText: sample.scriptText,
      audioKey: sample.audioKey,
      audioUrl: sample.audioUrl,
      durationMs: sample.durationMs,
      createdAt: sample.createdAt.toISOString(),
    };
  }

  async getSection(userId: string): Promise<VoiceSectionResponseDto> {
    const profile = await this.getCreatorProfileOrThrow(userId);
    const langs = await this.loadLanguages(profile.id);
    const primary = this.resolvePrimary(langs);

    // One query for every language the creator has, rather than one per
    // language: this runs on every render of the wizard step.
    const slugs = langs.map((l) => l.option.slug);
    const withScripts = slugs.length
      ? await this.prisma.voiceScriptLine.groupBy({
          by: ['languageSlug'],
          where: { languageSlug: { in: slugs }, status: 'active' },
        })
      : [];
    const scriptedSlugs = new Set(withScripts.map((r) => r.languageSlug));

    const sample = await this.prisma.creatorVoiceSample.findUnique({
      where: { creatorId: profile.id },
      select: {
        id: true,
        languageSlug: true,
        scriptText: true,
        audioKey: true,
        audioUrl: true,
        durationMs: true,
        createdAt: true,
      },
    });

    const labelBySlug = new Map(
      langs.map((l) => [l.option.slug, l.option.label]),
    );

    const script = primary
      ? await this.loadScriptLines(primary.option.slug)
      : { lines: [], fellBack: false };

    return {
      languages: langs.map((l) => ({
        slug: l.option.slug,
        label: l.option.label,
        isPrimary: primary?.option.slug === l.option.slug,
        hasScripts: scriptedSlugs.has(l.option.slug),
      })),
      primaryLanguageSlug: primary?.option.slug ?? null,
      scriptLines: script.lines,
      scriptsFallbackToEnglish: script.fellBack,
      sample: this.toSampleDto(sample, labelBySlug),
    };
  }

  /**
   * Record which language the creator records in.
   *
   * Writes every row, not just the chosen one, so the invariant "exactly one
   * rank-0 row" holds no matter what the previous state was — including the
   * all-zero state every creator starts in.
   */
  async setPrimaryLanguage(
    userId: string,
    dto: SetVoiceLanguageDto,
  ): Promise<VoiceSectionResponseDto> {
    const profile = await this.getCreatorProfileOrThrow(userId);

    const option = await this.prisma.creatorFacetOption.findFirst({
      where: {
        dimension: CreatorFacetDimension.LANGUAGE,
        slug: dto.languageSlug,
      },
      select: { id: true },
    });
    if (!option) throw new BadRequestException('Unknown language');

    const owned = await this.prisma.creatorProfileLanguage.findUnique({
      where: {
        creatorProfileId_optionId: {
          creatorProfileId: profile.id,
          optionId: option.id,
        },
      },
      select: { id: true },
    });
    if (!owned) {
      throw new BadRequestException(
        'Pick a language you have already added to your profile',
      );
    }

    await this.prisma.$transaction([
      this.prisma.creatorProfileLanguage.updateMany({
        where: { creatorProfileId: profile.id },
        data: { rank: RANK_OTHER },
      }),
      this.prisma.creatorProfileLanguage.update({
        where: { id: owned.id },
        data: { rank: RANK_PRIMARY },
      }),
    ]);

    return this.getSection(userId);
  }

  async presignUpload(userId: string, dto: PresignVoiceSampleUploadDto) {
    const profile = await this.getCreatorProfileOrThrow(userId);
    const key = this.storage.buildObjectKey({
      kind: 'creator_voice_sample',
      userId: profile.userId,
      creatorProfileId: profile.id,
      contentType: dto.contentType,
    });
    return this.storage.createPresignedPutUpload({
      key,
      contentType: dto.contentType,
      contentLength: dto.contentLength,
    });
  }

  async saveSample(
    userId: string,
    dto: SaveVoiceSampleDto,
  ): Promise<VoiceSectionResponseDto> {
    const profile = await this.getCreatorProfileOrThrow(userId);

    // The regex on the DTO proves the key is voice-shaped; this proves it is
    // THIS creator's. Without it one creator could claim another's upload.
    if (!dto.audioKey.startsWith(`creator-voice/${profile.id}/`)) {
      throw new ForbiddenException('Invalid audioKey');
    }

    const langs = await this.loadLanguages(profile.id);
    const primary = this.resolvePrimary(langs);
    if (!primary) {
      throw new BadRequestException(
        'Choose the language you are recording in first',
      );
    }

    const { lines, fellBack } = await this.loadScriptLines(primary.option.slug);
    const line = lines.find((l) => l.lineNumber === dto.lineNumber);
    if (!line) throw new BadRequestException('Unknown script line');

    const previous = await this.prisma.creatorVoiceSample.findUnique({
      where: { creatorId: profile.id },
      select: { audioKey: true },
    });

    // scriptText is snapshotted rather than joined: these scripts will be
    // corrected by native speakers after launch, and a correction must not
    // change what an already-recorded clip claims to say. When the lines came
    // from the English fallback, scriptLineId would point at an English row
    // while languageSlug says otherwise, so it is left null instead.
    const data = {
      languageSlug: primary.option.slug,
      scriptLineId: fellBack ? null : line.id,
      scriptText: line.text,
      audioKey: dto.audioKey,
      audioUrl: this.storage.buildCdnUrl(dto.audioKey),
      durationMs: dto.durationMs ?? null,
      sizeBytes: dto.sizeBytes ?? null,
      contentType: dto.contentType ?? null,
    };

    await this.prisma.creatorVoiceSample.upsert({
      where: { creatorId: profile.id },
      create: { creatorId: profile.id, ...data },
      update: data,
    });

    // Re-recording replaces the row, which would otherwise orphan the old
    // object in S3 forever. Deleted after the row is committed, so a failed
    // delete cannot leave the creator with a row pointing at nothing.
    if (previous?.audioKey && previous.audioKey !== dto.audioKey) {
      await this.storage
        .deleteObjectIfExists(previous.audioKey)
        .catch(() => undefined);
    }

    return this.getSection(userId);
  }

  async deleteSample(userId: string): Promise<VoiceSectionResponseDto> {
    const profile = await this.getCreatorProfileOrThrow(userId);
    const existing = await this.prisma.creatorVoiceSample.findUnique({
      where: { creatorId: profile.id },
      select: { audioKey: true },
    });
    if (existing) {
      await this.prisma.creatorVoiceSample.delete({
        where: { creatorId: profile.id },
      });
      await this.storage
        .deleteObjectIfExists(existing.audioKey)
        .catch(() => undefined);
    }
    return this.getSection(userId);
  }
}
