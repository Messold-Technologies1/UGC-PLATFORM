import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  BriefContentType,
  BriefDurationBucket,
  BriefShootLocationKind,
  BriefToneStyle,
} from '@prisma/client';
import { AgencyService } from '../agency/agency.service';
import { BrandAccessService } from '../brand-access/brand-access.service';
import type { ResolvedBrandContext } from '../brand-access/brand-access.types';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { BriefFieldOptionsResponseDto } from './dto/brief-field-options-response.dto';
import type { CreateBriefDto } from './dto/create-brief.dto';
import type { UpdateBriefDto } from './dto/update-brief.dto';
import type { BriefDto } from './dto/brief.dto';
import type {
  AttachBriefToOrderResultDto,
  AttachBriefToOrdersResponseDto,
} from './dto/attach-brief-to-orders-response.dto';
import type { PresignBriefProductImageUploadDto } from './dto/presign-brief-product-image-upload.dto';
import type { PresignBriefProductImageUploadResponseDto } from './dto/presign-brief-product-image-upload.dto';

function mapReferenceLinks(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (v): v is string => typeof v === 'string' && v.length > 0,
  );
}

function mapScript(value: unknown): Record<string, unknown> | unknown[] | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    return value as Record<string, unknown> | unknown[];
  }
  return null;
}

function normalizeScriptInput(
  value: Record<string, unknown> | unknown[] | undefined,
): Record<string, unknown> | unknown[] | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'object') {
    throw new BadRequestException('script must be a JSON object or array');
  }
  return value;
}

function mapBriefRow(b: {
  id: string;
  brandName: string | null;
  brandPronunciationAudioKey: string | null;
  brandPronunciationAudioUrl: string | null;
  industry: string | null;
  brandLogoKey: string | null;
  brandLogoUrl: string | null;
  productName: string | null;
  productDescription: string | null;
  productPageUrl: string | null;
  productImageKey: string | null;
  productImageUrl: string | null;
  isProduct: boolean;
  willShipPhysicalProductToCreator: boolean;
  wantsPhysicalProductReturned: boolean;
  shootLocationKind: BriefShootLocationKind | null;
  shootLocationAddress: string | null;
  durationBucket: BriefDurationBucket | null;
  contentType: BriefContentType[];
  toneStyle: BriefToneStyle[];
  keyNoteToInclude: string | null;
  ctaNote: string | null;
  referenceLinks: unknown;
  script: unknown;
  finalNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
  orderScopedOrderId?: string | null;
}): BriefDto {
  return {
    id: b.id,
    brandName: b.brandName ?? null,
    brandPronunciationAudioKey: b.brandPronunciationAudioKey ?? null,
    brandPronunciationAudioUrl: b.brandPronunciationAudioUrl ?? null,
    industry: b.industry ?? null,
    brandLogoKey: b.brandLogoKey ?? null,
    brandLogoUrl: b.brandLogoUrl ?? null,
    productName: b.productName ?? null,
    productDescription: b.productDescription ?? null,
    productPageUrl: b.productPageUrl ?? null,
    productImageKey: b.productImageKey ?? null,
    productImageUrl: b.productImageUrl ?? null,
    isProduct: b.isProduct,
    willShipPhysicalProductToCreator: b.willShipPhysicalProductToCreator,
    wantsPhysicalProductReturned: b.wantsPhysicalProductReturned,
    shootLocationKind: b.shootLocationKind ?? null,
    shootLocationAddress: b.shootLocationAddress ?? null,
    durationBucket: b.durationBucket ?? null,
    contentType: b.contentType,
    toneStyle: b.toneStyle,
    keyNoteToInclude: b.keyNoteToInclude ?? null,
    ctaNote: b.ctaNote ?? null,
    referenceLinks: mapReferenceLinks(b.referenceLinks),
    script: mapScript(b.script),
    finalNotes: b.finalNotes ?? null,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    orderScopedOrderId: b.orderScopedOrderId ?? null,
  };
}

@Injectable()
export class BriefsService {
  private readonly logger = new Logger(BriefsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly brandAccess: BrandAccessService,
    private readonly agencyService: AgencyService,
    private readonly ordersService: OrdersService,
  ) {}

  private assertBriefOwnedByContext(
    brief: { brandId: string | null; agencyId: string | null },
    ctx: ResolvedBrandContext,
  ): void {
    if (ctx.brand && brief.brandId === ctx.brand.id) return;
    if (ctx.agency && brief.agencyId === ctx.agency.id) return;
    throw new ForbiddenException('Not your brief');
  }

  /**
   * Refuse to hand a per-order copy to another order.
   *
   * A fork exists so that one order's brief can change without touching
   * anyone else's. Attaching it to a second order would put two creators back
   * on one row and undo exactly that.
   */
  private assertBriefIsReusable(brief: {
    orderScopedOrderId: string | null;
  }): void {
    if (brief.orderScopedOrderId) {
      throw new BadRequestException(
        'This brief is a copy belonging to a single order and cannot be submitted to another. Use the saved brief it was created from.',
      );
    }
  }

  private briefListWhere(ctx: ResolvedBrandContext) {
    // Forks made by editing a submitted brief belong to one order, not to the
    // library: offering them as reusable templates would fill the picker with
    // near-identical copies of the same campaign.
    const owner = (() => {
      if (ctx.agency) return { agencyId: ctx.agency.id };
      if (ctx.brand) return { brandId: ctx.brand.id };
      throw new ForbiddenException('Not allowed to list briefs');
    })();
    return { ...owner, orderScopedOrderId: null };
  }

  /**
   * Refuse an edit once any order carrying this brief has been accepted.
   *
   * A brief is reusable, so one row can sit on several orders at once. The
   * moment a creator accepts, that brief is the deal they agreed to and the
   * work they have started; rewriting it underneath them would change the job
   * after the handshake. Before acceptance the buyer is free to revise.
   */
  private async assertBriefNotAcceptedAnywhere(briefId: string): Promise<void> {
    const accepted = await this.prisma.order.findFirst({
      where: { briefId, briefAcceptedAt: { not: null } },
      select: { id: true },
    });
    if (accepted) {
      throw new BadRequestException(
        'This brief can no longer be edited — a creator has already accepted it. Briefs are editable only until the creator accepts.',
      );
    }
  }

  private assertTempBriefProductImageKeyOwner(
    brandUserId: string,
    key: string,
  ): void {
    if (!this.storage.isTempBriefProductImageKeyForUser(brandUserId, key)) {
      throw new BadRequestException('Invalid productImageKey');
    }
  }

  /**
   * The pronunciation audio the brief form just uploaded, if this request
   * carries one that still needs promoting out of the temp prefix.
   *
   * The form presigns through the brand-profile endpoint, which hands back a
   * `brand-pronunciation-temp/{userId}/...` key. A key already in its
   * permanent home is one echoed back unchanged from a previous save and
   * needs nothing done to it, so it returns null.
   *
   * Anything else is rejected rather than stored. There are only two honest
   * shapes, and a third — another user's temp prefix, say, or a hand-typed
   * path — is the one case that would slip past {@link
   * storeBriefPronunciationAudio} and land in the database as a URL that
   * cannot be played, which is the whole failure this is here to prevent.
   */
  private pendingPronunciationAudioKey(
    actorUserId: string,
    key: string | null | undefined,
  ): string | null {
    const trimmed = key?.trim();
    if (!trimmed) return null;
    if (
      this.storage.isTempBrandPronunciationAudioKeyForUser(actorUserId, trimmed)
    ) {
      return trimmed;
    }
    if (this.storage.isPermanentBrandPronunciationAudioKey(trimmed)) {
      return null;
    }
    throw new BadRequestException('Invalid brand pronunciation audio key');
  }

  /**
   * Put a freshly uploaded pronunciation recording in its permanent home and
   * hand back the key and URL the brief should be written with.
   *
   * Strict on purpose, and this is the whole point of the method: the caller
   * stores what this returns, so a brief is never written pointing at a
   * `brand-pronunciation-temp/` key. That is exactly the row that used to be
   * saved happily and then 403 on playback, because the temp object does not
   * survive. If the copy fails there is nothing worth saving, so the save
   * fails and the brand is told to record again — a brief rejected now is
   * recoverable, a brief saved with a dead URL is not.
   *
   * The temp object is deliberately left behind (`deleteTemp: false`). It is
   * swept up only once the row that points at the copy is committed, so a
   * failure between the two leaves the browser's upload intact and the brand
   * can simply save again.
   */
  private async storeBriefPronunciationAudio(params: {
    briefId: string;
    tempKey: string;
  }): Promise<{ key: string; url: string }> {
    try {
      const key = await this.storage.finalizeBriefPronunciationAudioKey({
        tempKey: params.tempKey,
        briefId: params.briefId,
        deleteTemp: false,
      });
      return { key, url: this.storage.buildCdnUrl(key) };
    } catch (error) {
      this.logger.error(
        `brief ${params.briefId}: could not store pronunciation audio ${params.tempKey}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new BadRequestException(
        'Your brand pronunciation recording could not be saved. Please record it again and resubmit.',
      );
    }
  }

  /**
   * Delete an object nothing points at any more.
   *
   * Best-effort by design — every caller has already committed the row that
   * made this object garbage, so failing here would turn a successful save
   * into an error the brand cannot act on. `deleteObjectIfExists` does throw
   * despite its name, hence the catch.
   */
  private async discardObject(
    key: string | null | undefined,
    context: string,
  ): Promise<void> {
    if (!key) return;
    try {
      await this.storage.deleteObjectIfExists(key);
    } catch (error) {
      this.logger.warn(
        `${context}: could not delete ${key}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /**
   * A fork that carried over the parent's audio key needs its own copy of the
   * object, or deleting or replacing the audio on either brief would blank it
   * on the other.
   *
   * Tolerant, unlike {@link storeBriefPronunciationAudio}: the source here is
   * a key some *earlier* brief was saved with, which for every brief written
   * before the fix is a temp key whose object is already gone. Failing hard
   * would make those briefs permanently un-revisable over an audio file that
   * cannot be recovered either way. The fork keeps the parent's key, which is
   * no worse than what it inherited.
   */
  private async giveForkItsOwnPronunciationAudio(params: {
    forkId: string;
    forkAudioKey: string | null;
  }): Promise<void> {
    if (!params.forkAudioKey) return;

    try {
      const copiedKey = await this.storage.copyBriefPronunciationAudioToBrief({
        sourceKey: params.forkAudioKey,
        briefId: params.forkId,
      });
      if (copiedKey === params.forkAudioKey) return;

      await this.prisma.brief.update({
        where: { id: params.forkId },
        data: {
          brandPronunciationAudioKey: copiedKey,
          brandPronunciationAudioUrl: this.storage.buildCdnUrl(copiedKey),
        },
      });
    } catch (error) {
      this.logger.error(
        `brief ${params.forkId}: could not copy inherited pronunciation audio ${params.forkAudioKey}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  async presignProductImageUpload(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    dto: PresignBriefProductImageUploadDto;
  }): Promise<PresignBriefProductImageUploadResponseDto> {
    await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const key = this.storage.buildObjectKey({
      kind: 'brief_product_image',
      userId: params.actorUserId,
      contentType: params.dto.contentType,
    });

    return this.storage.createPresignedPutUpload({
      key,
      contentType: params.dto.contentType,
      contentLength: params.dto.contentLength,
    });
  }

  getBriefFieldOptions(): BriefFieldOptionsResponseDto {
    return {
      shootLocationKinds: Object.values(
        BriefShootLocationKind,
      ) as BriefShootLocationKind[],
      durationBuckets: Object.values(
        BriefDurationBucket,
      ) as BriefDurationBucket[],
      contentTypes: Object.values(BriefContentType) as BriefContentType[],
      toneStyles: Object.values(BriefToneStyle) as BriefToneStyle[],
    };
  }

  async createBrief(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    dto: CreateBriefDto;
  }): Promise<{ id: string }> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const brand = ctx.brand;

    const isProduct = params.dto.isProduct ?? true;
    const shipsPhysical =
      isProduct && (params.dto.willShipPhysicalProductToCreator ?? false);
    const wantsReturned =
      shipsPhysical && (params.dto.wantsPhysicalProductReturned ?? false);
    const productImageKey = params.dto.productImageKey?.trim() ?? '';

    if (!isProduct && params.dto.willShipPhysicalProductToCreator) {
      throw new BadRequestException(
        'willShipPhysicalProductToCreator is only allowed for product briefs',
      );
    }
    if (!shipsPhysical && params.dto.wantsPhysicalProductReturned) {
      throw new BadRequestException(
        'wantsPhysicalProductReturned requires willShipPhysicalProductToCreator',
      );
    }

    if (isProduct) {
      if (!productImageKey) {
        throw new BadRequestException(
          'productImageKey is required for product briefs',
        );
      }
      this.assertTempBriefProductImageKeyOwner(
        params.actorUserId,
        productImageKey,
      );
    } else if (productImageKey) {
      throw new BadRequestException(
        'productImageKey is only allowed for product briefs',
      );
    }

    const script = normalizeScriptInput(params.dto.script);

    const providedBrandName = params.dto.brandName?.trim() ?? '';
    let briefBrandName: string;
    let shouldPersistBrandNameOnProfile = false;

    if (ctx.isAgencyWorkspace) {
      // Agency-direct mode now carries the AGENCY's own name, and the field is
      // not the agency's to type. Client brands are no longer free text on a
      // brief: a real brand registers, completes its profile and connects the
      // agency by partner ID, after which the agency works inside that brand's
      // workspace and this branch is not taken at all.
      //
      // Anything the caller sent is ignored rather than rejected, so an older
      // client that still posts a brand name keeps working.
      const agencyRow = ctx.agency
        ? await this.prisma.agency.findUnique({
            where: { id: ctx.agency.id },
            select: { name: true },
          })
        : null;
      if (!agencyRow) {
        throw new BadRequestException('Agency profile not found');
      }
      briefBrandName = agencyRow.name;
    } else if (!brand) {
      throw new BadRequestException('Brand profile not found');
    } else {
      const profileBrandName = brand.brandName?.trim() ?? '';
      if (profileBrandName) {
        briefBrandName = profileBrandName;
      } else if (providedBrandName) {
        briefBrandName = providedBrandName;
        shouldPersistBrandNameOnProfile = true;
      } else {
        throw new BadRequestException(
          'Brand name is required on your first brief. Enter your brand name to continue.',
        );
      }
    }

    // The audio is promoted out of temp BEFORE the row exists, so the brief
    // is either written pointing at a permanent object or not written at all.
    // That needs the id up front; Prisma's own default is a uuid too, so
    // generating it here changes nothing about the row.
    const briefId = randomUUID();
    const pendingAudioKey = this.pendingPronunciationAudioKey(
      params.actorUserId,
      params.dto.brandPronunciationAudioKey,
    );
    const audio = pendingAudioKey
      ? await this.storeBriefPronunciationAudio({
          briefId,
          tempKey: pendingAudioKey,
        })
      : null;
    const audioKey =
      audio?.key ?? params.dto.brandPronunciationAudioKey?.trim() ?? null;

    const created = await this.prisma.$transaction(async (tx) => {
      if (shouldPersistBrandNameOnProfile && brand && !ctx.isAgencyWorkspace) {
        await tx.brandProfile.update({
          where: { id: brand.id },
          data: { brandName: briefBrandName },
        });
      }

      // Agency.brandNames harvesting is retired: the name on an agency-direct
      // brief is now just the agency's own, so collecting it told us nothing,
      // and real client brands arrive as AgencyBrandLink rows instead. The
      // column and its helper stay for the rows already collected.

      return tx.brief.create({
        data: {
          id: briefId,
          brandId: brand?.id ?? null,
          agencyId: ctx.agency?.id ?? null,
          ...this.brandAccess.actorAttributionCreateData(ctx),
          brandName: briefBrandName,
          brandPronunciationAudioKey: audioKey,
          // Derived, never the client's own url field: the two are stored
          // separately and only the key has been checked.
          brandPronunciationAudioUrl: audioKey
            ? (audio?.url ?? this.storage.buildCdnUrl(audioKey))
            : null,
          industry: params.dto.industry,
          brandLogoKey: params.dto.brandLogoKey,
          brandLogoUrl: params.dto.brandLogoUrl,
          productName: params.dto.productName,
          productDescription: params.dto.productDescription,
          productPageUrl: params.dto.productPageUrl,
          isProduct,
          willShipPhysicalProductToCreator: shipsPhysical,
          wantsPhysicalProductReturned: wantsReturned,
          shootLocationKind: params.dto.shootLocationKind,
          shootLocationAddress: params.dto.shootLocationAddress,
          durationBucket: params.dto.durationBucket,
          ...(params.dto.contentType !== undefined
            ? { contentType: params.dto.contentType }
            : {}),
          ...(params.dto.toneStyle !== undefined
            ? { toneStyle: params.dto.toneStyle }
            : {}),
          keyNoteToInclude: params.dto.keyNoteToInclude,
          ctaNote: params.dto.ctaNote,
          referenceLinks: (params.dto.referenceLinks ?? []) as any,
          ...(script !== undefined ? { script: script as any } : {}),
          finalNotes: params.dto.finalNotes,
        },
        select: { id: true },
      });
    });

    if (productImageKey) {
      const finalProductImageKey =
        await this.storage.finalizeBriefProductImageKey({
          tempKey: productImageKey,
          briefId: created.id,
          deleteTemp: true,
        });

      await this.prisma.brief.update({
        where: { id: created.id },
        data: {
          productImageKey: finalProductImageKey,
          productImageUrl: this.storage.buildCdnUrl(finalProductImageKey),
        },
      });
    }

    // The row now points at the copy, so the browser's upload is garbage.
    if (pendingAudioKey) {
      await this.discardObject(pendingAudioKey, `brief ${created.id}`);
    }

    return { id: created.id };
  }

  async listBriefsForBrand(params: {
    actorUserId: string;
    brandProfileId?: string | null;
  }): Promise<BriefDto[]> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const rows = await this.prisma.brief.findMany({
      where: this.briefListWhere(ctx),
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((b) => mapBriefRow(b));
  }

  async getBriefForBrand(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    briefId: string;
  }): Promise<BriefDto> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const brief = await this.prisma.brief.findUnique({
      where: { id: params.briefId },
    });
    if (!brief) throw new NotFoundException('Brief not found');
    this.assertBriefOwnedByContext(brief, ctx);

    return mapBriefRow(brief);
  }

  async updateBrief(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    briefId: string;
    dto: UpdateBriefDto;
  }): Promise<BriefDto> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const existing = await this.prisma.brief.findUnique({
      where: { id: params.briefId },
    });
    if (!existing) throw new NotFoundException('Brief not found');
    this.assertBriefOwnedByContext(existing, ctx);

    // A fork belongs to one order and is edited through reviseBriefForOrder,
    // which resets the creator's clock and flags the brief as revised. Editing
    // it here would change what the creator is reading with no sign of it.
    if (existing.orderScopedOrderId) {
      throw new BadRequestException(
        'This brief belongs to a single order. Edit it from that order instead.',
      );
    }
    await this.assertBriefNotAcceptedAnywhere(existing.id);

    const { data, finalizeImageKey, finalizeAudioKey, clearsProductImage } =
      await this.resolveBriefEdit({
        actorUserId: params.actorUserId,
        ctx,
        existing,
        dto: params.dto,
      });

    // Same rule as on create: promote the recording first and write the
    // permanent key, so the edit is rejected rather than saved with a URL
    // that will 403.
    const audio = finalizeAudioKey
      ? await this.storeBriefPronunciationAudio({
          briefId: existing.id,
          tempKey: finalizeAudioKey,
        })
      : null;
    if (audio) {
      data.brandPronunciationAudioKey = audio.key;
      data.brandPronunciationAudioUrl = audio.url;
    }

    // Switching to a service brief clears any existing product image.
    if (clearsProductImage && existing.productImageKey) {
      await this.storage.deleteObjectIfExists(existing.productImageKey);
    }

    await this.prisma.brief.update({
      where: { id: existing.id },
      data: data as any,
    });

    if (finalizeImageKey) {
      const finalKey = await this.storage.finalizeBriefProductImageKey({
        tempKey: finalizeImageKey,
        briefId: existing.id,
        deleteTemp: true,
      });
      await this.prisma.brief.update({
        where: { id: existing.id },
        data: {
          productImageKey: finalKey,
          productImageUrl: this.storage.buildCdnUrl(finalKey),
        },
      });
      if (existing.productImageKey && existing.productImageKey !== finalKey) {
        await this.storage.deleteObjectIfExists(existing.productImageKey);
      }
    }

    // Nothing points at the browser's upload or at the audio this one
    // replaced any more.
    if (audio) {
      await this.discardObject(finalizeAudioKey, `brief ${existing.id}`);
      if (existing.brandPronunciationAudioKey !== audio.key) {
        await this.discardObject(
          existing.brandPronunciationAudioKey,
          `brief ${existing.id}`,
        );
      }
    }

    await this.recordAgencyBrandName(ctx, params.dto.brandName);

    const updated = await this.prisma.brief.findUnique({
      where: { id: existing.id },
    });
    if (!updated) throw new NotFoundException('Brief not found');
    return mapBriefRow(updated);
  }

  /**
   * Agencies have no BrandProfile for the clients they buy for, so the client
   * brand is only ever a name typed into a brief. Collect it as they type so
   * the agency's own brand filter has something to offer next time.
   */
  private async recordAgencyBrandName(
    ctx: ResolvedBrandContext,
    brandName: string | null | undefined,
  ): Promise<void> {
    const name = brandName?.trim();
    if (!ctx.isAgencyWorkspace || !ctx.agency || !name) return;
    await this.agencyService.recordBrandNameFromBrief(ctx.agency.id, name);
  }

  /**
   * Validate an edit against the brief it is changing and turn it into a
   * Prisma `data` payload.
   *
   * Shared by the library edit (updateBrief) and the per-order revise
   * (reviseBriefForOrder) so the two can never disagree about what a valid
   * brief looks like. Deliberately free of side effects: it neither writes nor
   * deletes, it only reports what the caller should write (`data`), which
   * temp upload still needs finalizing (`finalizeImageKey`), whether the old
   * product image is now orphaned (`clearsProductImage`), and the field values
   * the edit settles on (`merged`), which the order path re-validates against
   * the order before committing anything.
   */
  private async resolveBriefEdit(params: {
    actorUserId: string;
    ctx: ResolvedBrandContext;
    existing: {
      isProduct: boolean;
      willShipPhysicalProductToCreator: boolean;
      wantsPhysicalProductReturned: boolean;
      productImageKey: string | null;
      shootLocationKind: BriefShootLocationKind | null;
    };
    dto: UpdateBriefDto;
  }): Promise<{
    data: Record<string, unknown>;
    finalizeImageKey: string | null;
    finalizeAudioKey: string | null;
    clearsProductImage: boolean;
    merged: {
      isProduct: boolean;
      willShipPhysicalProductToCreator: boolean;
      shootLocationKind: BriefShootLocationKind | null;
      /** The key the brief ends up with: a pending temp upload, or the one it already had. */
      productImageKey: string | null;
    };
  }> {
    const { existing } = params;
    const dto = params.dto;
    const isProduct = dto.isProduct ?? existing.isProduct;
    const shipsPhysical =
      isProduct &&
      (dto.willShipPhysicalProductToCreator ??
        existing.willShipPhysicalProductToCreator);
    const wantsReturned =
      shipsPhysical &&
      (dto.wantsPhysicalProductReturned ??
        existing.wantsPhysicalProductReturned);

    if (!isProduct && dto.willShipPhysicalProductToCreator) {
      throw new BadRequestException(
        'willShipPhysicalProductToCreator is only allowed for product briefs',
      );
    }
    if (!shipsPhysical && dto.wantsPhysicalProductReturned) {
      throw new BadRequestException(
        'wantsPhysicalProductReturned requires willShipPhysicalProductToCreator',
      );
    }

    // Optional replacement product image (must be a fresh temp upload key).
    const providedImageKey = dto.productImageKey?.trim();
    let finalizeImageKey: string | null = null;
    if (providedImageKey) {
      if (!isProduct) {
        throw new BadRequestException(
          'productImageKey is only allowed for product briefs',
        );
      }
      this.assertTempBriefProductImageKeyOwner(
        params.actorUserId,
        providedImageKey,
      );
      finalizeImageKey = providedImageKey;
    }

    const script = normalizeScriptInput(dto.script);

    const data: Record<string, unknown> = {
      isProduct,
      willShipPhysicalProductToCreator: shipsPhysical,
      wantsPhysicalProductReturned: wantsReturned,
    };
    const setIfDefined = (key: keyof UpdateBriefDto): void => {
      if (dto[key] !== undefined) data[key as string] = dto[key];
    };
    setIfDefined('brandName');
    setIfDefined('industry');
    setIfDefined('brandLogoKey');
    setIfDefined('brandLogoUrl');
    setIfDefined('brandPronunciationAudioKey');
    setIfDefined('brandPronunciationAudioUrl');
    // Key and url are two columns the client sends separately, and only the
    // key has been checked above. Derive the url from it so they cannot
    // disagree: a cleared key leaves no url behind, and a key echoed back
    // unchanged keeps the url that actually addresses it. A key promoted out
    // of temp is written over this by the caller, which knows where it landed.
    if ('brandPronunciationAudioKey' in data) {
      const key = data.brandPronunciationAudioKey;
      data.brandPronunciationAudioUrl =
        typeof key === 'string' && key.trim()
          ? this.storage.buildCdnUrl(key.trim())
          : null;
    }
    setIfDefined('productName');
    setIfDefined('productDescription');
    setIfDefined('productPageUrl');
    setIfDefined('shootLocationKind');
    setIfDefined('shootLocationAddress');
    setIfDefined('durationBucket');
    setIfDefined('contentType');
    setIfDefined('toneStyle');
    setIfDefined('keyNoteToInclude');
    setIfDefined('ctaNote');
    setIfDefined('finalNotes');
    if (dto.referenceLinks !== undefined) {
      data.referenceLinks = (dto.referenceLinks ?? []) as unknown;
    }
    if (script !== undefined) {
      data.script = script as unknown;
    }

    // Switching to a service brief clears any existing product image.
    const clearsProductImage = dto.isProduct === false;
    if (clearsProductImage) {
      data.productImageKey = null;
      data.productImageUrl = null;
    }

    return {
      data,
      finalizeImageKey,
      // Promoted after the row is written, same as the image: the final key
      // is derived from the brief id, which an edit already has but a create
      // only learns once the row exists.
      finalizeAudioKey: this.pendingPronunciationAudioKey(
        params.actorUserId,
        dto.brandPronunciationAudioKey,
      ),
      clearsProductImage,
      merged: {
        isProduct,
        willShipPhysicalProductToCreator: shipsPhysical,
        shootLocationKind:
          dto.shootLocationKind !== undefined
            ? (dto.shootLocationKind as BriefShootLocationKind | null)
            : existing.shootLocationKind,
        productImageKey: clearsProductImage
          ? null
          : (finalizeImageKey ?? existing.productImageKey),
      },
    };
  }

  async deleteBrief(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    briefId: string;
  }): Promise<void> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const existing = await this.prisma.brief.findUnique({
      where: { id: params.briefId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        productImageKey: true,
      },
    });
    if (!existing) throw new NotFoundException('Brief not found');
    this.assertBriefOwnedByContext(existing, ctx);

    // A brief attached to an order backs that order's creative record
    // (Order.briefId). Deleting it would strip the brief the creator works
    // from, so block deletion while any order references it.
    const referencingOrders = await this.prisma.order.count({
      where: { briefId: existing.id },
    });
    if (referencingOrders > 0) {
      throw new BadRequestException(
        'This brief is attached to one or more orders and cannot be deleted.',
      );
    }

    await this.prisma.brief.delete({ where: { id: existing.id } });

    if (existing.productImageKey) {
      await this.storage.deleteObjectIfExists(existing.productImageKey);
    }
  }

  /**
   * Edit the brief sitting on an order and resubmit it, while the creator has
   * still not accepted.
   *
   * The brief is forked rather than edited in place. A saved brief is a
   * reusable template — `attachBriefToOrders` puts one row on a whole batch of
   * orders — and the creator reads it live through `Order.briefId`, so an
   * in-place edit would rewrite the brief under every other creator working
   * from the same row, including ones who already accepted. The fork belongs
   * to this order alone, and the library brief is left exactly as it was.
   *
   * Everything is validated before anything is written: an edit that the order
   * cannot accept (a product brief that lost its image, an on-location shoot
   * the creator was never paid to travel to) leaves no orphan fork behind.
   */
  async reviseBriefForOrder(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    briefId: string;
    orderId: string;
    dto: UpdateBriefDto;
  }): Promise<BriefDto> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const existing = await this.prisma.brief.findUnique({
      where: { id: params.briefId },
    });
    if (!existing) throw new NotFoundException('Brief not found');
    this.assertBriefOwnedByContext(existing, ctx);

    const { data, finalizeImageKey, finalizeAudioKey, merged } =
      await this.resolveBriefEdit({
        actorUserId: params.actorUserId,
        ctx,
        existing,
        dto: params.dto,
      });

    // Ownership of the order, its status, and whether the edited brief is one
    // this order can actually run on — all settled before the fork exists.
    await this.ordersService.assertBriefRevisable({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
      orderId: params.orderId,
      briefId: existing.id,
      isProduct: merged.isProduct,
      productImageKey: merged.productImageKey,
      shootLocationKind: merged.shootLocationKind,
    });

    // A revision of a revision still points at the library brief it came from,
    // so the chain never has to be walked to find the original.
    const rootBriefId = existing.forkedFromBriefId ?? existing.id;
    const {
      id: _id,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      ...carriedOver
    } = existing;

    // As on create: a newly recorded pronunciation is promoted before the
    // fork row exists, so the revision is rejected rather than submitted to
    // the creator with audio they cannot play.
    const forkId = randomUUID();
    const audio = finalizeAudioKey
      ? await this.storeBriefPronunciationAudio({
          briefId: forkId,
          tempKey: finalizeAudioKey,
        })
      : null;

    const fork = await this.prisma.brief.create({
      data: {
        ...carriedOver,
        ...data,
        id: forkId,
        ...(audio
          ? {
              brandPronunciationAudioKey: audio.key,
              brandPronunciationAudioUrl: audio.url,
            }
          : {}),
        referenceLinks: (data.referenceLinks ??
          existing.referenceLinks) as never,
        script: (data.script ?? existing.script) as never,
        orderScopedOrderId: params.orderId,
        forkedFromBriefId: rootBriefId,
      } as never,
    });

    // The fork starts out pointing at the original's image object. Give it its
    // own copy so that later deleting or replacing the image on either brief
    // cannot blank it on the other.
    const imageKey = finalizeImageKey
      ? await this.storage.finalizeBriefProductImageKey({
          tempKey: finalizeImageKey,
          briefId: fork.id,
          deleteTemp: true,
        })
      : merged.productImageKey
        ? await this.storage.copyBriefProductImageToBrief({
            sourceKey: merged.productImageKey,
            briefId: fork.id,
          })
        : null;

    if (imageKey !== fork.productImageKey) {
      await this.prisma.brief.update({
        where: { id: fork.id },
        data: {
          productImageKey: imageKey,
          productImageUrl: imageKey ? this.storage.buildCdnUrl(imageKey) : null,
        },
      });
    }

    // Same story for the pronunciation audio. A newly recorded one is already
    // stored under the fork above, leaving the browser's upload to sweep up;
    // one carried over from the parent is copied so the two briefs cannot
    // blank each other's audio later.
    if (audio) {
      await this.discardObject(finalizeAudioKey, `brief ${fork.id}`);
    } else {
      await this.giveForkItsOwnPronunciationAudio({
        forkId: fork.id,
        forkAudioKey: fork.brandPronunciationAudioKey,
      });
    }

    await this.ordersService.resubmitBrief({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
      orderId: params.orderId,
      briefId: fork.id,
      requiresPhysicalProductShipment: merged.willShipPhysicalProductToCreator,
    });

    await this.recordAgencyBrandName(ctx, params.dto.brandName);

    const saved = await this.prisma.brief.findUnique({
      where: { id: fork.id },
    });
    if (!saved) throw new NotFoundException('Brief not found');
    return mapBriefRow(saved);
  }

  async attachBriefToOrder(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    briefId: string;
    orderId: string;
  }): Promise<void> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    if (!ctx.isAgencyWorkspace) {
      this.brandAccess.requireBrandProfile(ctx);
    }

    const brief = await this.prisma.brief.findUnique({
      where: { id: params.briefId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        orderScopedOrderId: true,
      },
    });
    if (!brief) throw new NotFoundException('Brief not found');
    this.assertBriefOwnedByContext(brief, ctx);
    this.assertBriefIsReusable(brief);

    await this.ordersService.submitBrief({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
      orderId: params.orderId,
      briefId: params.briefId,
    });
  }

  /**
   * Attach one saved brief to many orders in a single action. The brief is
   * validated once (ownership + product-image requirement); each order is then
   * submitted independently so one bad order (already briefed, not found)
   * never blocks the rest. Per-order side effects (timeline start, realtime,
   * email) are handled by the reused OrdersService.submitBrief.
   */
  async attachBriefToOrders(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    briefId: string;
    orderIds: string[];
  }): Promise<AttachBriefToOrdersResponseDto> {
    const ctx = await this.brandAccess.resolveBrandContext({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    if (!ctx.isAgencyWorkspace) {
      this.brandAccess.requireBrandProfile(ctx);
    }

    const brief = await this.prisma.brief.findFirst({
      where: {
        id: params.briefId,
        OR: [
          ...(ctx.brandProfileId ? [{ brandId: ctx.brandProfileId }] : []),
          ...(ctx.agencyId ? [{ agencyId: ctx.agencyId }] : []),
        ],
      },
      select: {
        id: true,
        isProduct: true,
        productImageKey: true,
        orderScopedOrderId: true,
      },
    });
    if (!brief) throw new NotFoundException('Brief not found');
    this.assertBriefIsReusable(brief);
    if (brief.isProduct && !brief.productImageKey?.trim()) {
      throw new BadRequestException(
        'Brief must include a product image before it can be submitted to orders for product campaigns',
      );
    }

    // De-duplicate while preserving the caller's order.
    const orderIds = Array.from(new Set(params.orderIds));

    const results: AttachBriefToOrderResultDto[] = [];
    for (const orderId of orderIds) {
      try {
        const order = await this.prisma.order.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            brandId: true,
            agencyId: true,
            status: true,
            briefSubmittedAt: true,
          },
        });
        const owns =
          !!order &&
          ((ctx.brandProfileId && order.brandId === ctx.brandProfileId) ||
            (ctx.agencyId && order.agencyId === ctx.agencyId));
        if (!owns) {
          results.push({
            orderId,
            status: 'FAILED',
            message: 'Order not found',
          });
          continue;
        }
        if (
          order.status !== 'BRIEF_SUBMISSION_PENDING' ||
          order.briefSubmittedAt
        ) {
          results.push({
            orderId,
            status: 'SKIPPED',
            message: 'Order is not awaiting a brief',
          });
          continue;
        }

        await this.ordersService.submitBrief({
          actorUserId: params.actorUserId,
          brandProfileId: params.brandProfileId,
          orderId,
          briefId: params.briefId,
        });
        results.push({ orderId, status: 'SUBMITTED' });
      } catch (err) {
        results.push({
          orderId,
          status: 'FAILED',
          message:
            err instanceof Error ? err.message : 'Failed to submit brief',
        });
      }
    }

    return {
      results,
      submittedCount: results.filter((r) => r.status === 'SUBMITTED').length,
      skippedCount: results.filter((r) => r.status === 'SKIPPED').length,
      failedCount: results.filter((r) => r.status === 'FAILED').length,
    };
  }
}
